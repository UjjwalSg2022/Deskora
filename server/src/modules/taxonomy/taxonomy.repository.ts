import type { TagColor } from '@deskora/shared';
import mongoose from 'mongoose';
import { anyId, scoped, toId } from '../../tenancy/scoped';
import type { TenantScope } from '../../tenancy/tenant-context';
import { escapeRegex } from '../../utils/escape-regex';
import { CategoryModel } from './category.model';
import { TagModel } from './tag.model';

const categories = (tenant: TenantScope) => scoped(CategoryModel, tenant);
const tags = (tenant: TenantScope) => scoped(TagModel, tenant);
const keyOf = (name: string) => name.toLowerCase();
const byId = (id: string) => ({ _id: toId(id) });
const withKey = <T extends { name?: string }>(changes: T) => ({
  ...changes,
  ...(changes.name && { nameKey: keyOf(changes.name) }),
});

export const listCategories = (
  tenant: TenantScope,
  { includeArchived }: { includeArchived: boolean },
) =>
  categories(tenant)
    .find(includeArchived ? {} : { archivedAt: null })
    .sort({ nameKey: 1, _id: 1 })
    .exec();

/** Includes archived ones, because old tickets still show them. */
export const findCategories = (tenant: TenantScope, ids: string[]) =>
  categories(tenant)
    .find({ _id: anyId(ids) })
    .exec();

export const findCategory = (tenant: TenantScope, id: string) =>
  categories(tenant).findOne(byId(id)).exec();

export const createCategory = (
  tenant: TenantScope,
  {
    defaultTeamId,
    slaPolicyId,
    ...fields
  }: { name: string; defaultTeamId?: string; slaPolicyId?: string; visibleInPortal?: boolean },
) =>
  categories(tenant).create({
    ...withKey(fields),
    defaultTeamId: defaultTeamId ? toId(defaultTeamId) : null,
    slaPolicyId: slaPolicyId ? toId(slaPolicyId) : null,
  });

export const createCategories = (tenant: TenantScope, names: readonly string[]) =>
  categories(tenant).createMany(names.map((name) => ({ name, nameKey: keyOf(name) })));

export const updateCategory = (
  tenant: TenantScope,
  id: string,
  changes: {
    name?: string;
    defaultTeamId?: string | null;
    slaPolicyId?: string | null;
    visibleInPortal?: boolean;
    archivedAt?: Date | null;
  },
) => categories(tenant).updateOne(byId(id), { $set: withKey(changes) });

/** Sends new tickets to another team, for when a team is archived. */
export const replaceDefaultTeam = (tenant: TenantScope, from: string, to: string) =>
  categories(tenant).updateMany({ defaultTeamId: toId(from) }, { $set: { defaultTeamId: to } });

/** For a policy that is deleted. Its categories use the default one again. */
export const clearPolicy = (tenant: TenantScope, policyId: string) =>
  categories(tenant).updateMany({ slaPolicyId: toId(policyId) }, { $set: { slaPolicyId: null } });

export const listTags = (tenant: TenantScope, search?: string) =>
  tags(tenant)
    .find(search ? { nameKey: mongoose.trusted({ $regex: `^${escapeRegex(keyOf(search))}` }) } : {})
    .sort({ nameKey: 1, _id: 1 })
    .exec();

export const findTags = (tenant: TenantScope, ids: string[]) =>
  tags(tenant)
    .find({ _id: anyId(ids) })
    .exec();

export const createTag = (tenant: TenantScope, fields: { name: string; color: TagColor }) =>
  tags(tenant).create({ ...fields, nameKey: keyOf(fields.name) });

export const updateTag = (
  tenant: TenantScope,
  id: string,
  changes: { name?: string; color?: TagColor },
) => tags(tenant).updateOne(byId(id), { $set: withKey(changes) });

export const findTag = (tenant: TenantScope, id: string) => tags(tenant).findOne(byId(id)).exec();

export const deleteTag = (tenant: TenantScope, id: string) => tags(tenant).deleteOne(byId(id));
