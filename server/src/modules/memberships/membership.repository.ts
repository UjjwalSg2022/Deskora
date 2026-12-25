import type { MemberStatus, NotificationPreferences, Role } from '@deskora/shared';
import type { Types } from 'mongoose';
import { anyId, anyOf, scoped, toId } from '../../tenancy/scoped';
import type { TenantScope } from '../../tenancy/tenant-context';
import { systemScope } from '../../tenancy/tenant-guard';
import { MembershipModel, type MembershipDocument } from './membership.model';

const memberships = (tenant: TenantScope) => scoped(MembershipModel, tenant);
const NOT_REMOVED = () => ({ status: anyOf<MemberStatus>(['active', 'suspended']) });

/** Reads across organizations, but only the caller's own memberships. */
export const listOwnActive = (userId: string): Promise<MembershipDocument[]> =>
  MembershipModel.find({ userId, status: 'active' })
    .setOptions(systemScope('own-memberships'))
    .sort({ joinedAt: 1, _id: 1 })
    .exec();

export const findActiveByUser = (tenant: TenantScope, userId: string) =>
  memberships(tenant)
    .findOne({ userId: toId(userId), status: 'active' })
    .exec();

/** Includes removed members, because a returning person gets the same record back. */
export const findByUser = (tenant: TenantScope, userId: string) =>
  memberships(tenant)
    .findOne({ userId: toId(userId) })
    .exec();

/** Removed members do not count: to everyone else they no longer exist. */
export const findMember = (tenant: TenantScope, id: string) =>
  memberships(tenant)
    .findOne({ _id: toId(id), ...NOT_REMOVED() })
    .exec();

export const listMembers = (
  tenant: TenantScope,
  filter: { ids?: string[]; role?: Role; teamId?: string; status?: MemberStatus } = {},
) =>
  memberships(tenant)
    .find({
      ...(filter.status ? { status: filter.status } : NOT_REMOVED()),
      ...(filter.ids && { _id: anyId(filter.ids) }),
      ...(filter.role && { role: filter.role }),
      ...(filter.teamId && { teamIds: toId(filter.teamId) }),
    })
    .exec();

/** Includes removed members, because old tickets still show their names. */
export const findByIds = (tenant: TenantScope, ids: string[]) =>
  memberships(tenant)
    .find({ _id: anyId(ids) })
    .exec();

/**
 * Reads a member and marks the record as touched. Inside a transaction that makes MongoDB
 * refuse to remove or move this person at the same moment.
 */
export const claim = (tenant: TenantScope, id: string) =>
  memberships(tenant).updateOne({ _id: toId(id) }, { $set: { updatedAt: new Date() } });

export interface MembershipChanges {
  role?: Role;
  teamIds?: string[];
  status?: MemberStatus;
  joinedAt?: Date;
  removedAt?: Date | null;
  notificationPreferences?: NotificationPreferences;
}

export const create = (
  tenant: TenantScope,
  fields: { _id?: Types.ObjectId; userId: string; role: Role; teamIds: string[] },
): Promise<MembershipDocument> =>
  memberships(tenant).create({
    ...(fields._id && { _id: fields._id }),
    userId: toId(fields.userId),
    role: fields.role,
    teamIds: fields.teamIds.map(toId),
    status: 'active',
    joinedAt: new Date(),
  });

/** With `whileRole`, it matches only if nobody changed the role in the meantime. */
export const update = (
  tenant: TenantScope,
  id: string,
  changes: MembershipChanges,
  whileRole?: Role,
) =>
  memberships(tenant).updateOne(
    { _id: toId(id), ...(whileRole && { role: whileRole }) },
    { $set: changes },
  );

export const addTeam = (tenant: TenantScope, ids: string[], teamId: string) =>
  memberships(tenant).updateMany(
    { _id: anyId(ids) },
    {
      $addToSet: { teamIds: teamId },
    },
  );

export const removeTeam = (tenant: TenantScope, ids: string[], teamId: string) =>
  memberships(tenant).updateMany({ _id: anyId(ids) }, { $pull: { teamIds: teamId } });

export async function countByTeam(tenant: TenantScope): Promise<Map<string, number>> {
  const rows = await memberships(tenant).aggregate<{ _id: Types.ObjectId; count: number }>(
    { status: { $in: ['active', 'suspended'] } },
    { $unwind: '$teamIds' },
    { $group: { _id: '$teamIds', count: { $sum: 1 } } },
  );
  return new Map(rows.map((row) => [row._id.toString(), row.count]));
}
