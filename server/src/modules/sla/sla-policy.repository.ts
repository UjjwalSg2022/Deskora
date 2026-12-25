import type { CreateSlaPolicyInput, UpdateSlaPolicyInput } from '@deskora/shared';
import { scoped, toId } from '../../tenancy/scoped';
import type { TenantScope } from '../../tenancy/tenant-context';
import { SlaPolicyModel } from './sla-policy.model';

const policies = (tenant: TenantScope) => scoped(SlaPolicyModel, tenant);
const keyOf = (name: string) => name.toLowerCase();
const usable = (id: string) => ({ _id: toId(id), archivedAt: null });

export const list = (tenant: TenantScope) =>
  policies(tenant).find({ archivedAt: null }).sort({ isDefault: -1, nameKey: 1, _id: 1 }).exec();

export const findUsable = (tenant: TenantScope, id: string) =>
  policies(tenant).findOne(usable(id)).exec();

/**
 * Like findUsable, and marks the policy as touched. Inside a transaction that makes MongoDB
 * refuse to delete it at the same moment.
 */
export const claim = (tenant: TenantScope, id: string) =>
  policies(tenant).updateOne(usable(id), { $set: { updatedAt: new Date() } });

export const findDefault = (tenant: TenantScope) =>
  policies(tenant).findOne({ isDefault: true }).exec();

export const create = (
  tenant: TenantScope,
  fields: CreateSlaPolicyInput & { isDefault?: boolean },
) => policies(tenant).create({ ...fields, nameKey: keyOf(fields.name) });

export const update = (tenant: TenantScope, id: string, changes: UpdateSlaPolicyInput) =>
  policies(tenant).updateOne(usable(id), {
    $set: { ...changes, ...(changes.name && { nameKey: keyOf(changes.name) }) },
  });

/** First the old default steps down, because the database never allows two. */
export async function makeDefault(tenant: TenantScope, id: string) {
  await policies(tenant).updateOne({ isDefault: true }, { $set: { isDefault: false } });
  return policies(tenant).updateOne(usable(id), { $set: { isDefault: true } });
}

export const archive = (tenant: TenantScope, id: string) =>
  policies(tenant).updateOne(
    { ...usable(id), isDefault: false },
    { $set: { archivedAt: new Date() } },
  );
