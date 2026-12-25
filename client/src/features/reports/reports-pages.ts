import { useWorkspace } from '../workspace/workspace-context';
import { useListTeamsQuery } from '../teams/team-api';

const PAGES = [
  { path: 'overview', label: 'Overview' },
  { path: 'tickets', label: 'Tickets' },
  { path: 'agents', label: 'Agents' },
  { path: 'teams', label: 'Teams' },
  { path: 'sla', label: 'SLA' },
  { path: 'satisfaction', label: 'Satisfaction' },
];

/**
 * The reports that this person may open. Owners and admins see all of them, and someone who
 * leads a team sees the one about teams. Undefined until that is known.
 */
export function useReportPages(): typeof PAGES | undefined {
  const { can, workspace } = useWorkspace();
  const seesAll = can('analytics.org');
  const { data: teams, isError } = useListTeamsQuery(undefined, { skip: seesAll });
  if (seesAll) return PAGES;
  if (!teams) return isError ? [] : undefined;
  const isLead = teams.some(({ leadMembershipId }) => leadMembershipId === workspace.membershipId);
  return isLead ? PAGES.filter(({ path }) => path === 'teams') : [];
}
