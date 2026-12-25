import type { TicketState } from '../events/domain-events';
import type { TenantContext } from '../tenancy/tenant-context';

/**
 * The names of all rooms. Every one that holds tenant data starts with its organization.
 * Only the server builds these names: a client can ask to open a ticket, but not to join a
 * room. Staff and customers also have separate namespaces, so `ticket` means two rooms.
 */
export const rooms = {
  /** All staff of the organization. */
  staff: (org: string) => `org:${org}:staff`,
  /** Owner and admins, who see every ticket. */
  admins: (org: string) => `org:${org}:admins`,
  team: (org: string, teamId: string) => `org:${org}:team:${teamId}`,
  /** All tabs of one member. */
  member: (org: string, membershipId: string) => `org:${org}:member:${membershipId}`,
  /** All customers of the organization. */
  customers: (org: string) => `org:${org}:customers`,
  /** All tabs of one customer. */
  customer: (org: string, customerId: string) => `org:${org}:customer:${customerId}`,
  /** Everyone in this namespace who has the ticket open. */
  ticket: (org: string, ticketId: string) => `org:${org}:ticket:${ticketId}`,
  session: (sessionId: string) => `session:${sessionId}`,
  user: (userId: string) => `user:${userId}`,
};

/** Who may see a ticket, as rooms. The same rule as visibleTo() in the ticket repository. */
export const audienceOf = (org: string, state: TicketState | null): string[] =>
  !state || state.deleted
    ? []
    : [
        rooms.admins(org),
        rooms.team(org, state.teamId),
        ...(state.agentId ? [rooms.member(org, state.agentId)] : []),
      ];

/** The same rule for one person. */
export const canSee = (
  { role, membershipId, teamIds }: Pick<TenantContext, 'role' | 'membershipId' | 'teamIds'>,
  { deleted, agentId, teamId }: TicketState,
): boolean =>
  !deleted && (role !== 'agent' || agentId === membershipId || teamIds.includes(teamId));
