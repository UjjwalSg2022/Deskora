import {
  allowedTransitions,
  type PersonRef,
  type TicketDetail,
  type TicketSummary,
} from '@deskora/shared';
import { staffActor } from '../../tenancy/history-fields';
import type { TenantContext, TenantScope } from '../../tenancy/tenant-context';
import * as messages from '../conversations/message-records.service';
import * as customers from '../customers/customer-records.service';
import * as memberships from '../memberships/membership.service';
import * as taxonomy from '../taxonomy/taxonomy-records.service';
import * as teams from '../teams/team-records.service';
import * as users from '../users/user.service';
import type { TicketDocument } from './ticket.model';

const unique = (ids: ({ toString(): string } | null | undefined)[]) => [
  ...new Set(ids.filter((id) => id != null).map(String)),
];

const byId = <T extends { id: string }>(items: T[]) =>
  new Map(items.map((item) => [item.id, item]));

/** Names of staff members, also of those who left. */
export async function findStaffNames(
  tenant: TenantScope,
  membershipIds: string[],
): Promise<Map<string, PersonRef>> {
  const found = await memberships.findByIds(tenant, membershipIds);
  const names = await users.findNames(found.map((member) => member.userId.toString()));
  return byId(
    found.map((member) => ({
      id: member.id,
      name: names.get(member.userId.toString()) ?? 'Unknown',
    })),
  );
}

/** Loads everything that a list of tickets refers to, with one query for each collection. */
async function loadReferences(tenant: TenantContext, tickets: TicketDocument[]) {
  const [categories, tags, teamList, staff, customerList, unread] = await Promise.all([
    taxonomy.findCategories(tenant, unique(tickets.map((ticket) => ticket.categoryId))),
    taxonomy.findTags(tenant, unique(tickets.flatMap((ticket) => ticket.tagIds))),
    teams.findByIds(tenant, unique(tickets.map((ticket) => ticket.assignedTeamId))),
    findStaffNames(tenant, unique(tickets.map((ticket) => ticket.assignedAgentId))),
    customers.findByIds(tenant, unique(tickets.map((ticket) => ticket.customerId))),
    messages.countUnread(
      tenant,
      staffActor(tenant),
      tickets.map((ticket) => ticket.id),
    ),
  ]);
  return {
    categories: byId(categories),
    tags: byId(tags),
    teams: byId(teamList),
    staff,
    customers: byId(customerList),
    unread,
  };
}
type References = Awaited<ReturnType<typeof loadReferences>>;

function toSummary(ticket: TicketDocument, references: References): TicketSummary {
  const teamId = ticket.assignedTeamId.toString();
  const customerId = ticket.customerId.toString();
  const category = references.categories.get(ticket.categoryId?.toString() ?? '');
  return {
    id: ticket.id,
    number: ticket.number,
    subject: ticket.subject,
    status: ticket.status,
    priority: ticket.priority,
    category: category ? { id: category.id, name: category.name } : null,
    // A tag that was deleted a moment ago is simply left out.
    tags: ticket.tagIds.flatMap((id) => {
      const tag = references.tags.get(id.toString());
      return tag ? { id: tag.id, name: tag.name, color: tag.color } : [];
    }),
    team: { id: teamId, name: references.teams.get(teamId)?.name ?? 'Unknown' },
    assignee: references.staff.get(ticket.assignedAgentId?.toString() ?? '') ?? null,
    customer: { id: customerId, name: references.customers.get(customerId)?.name ?? 'Unknown' },
    createdAt: ticket.createdAt.toISOString(),
    updatedAt: ticket.updatedAt.toISOString(),
    lastMessageAt: ticket.lastMessageAt?.toISOString() ?? null,
    unreadCount: references.unread.get(ticket.id) ?? 0,
    deletedAt: ticket.deletedAt?.toISOString() ?? null,
    version: ticket.version,
  };
}

export async function toSummaries(
  tenant: TenantContext,
  tickets: TicketDocument[],
): Promise<TicketSummary[]> {
  const references = await loadReferences(tenant, tickets);
  return tickets.map((ticket) => toSummary(ticket, references));
}

export async function toDetail(
  tenant: TenantContext,
  ticket: TicketDocument,
): Promise<TicketDetail> {
  const references = await loadReferences(tenant, [ticket]);
  const summary = toSummary(ticket, references);
  const customer = references.customers.get(summary.customer.id);
  return {
    ...summary,
    description: ticket.description,
    customer: {
      ...summary.customer,
      email: customer?.email ?? '',
      company: customer?.company ?? null,
    },
    channel: ticket.channel,
    resolvedAt: ticket.resolvedAt?.toISOString() ?? null,
    closedAt: ticket.closedAt?.toISOString() ?? null,
    reopenCount: ticket.reopenCount,
    allowedTransitions: allowedTransitions(ticket.status, summary.assignee !== null),
  };
}
