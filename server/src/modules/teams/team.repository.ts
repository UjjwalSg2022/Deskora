import type { Types } from 'mongoose';
import { anyId, scoped, toId } from '../../tenancy/scoped';
import type { TenantScope } from '../../tenancy/tenant-context';
import { TeamModel } from './team.model';

const teams = (tenant: TenantScope) => scoped(TeamModel, tenant);
const byId = (id: string) => ({ _id: toId(id) });
const keyOf = (name: string) => name.toLowerCase();

export const list = (tenant: TenantScope, { includeArchived }: { includeArchived: boolean }) =>
  teams(tenant)
    .find(includeArchived ? {} : { archivedAt: null })
    .sort({ nameKey: 1, _id: 1 })
    .exec();

export const findById = (tenant: TenantScope, id: string) => teams(tenant).findOne(byId(id)).exec();

/** Includes archived ones, because old tickets still show them. */
export const findByIds = (tenant: TenantScope, ids: string[]) =>
  teams(tenant)
    .find({ _id: anyId(ids) })
    .exec();

export const findActive = (tenant: TenantScope, id: string) =>
  teams(tenant)
    .findOne({ ...byId(id), archivedAt: null })
    .exec();

/**
 * Finds which of these teams can be used, and marks them as touched. Inside a transaction
 * that makes MongoDB refuse to archive one of them at the same moment.
 */
export async function claimActive(tenant: TenantScope, ids: string[]): Promise<string[]> {
  const filter = { _id: anyId(ids), archivedAt: null };
  await teams(tenant).updateMany(filter, { $set: { updatedAt: new Date() } });
  const found = await teams(tenant).find(filter).select('_id').exec();
  return found.map((team) => team.id);
}

export const create = (
  tenant: TenantScope,
  fields: { _id?: Types.ObjectId; name: string; description?: string; leadMembershipId?: string },
) =>
  teams(tenant).create({
    ...(fields._id && { _id: fields._id }),
    name: fields.name,
    nameKey: keyOf(fields.name),
    description: fields.description,
    leadMembershipId: fields.leadMembershipId ? toId(fields.leadMembershipId) : null,
  });

export const update = (
  tenant: TenantScope,
  id: string,
  changes: { name?: string; description?: string; leadMembershipId?: string | null },
) =>
  teams(tenant).updateOne(
    { ...byId(id), archivedAt: null },
    { $set: { ...changes, ...(changes.name && { nameKey: keyOf(changes.name) }) } },
  );

export const archive = (tenant: TenantScope, id: string) =>
  teams(tenant).updateOne(
    { ...byId(id), archivedAt: null },
    { $set: { archivedAt: new Date(), leadMembershipId: null } },
  );

/** Someone who is no longer in a team cannot lead it. */
export const clearLead = (tenant: TenantScope, membershipId: string, teamIds: string[]) =>
  teams(tenant).updateMany(
    { _id: anyId(teamIds), leadMembershipId: toId(membershipId) },
    { $set: { leadMembershipId: null } },
  );
