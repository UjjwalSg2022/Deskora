import type { TeamSummary } from '@deskora/shared';
import { useMemo } from 'react';
import { useListTeamsQuery } from './team-api';

const NONE: TeamSummary[] = [];

/** The teams that can receive tickets and people. */
export function useActiveTeams(): TeamSummary[] {
  const { data = NONE } = useListTeamsQuery();
  return useMemo(() => data.filter((team) => !team.archivedAt), [data]);
}
