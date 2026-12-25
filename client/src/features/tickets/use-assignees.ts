import type { PersonRef, Presence } from '@deskora/shared';
import { useListMembersQuery } from '../members/member-api';
import { useWorkspace } from '../workspace/workspace-context';

/** The presence is missing for someone who has the ticket but is not in the list. */
export type Assignee = PersonRef & { presence?: Presence };

/**
 * Who can work in a team: its members, and every owner and admin. Agents are not told who
 * the admins are, so they see the members of the team and themselves.
 */
export function useAssignees(teamId: string, current?: PersonRef | null): Assignee[] {
  const { workspace } = useWorkspace();
  const { data } = useListMembersQuery({ workspaceId: workspace.id, limit: 100 });
  const people = (data?.data ?? []).filter(
    (member) =>
      !('status' in member && member.status !== 'active') &&
      (member.teams.some(({ id }) => id === teamId) ||
        ('role' in member && member.role !== 'agent')),
  );
  if (current && !people.some(({ id }) => id === current.id)) return [current, ...people];
  return people;
}
