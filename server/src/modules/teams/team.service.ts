import type {
  CreateTeamInput,
  TeamDetail,
  TeamRef,
  TeamSummary,
  UpdateTeamInput,
} from '@deskora/shared';
import { Types } from 'mongoose';
import { runInTransaction } from '../../config/database';
import type { TenantContext, TenantScope } from '../../tenancy/tenant-context';
import { AppError } from '../../utils/app-error';
import { isDuplicateKey } from '../../utils/mongo-errors';
import * as audit from '../audit-logs/audit-log.service';
import * as memberships from '../memberships/membership.service';
import * as users from '../users/user.service';
import type { TeamDocument } from './team.model';
import * as repository from './team.repository';

export { clearLead } from './team.repository';

export const DEFAULT_TEAM_NAME = 'General';

const notFound = () => new AppError('NOT_FOUND', 'This team does not exist.');
const leadNotInTeam = () => new AppError('LEAD_NOT_IN_TEAM', 'The lead must belong to the team.');
export const agentNeedsTeam = () =>
  new AppError('AGENT_NEEDS_TEAM', 'Every agent must stay in at least one team.');

/** The same answer for an ID that does not exist and for one from another organization. */
const unknownIds = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 'Some fields need attention.', [{ path, message }]);

async function refuseTakenName<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    throw new AppError('NAME_TAKEN', 'Another team already has this name.');
  }
}

function toSummary(tenant: TenantContext, team: TeamDocument, memberCount: number): TeamSummary {
  return {
    id: team.id,
    name: team.name,
    description: team.description || null,
    leadMembershipId: team.leadMembershipId?.toString() ?? null,
    isDefault: team.id === tenant.defaultTeamId,
    archivedAt: team.archivedAt?.toISOString() ?? null,
    memberCount,
  };
}

async function toDetail(tenant: TenantContext, team: TeamDocument): Promise<TeamDetail> {
  const members = await memberships.listMembers(tenant, { teamId: team.id });
  const names = await users.findNames(members.map((member) => member.userId.toString()));
  return {
    ...toSummary(tenant, team, members.length),
    members: members
      .map((member) => ({
        id: member.id,
        name: names.get(member.userId.toString()) ?? '',
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/**
 * Checks that every team exists here and is not archived. Call it inside the transaction
 * that uses the teams, so none of them can be archived at the same moment.
 */
export async function requireTeams(tenant: TenantScope, ids: string[]): Promise<void> {
  const found = await repository.claimActive(tenant, ids);
  if (found.length !== ids.length) throw unknownIds('teamIds', 'Choose teams from the list.');
}

/** Like requireTeams, but leaves out teams that are gone. */
export const keepUsable = (tenant: TenantScope, ids: string[]) =>
  repository.claimActive(tenant, ids);

async function requireMembers(tenant: TenantScope, ids: string[]) {
  const found = await memberships.listMembers(tenant, { ids });
  if (found.length !== ids.length) {
    throw unknownIds('membershipIds', 'Choose members of this workspace.');
  }
  return found;
}

/** For showing team names next to members. */
export async function listRefs(tenant: TenantScope): Promise<Map<string, TeamRef>> {
  const teams = await repository.list(tenant, { includeArchived: false });
  return new Map(teams.map((team) => [team.id, { id: team.id, name: team.name }]));
}

export const createDefault = (tenant: TenantScope, _id: Types.ObjectId) =>
  repository.create(tenant, { _id, name: DEFAULT_TEAM_NAME });

export async function list(
  tenant: TenantContext,
  options: { includeArchived: boolean },
): Promise<TeamSummary[]> {
  const [teams, counts] = await Promise.all([
    repository.list(tenant, options),
    memberships.countByTeam(tenant),
  ]);
  return teams.map((team) => toSummary(tenant, team, counts.get(team.id) ?? 0));
}

export async function get(tenant: TenantContext, id: string): Promise<TeamDetail> {
  const team = await repository.findById(tenant, id);
  if (!team) throw notFound();
  return toDetail(tenant, team);
}

export async function create(
  tenant: TenantContext,
  { membershipIds = [], leadMembershipId, ...fields }: CreateTeamInput,
): Promise<TeamDetail> {
  if (leadMembershipId && !membershipIds.includes(leadMembershipId)) throw leadNotInTeam();
  const _id = new Types.ObjectId();
  const team = await refuseTakenName(() =>
    runInTransaction(async () => {
      await requireMembers(tenant, membershipIds);
      const created = await repository.create(tenant, { _id, ...fields, leadMembershipId });
      await memberships.addTeam(tenant, membershipIds, created.id);
      await audit.record(tenant, {
        action: 'team.created',
        target: { type: 'team', id: created.id, label: created.name },
        changes: audit.changesBetween({ membershipIds: [] }, { membershipIds }),
      });
      return created;
    }),
  );
  return toDetail(tenant, team);
}

export async function update(
  tenant: TenantContext,
  id: string,
  changes: UpdateTeamInput,
): Promise<TeamDetail> {
  const team = await refuseTakenName(() =>
    runInTransaction(async () => {
      const before = await repository.findActive(tenant, id);
      if (!before) throw notFound();
      if (changes.leadMembershipId) {
        const lead = await memberships.findMember(tenant, changes.leadMembershipId);
        if (!lead?.teamIds.some((teamId) => teamId.toString() === id)) throw leadNotInTeam();
      }
      const updated = await repository.update(tenant, id, changes);
      if (!updated) throw notFound();
      await audit.record(tenant, {
        action: 'team.updated',
        target: { type: 'team', id, label: updated.name },
        changes: audit.changesBetween(before.toObject(), changes),
      });
      return updated;
    }),
  );
  return toDetail(tenant, team);
}

const isOnlyTeam = (member: memberships.MembershipDocument) =>
  member.role === 'agent' && member.teamIds.length === 1;

/** Replaces the whole member list. */
export async function setMembers(
  tenant: TenantContext,
  id: string,
  membershipIds: string[],
): Promise<TeamDetail> {
  await runInTransaction(async () => {
    const [claimed] = await repository.claimActive(tenant, [id]);
    const team = claimed && (await repository.findActive(tenant, id));
    if (!team) throw notFound();

    await requireMembers(tenant, membershipIds);
    const current = await memberships.listMembers(tenant, { teamId: id });
    const currentIds = current.map((member) => member.id);
    const leaving = current.filter((member) => !membershipIds.includes(member.id));
    if (leaving.some(isOnlyTeam)) throw agentNeedsTeam();

    const leavingIds = leaving.map((member) => member.id);
    const joiningIds = membershipIds.filter((memberId) => !currentIds.includes(memberId));
    await memberships.removeTeam(tenant, leavingIds, id);
    await memberships.addTeam(tenant, joiningIds, id);
    for (const memberId of leavingIds) await repository.clearLead(tenant, memberId, [id]);

    if (leavingIds.length + joiningIds.length === 0) return;
    await audit.record(tenant, {
      action: 'team.members_changed',
      target: { type: 'team', id, label: team.name },
      changes: [{ field: 'membershipIds', from: currentIds, to: membershipIds }],
    });
  });
  return get(tenant, id);
}

export async function archive(tenant: TenantContext, id: string): Promise<TeamDetail> {
  if (id === tenant.defaultTeamId) {
    throw new AppError('DEFAULT_TEAM', 'The default team cannot be archived.');
  }
  await runInTransaction(async () => {
    const team = await repository.archive(tenant, id);
    if (!team) throw notFound();
    const members = await memberships.listMembers(tenant, { teamId: id });
    if (members.some(isOnlyTeam)) throw agentNeedsTeam();
    await memberships.removeTeam(
      tenant,
      members.map((member) => member.id),
      id,
    );
    await audit.record(tenant, {
      action: 'team.archived',
      target: { type: 'team', id, label: team.name },
    });
  });
  return get(tenant, id);
}
