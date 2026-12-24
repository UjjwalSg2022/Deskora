/**
 * What other modules need from tickets. The rules for working on a ticket are in
 * ticket.service.ts, which needs those modules and so cannot be used by them.
 */
import { TICKET_STATUSES, type TicketStatus } from '@deskora/shared';
import { staffActor } from '../../tenancy/history-fields';
import type { TenantContext, TenantScope } from '../../tenancy/tenant-context';
import * as repository from './ticket.repository';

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

type Unresolved = Awaited<ReturnType<typeof repository.listUnresolved>>;

async function unassign(tenant: TenantContext, tickets: Unresolved): Promise<void> {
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
  await unassign(
    tenant,
    held.filter((ticket) => !keepTeamIds.includes(ticket.assignedTeamId.toString())),
  );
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
}
