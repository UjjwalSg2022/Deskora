import type { CreateSlaPolicyInput, SlaPolicy, UpdateSlaPolicyInput } from '@deskora/shared';
import { runInTransaction } from '../../config/database';
import type { TenantContext } from '../../tenancy/tenant-context';
import { AppError } from '../../utils/app-error';
import { isDuplicateKey } from '../../utils/mongo-errors';
import * as audit from '../audit-logs/audit-log.service';
import * as taxonomy from '../taxonomy/taxonomy-records.service';
import type { SlaPolicyDocument } from './sla-policy.model';
import * as repository from './sla-policy.repository';
import { termsOf } from './sla-records.service';

const notFound = () => new AppError('NOT_FOUND', 'This SLA policy does not exist.');

const toPolicy = (policy: SlaPolicyDocument): SlaPolicy => ({
  id: policy.id,
  isDefault: policy.isDefault,
  ...termsOf(policy),
});
const targetOf = ({ id, name }: SlaPolicyDocument) => ({
  type: 'sla_policy' as const,
  id: id,
  label: name,
});

/** Saves a change with its audit entry, and explains a name that is already used. */
async function save(work: () => Promise<SlaPolicyDocument>): Promise<SlaPolicy> {
  try {
    return toPolicy(await runInTransaction(work));
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    throw new AppError('NAME_TAKEN', 'This name is already used.');
  }
}

export async function list(tenant: TenantContext): Promise<SlaPolicy[]> {
  return (await repository.list(tenant)).map(toPolicy);
}

export async function get(tenant: TenantContext, id: string): Promise<SlaPolicy> {
  const policy = await repository.findUsable(tenant, id);
  if (!policy) throw notFound();
  return toPolicy(policy);
}

export const create = (tenant: TenantContext, input: CreateSlaPolicyInput): Promise<SlaPolicy> =>
  save(async () => {
    const policy = await repository.create(tenant, input);
    await audit.record(tenant, { action: 'sla_policy.created', target: targetOf(policy) });
    return policy;
  });

/** Tickets carry a copy of their policy, so this counts for new tickets only. */
export const update = (
  tenant: TenantContext,
  id: string,
  input: UpdateSlaPolicyInput,
): Promise<SlaPolicy> =>
  save(async () => {
    const before = await repository.findUsable(tenant, id);
    const after = before && (await repository.update(tenant, id, input));
    if (!after) throw notFound();
    await audit.record(tenant, {
      action: 'sla_policy.updated',
      target: targetOf(after),
      changes: audit.changesBetween({ ...termsOf(before) }, { ...termsOf(after) }),
    });
    return after;
  });

export const makeDefault = (tenant: TenantContext, id: string): Promise<SlaPolicy> =>
  save(async () => {
    const chosen = await repository.findUsable(tenant, id);
    if (!chosen) throw notFound();
    if (chosen.isDefault) return chosen;
    const policy = await repository.makeDefault(tenant, id);
    if (!policy) throw notFound();
    await audit.record(tenant, { action: 'sla_policy.made_default', target: targetOf(policy) });
    return policy;
  });

/** The record stays, because tickets point to it. Its categories go back to the default. */
export const remove = (tenant: TenantContext, id: string): Promise<void> =>
  runInTransaction(async () => {
    const policy = await repository.findUsable(tenant, id);
    if (!policy) throw notFound();
    if (policy.isDefault || !(await repository.archive(tenant, id))) {
      throw new AppError('DEFAULT_POLICY', 'Make another policy the default first.');
    }
    await taxonomy.clearPolicy(tenant, id);
    await audit.record(tenant, { action: 'sla_policy.deleted', target: targetOf(policy) });
  });
