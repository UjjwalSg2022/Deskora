/** Team records for other modules. The rules for changing a team are in team.service.ts. */
import type { TeamRef } from '@deskora/shared';
import type { Types } from 'mongoose';
import type { TenantScope } from '../../tenancy/tenant-context';
import { AppError } from '../../utils/app-error';
import * as repository from './team.repository';

export { clearLead, findActive, findByIds } from './team.repository';

const DEFAULT_TEAM_NAME = 'General';

export const agentNeedsTeam = () =>
  new AppError('AGENT_NEEDS_TEAM', 'Every agent must stay in at least one team.');

/**
 * Checks that every team exists here and is not archived. Call it inside the transaction
 * that uses the teams, so none of them can be archived at the same moment.
 */
export async function requireTeams(
  tenant: TenantScope,
  ids: string[],
  path = 'teamIds',
): Promise<void> {
  const found = await repository.claimActive(tenant, ids);
  if (found.length === ids.length) return;
  // The same answer for an ID that does not exist and for one from another organization.
  throw new AppError('VALIDATION_ERROR', 'Some fields need attention.', [
    { path, message: 'Choose from the list of teams.' },
  ]);
}

/** Like requireTeams, but leaves out teams that are gone. */
export const keepUsable = (tenant: TenantScope, ids: string[]) =>
  repository.claimActive(tenant, ids);

/** For showing team names next to members. */
export async function listRefs(tenant: TenantScope): Promise<Map<string, TeamRef>> {
  const teams = await repository.list(tenant, { includeArchived: false });
  return new Map(teams.map((team) => [team.id, { id: team.id, name: team.name }]));
}

/** Archived ones too, because reports of the past still name them. */
export const listAll = (tenant: TenantScope) => repository.list(tenant, { includeArchived: true });

export const createDefault = (tenant: TenantScope, _id: Types.ObjectId) =>
  repository.create(tenant, { _id, name: DEFAULT_TEAM_NAME });
