import type { TicketState } from '../../events/domain-events';
import type { TenantContext } from '../../tenancy/tenant-context';

/** Who may see a ticket, for one person. The same rule as visibleTo() in the repository. */
export const canSee = (
  { role, membershipId, teamIds }: Pick<TenantContext, 'role' | 'membershipId' | 'teamIds'>,
  { deleted, agentId, teamId }: Pick<TicketState, 'deleted' | 'agentId' | 'teamId'>,
): boolean =>
  !deleted && (role !== 'agent' || agentId === membershipId || teamIds.includes(teamId));
