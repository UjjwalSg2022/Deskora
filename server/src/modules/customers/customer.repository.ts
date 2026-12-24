import type { CreateCustomerInput, CustomerStatus, ListCustomersQuery } from '@deskora/shared';
import mongoose from 'mongoose';
import { anyId, anyOf, scoped, toId } from '../../tenancy/scoped';
import type { TenantScope } from '../../tenancy/tenant-context';
import { escapeRegex } from '../../utils/escape-regex';
import { CustomerModel, type CustomerDocument } from './customer.model';

const customers = (tenant: TenantScope) => scoped(CustomerModel, tenant);
const present = () => ({ status: anyOf<CustomerStatus>(['active', 'blocked']) });

/** Someone whose data was erased no longer exists for anyone who looks them up. */
export const findPresent = (tenant: TenantScope, id: string) =>
  customers(tenant)
    .findOne({ _id: toId(id), ...present() })
    .exec() as Promise<CustomerDocument | null>;

/** Includes erased ones, because their tickets remain. */
export const findByIds = (tenant: TenantScope, ids: string[]) =>
  customers(tenant)
    .find({ _id: anyId(ids) })
    .exec() as Promise<CustomerDocument[]>;

export const findByEmail = (tenant: TenantScope, email: string) =>
  customers(tenant).findOne({ email }).exec() as Promise<CustomerDocument | null>;

/** `onlyIds` limits the list to customers that the caller may see. */
export async function searchPage(
  tenant: TenantScope,
  { search, status, sort, page, limit }: ListCustomersQuery,
  onlyIds?: string[],
): Promise<{ customers: CustomerDocument[]; total: number }> {
  const startsWith = (text: string) =>
    mongoose.trusted({ $regex: `^${escapeRegex(text)}`, $options: 'i' });
  const filter = {
    ...(status ? { status } : present()),
    ...(onlyIds && { _id: anyId(onlyIds) }),
    ...(search && { $or: [{ name: startsWith(search) }, { email: startsWith(search) }] }),
  };
  const field = sort.replace('-', '');
  const direction = sort.startsWith('-') ? -1 : 1;
  const [found, total] = await Promise.all([
    customers(tenant)
      .find(filter)
      .collation({ locale: 'en', strength: 2 })
      .sort({ [field]: direction, _id: direction })
      .skip((page - 1) * limit)
      .limit(limit)
      .exec() as Promise<CustomerDocument[]>,
    customers(tenant).count(filter),
  ]);
  return { customers: found, total };
}

export const create = (tenant: TenantScope, input: CreateCustomerInput) =>
  customers(tenant).create({ ...input, source: 'staff' }) as Promise<CustomerDocument>;

export function update(
  tenant: TenantScope,
  id: string,
  changes: { name?: string; phone?: string | null; company?: string | null },
) {
  const entries = Object.entries(changes);
  const set = Object.fromEntries(entries.filter(([, value]) => value !== null));
  const unset = Object.fromEntries(
    entries.filter(([, value]) => value === null).map(([field]) => [field, 1]),
  );
  return customers(tenant).updateOne(
    { _id: toId(id), ...present() },
    { $set: set, $unset: unset },
  ) as Promise<CustomerDocument | null>;
}

export const changeStatus = (
  tenant: TenantScope,
  id: string,
  from: CustomerStatus,
  to: CustomerStatus,
) => customers(tenant).updateOne({ _id: toId(id), status: from }, { $set: { status: to } });

/** Replaces everything personal. The record stays, so tickets and reports stay correct. */
export const anonymise = (tenant: TenantScope, id: string) =>
  customers(tenant).updateOne(
    { _id: toId(id), ...present() },
    {
      $set: {
        name: 'Deleted customer',
        // .invalid is reserved, so no such address can ever receive mail.
        email: `deleted-${id}@deskora.invalid`,
        status: 'anonymised',
      },
      $unset: { phone: 1, company: 1 },
    },
  );
