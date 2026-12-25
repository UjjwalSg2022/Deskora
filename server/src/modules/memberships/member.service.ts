import {
  hasPermission,
  type ApiPage,
  type ListMembersQuery,
  type Member,
  type MemberCard,
  type TeamRef,
  type UpdateMemberInput,
} from '@deskora/shared';
import { runInTransaction } from '../../config/database';
import { publish } from '../../events/domain-events';
import { requirePermission, type TenantContext } from '../../tenancy/tenant-context';
import type { PresenceStore } from '../../sockets/presence';
import { AppError } from '../../utils/app-error';
import * as audit from '../audit-logs/audit-log.service';
import * as invitations from '../invitations/invitation-records.service';
import * as teams from '../teams/team-records.service';
import * as tickets from '../tickets/ticket-records.service';
import * as users from '../users/user.service';
import type { MembershipDocument } from './membership.model';
import * as repository from './membership.repository';

const notFound = () => new AppError('NOT_FOUND', 'This member does not exist.');
const ownerProtected = (message: string) => new AppError('OWNER_PROTECTED', message);

const teamsOf = (member: MembershipDocument, refs: Map<string, TeamRef>) =>
  member.teamIds.flatMap((id) => refs.get(id.toString()) ?? []);

interface References {
  teams: Map<string, TeamRef>;
  online: Set<string>;
}

const toCard = (
  member: MembershipDocument,
  user: users.UserDocument,
  refs: References,
): MemberCard => ({
  id: member.id,
  name: user.name,
  teams: teamsOf(member, refs.teams),
  presence: refs.online.has(member.id) ? 'online' : 'offline',
});

const toMember = (
  member: MembershipDocument,
  user: users.UserDocument,
  refs: References,
): Member => ({
  ...toCard(member, user, refs),
  email: user.email,
  role: member.role,
  status: member.status,
  joinedAt: member.joinedAt.toISOString(),
});

/** Agents get names and teams of active colleagues. Emails, roles and status are left out. */
export async function list(
  tenant: TenantContext,
  query: ListMembersQuery,
  presence: PresenceStore,
): Promise<ApiPage<Member | MemberCard>> {
  const { search = '', role, teamId, status, page, limit } = query;
  const seesEverything = hasPermission(tenant, 'members.manage');
  if (!seesEverything && (role ?? status)) {
    // Otherwise the filter would reveal what the answer hides.
    throw new AppError('FORBIDDEN', 'Your role does not allow filtering by role or status.');
  }

  const members = await repository.listMembers(tenant, {
    role,
    teamId,
    status: seesEverything ? status : 'active',
  });
  const byUser = new Map(members.map((member) => [member.userId.toString(), member]));
  const [found, teamRefs] = await Promise.all([
    users.searchPage([...byUser.keys()], { search, includeEmail: seesEverything, page, limit }),
    teams.listRefs(tenant),
  ]);
  const online = await presence.findOnline(
    tenant.organizationId,
    found.users.flatMap((user) => byUser.get(user.id)?.id ?? []),
  );
  const refs = { teams: teamRefs, online };

  const present = seesEverything ? toMember : toCard;
  return {
    data: found.users.flatMap((user) => {
      const member = byUser.get(user.id);
      return member ? present(member, user, refs) : [];
    }),
    meta: {
      page,
      limit,
      total: found.total,
      totalPages: Math.ceil(found.total / limit),
    },
  };
}

const publishAccessChange = ({ organizationId }: TenantContext, id: string) =>
  publish('members.access_changed', { organizationId, membershipIds: [id] });

/** The checks shared by changing and removing someone. */
async function findManageable(tenant: TenantContext, id: string): Promise<MembershipDocument> {
  if (id === tenant.membershipId) {
    throw new AppError('CANNOT_CHANGE_SELF', 'Ask someone else to change your membership.');
  }
  const member = await repository.findMember(tenant, id);
  if (!member) throw notFound();
  if (member.role === 'owner') {
    throw ownerProtected('The owner cannot be changed. Transfer the ownership instead.');
  }
  if (member.role === 'admin') requirePermission(tenant, 'members.manage_admins');
  return member;
}

async function nameOf(member: MembershipDocument): Promise<string> {
  const names = await users.findNames([member.userId.toString()]);
  return names.get(member.userId.toString()) ?? 'Unknown';
}

export async function update(
  tenant: TenantContext,
  id: string,
  input: UpdateMemberInput,
  presence: PresenceStore,
): Promise<Member> {
  if (input.role === 'admin') requirePermission(tenant, 'members.manage_admins');

  const updated = await runInTransaction(async () => {
    const before = await findManageable(tenant, id);
    const oldTeamIds = before.teamIds.map(String);
    const role = input.role ?? before.role;
    const status = input.status ?? before.status;
    let teamIds = input.teamIds ?? oldTeamIds;
    if (role === 'agent' && teamIds.length === 0) {
      if (input.teamIds) throw teams.agentNeedsTeam();
      // An admin without teams who becomes an agent needs somewhere to work.
      teamIds = [tenant.defaultTeamId];
    }
    await teams.requireTeams(tenant, teamIds);

    const after = await repository.update(tenant, id, { role, status, teamIds });
    if (!after) throw notFound();
    const left = oldTeamIds.filter((teamId) => !teamIds.includes(teamId));
    await teams.clearLead(tenant, id, left);
    // Tickets they can no longer work on go back to the team.
    if (status === 'suspended') await tickets.releaseFrom(tenant, id);
    else if (role === 'agent') await tickets.releaseFrom(tenant, id, teamIds);
    // Someone who lost this power should not have open invitations left behind.
    const lostPower = status === 'suspended' || (before.role === 'admin' && role === 'agent');
    if (lostPower) await invitations.revokeAllBy(tenant, id);

    publishAccessChange(tenant, id);
    const target = { type: 'member' as const, id, label: await nameOf(after) };
    if (role !== before.role) {
      const changes = [{ field: 'role', from: before.role, to: role }];
      await audit.record(tenant, { action: 'member.role_changed', target, changes });
    }
    const teamChanges = audit.changesBetween(
      { teamIds: oldTeamIds.toSorted() },
      { teamIds: teamIds.toSorted() },
    );
    if (teamChanges.length > 0) {
      await audit.record(tenant, { action: 'member.teams_changed', target, changes: teamChanges });
    }
    if (status !== before.status) {
      const action = status === 'suspended' ? 'member.suspended' : 'member.reactivated';
      await audit.record(tenant, { action, target });
    }
    return after;
  });

  const [user, teamRefs, online] = await Promise.all([
    users.findById(updated.userId.toString()),
    teams.listRefs(tenant),
    presence.findOnline(tenant.organizationId, [id]),
  ]);
  if (!user) throw notFound();
  return toMember(updated, user, { teams: teamRefs, online });
}

/** The record stays, because old messages and history point to it. */
async function endMembership(
  tenant: TenantContext,
  member: MembershipDocument,
  action: 'member.removed' | 'member.left',
): Promise<void> {
  const id = member.id;
  await teams.clearLead(tenant, id, member.teamIds.map(String));
  await repository.update(tenant, id, { status: 'removed', teamIds: [], removedAt: new Date() });
  await invitations.revokeAllBy(tenant, id);
  await tickets.releaseFrom(tenant, id);
  publishAccessChange(tenant, id);
  await audit.record(tenant, {
    action,
    target: { type: 'member', id, label: await nameOf(member) },
  });
}

export const remove = (tenant: TenantContext, id: string): Promise<void> =>
  runInTransaction(async () => {
    const member = await findManageable(tenant, id);
    await endMembership(tenant, member, 'member.removed');
  });

export const leave = (tenant: TenantContext): Promise<void> =>
  runInTransaction(async () => {
    const member = await repository.findMember(tenant, tenant.membershipId);
    if (!member) throw notFound();
    if (member.role === 'owner') {
      throw ownerProtected('Transfer the ownership before you leave.');
    }
    await endMembership(tenant, member, 'member.left');
  });
