/**
 * What other modules need from tickets. The rules for working on a ticket are in
 * ticket.service.ts, which needs those modules and so cannot be used by them.
 */
import { TICKET_STATUSES, type TicketStatus } from '@deskora/shared';
import { staffActor } from '../../tenancy/history-fields';
import { publish, type TicketState } from '../../events/domain-events';
import type { TenantContext, TenantScope } from '../../tenancy/tenant-context';
import type { TicketDocument } from './ticket.model';
import * as repository from './ticket.repository';

/** Who may see the ticket is decided from this. */
export const stateOf = (ticket: TicketDocument): TicketState => ({
  teamId: ticket.assignedTeamId.toString(),
  agentId: ticket.assignedAgentId?.toString() ?? null,
  status: ticket.status,
  deleted: ticket.deletedAt !== null,
});

/** Every change to a ticket calls this, so that open screens can follow it. */
export function publishChange(
  { organizationId }: TenantScope,
  before: TicketDocument | null,
  after: TicketDocument,
): void {
  publish('ticket.changed', {
    organizationId,
    ticketId: after.id,
    number: after.number,
    version: after.version,
    customerId: after.customerId.toString(),
    before: before && stateOf(before),
    after: stateOf(after),
  });
}

/** For jobs, which act for nobody. Requests use ticket.service.ts, which checks the person. */
export const findOne = async (tenant: TenantScope, id: string): Promise<TicketDocument | null> =>
  (await repository.findByIds(tenant, [id]))[0] ?? null;

export { findStaffNames } from './staff-names';

export const hasVisibleTicket = repository.existsForCustomer;
export const visibleCustomerIds = repository.distinctCustomerIds;

export async function removeTag(tenant: TenantScope, tagId: string): Promise<void> {
  await repository.pullTag(tenant, tagId);
}

/** Every status with its number, also when that is zero. */
export async function countByStatus(
  tenant: TenantContext,
  filter?: { customerId?: string },
): Promise<Record<TicketStatus, number>> {
  const counts = await repository.countByStatus(tenant, filter);
  return Object.fromEntries(
    TICKET_STATUSES.map((status) => [status, counts.get(status) ?? 0]),
  ) as Record<TicketStatus, number>;
}

/** Many tickets change with one query, so their new state is read back afterwards. */
async function publishChanges(tenant: TenantScope, before: TicketDocument[]): Promise<void> {
  const after = await repository.findByIds(
    tenant,
    before.map((ticket) => ticket.id),
  );
  const byId = new Map(after.map((ticket) => [ticket.id, ticket]));
  for (const ticket of before) {
    const changed = byId.get(ticket.id);
    if (changed) publishChange(tenant, ticket, changed);
  }
}

async function unassign(tenant: TenantContext, tickets: TicketDocument[]): Promise<void> {
  if (tickets.length === 0) return;
  await repository.unassign(
    tenant,
    tickets.map((ticket) => ticket.id),
  );
  const actor = staffActor(tenant);
  await repository.addActivities(
    tenant,
    tickets.map(({ _id, status, assignedAgentId }) => ({
      ticketId: _id,
      type: 'assigned' as const,
      actor,
      changes: [
        { field: 'assignedAgentId', from: assignedAgentId?.toString() ?? null, to: null },
        ...(status === 'in_progress' ? [{ field: 'status', from: status, to: 'open' }] : []),
      ],
    })),
  );
}

/**
 * For someone who left the workspace or some teams. Their unresolved tickets stay with the
 * team but lose their agent. Tickets of `keepTeamIds` stay with them.
 */
export async function releaseFrom(
  tenant: TenantContext,
  membershipId: string,
  keepTeamIds: string[] = [],
): Promise<void> {
  const held = await repository.listUnresolved(tenant, { assignedAgentId: membershipId });
  const released = held.filter((ticket) => !keepTeamIds.includes(ticket.assignedTeamId.toString()));
  await unassign(tenant, released);
  await publishChanges(tenant, released);
}

/** For archiving a team. An agent keeps a ticket only if they may work in the new team. */
export async function moveUnresolved(
  tenant: TenantContext,
  { from, to, canKeep }: { from: string; to: string; canKeep: string[] },
): Promise<void> {
  const tickets = await repository.listUnresolved(tenant, { assignedTeamId: from });
  await repository.moveToTeam(
    tenant,
    tickets.map((ticket) => ticket.id),
    to,
  );
  const actor = staffActor(tenant);
  await repository.addActivities(
    tenant,
    tickets.map(({ _id }) => ({
      ticketId: _id,
      type: 'transferred' as const,
      actor,
      changes: [{ field: 'assignedTeamId', from, to }],
    })),
  );
  await unassign(
    tenant,
    tickets.filter(
      ({ assignedAgentId }) => assignedAgentId && !canKeep.includes(assignedAgentId.toString()),
    ),
  );
  await publishChanges(tenant, tickets);
}
