/** SLA policies for other modules. The rules for changing one are in sla-policy.service.ts. */
import type { SlaTargets } from '@deskora/shared';
import type { TenantScope } from '../../tenancy/tenant-context';
import { AppError } from '../../utils/app-error';
import type { PolicySnapshot } from './sla-clock';
import type { SlaPolicyDocument } from './sla-policy.model';
import * as repository from './sla-policy.repository';

const HOUR = 60;
const STARTER_TARGETS: SlaTargets = {
  urgent: { firstResponseMinutes: 30, resolutionMinutes: 4 * HOUR },
  high: { firstResponseMinutes: HOUR, resolutionMinutes: 8 * HOUR },
  medium: { firstResponseMinutes: 4 * HOUR, resolutionMinutes: 24 * HOUR },
  low: { firstResponseMinutes: 8 * HOUR, resolutionMinutes: 48 * HOUR },
};

export async function createDefaultPolicy(tenant: TenantScope): Promise<void> {
  await repository.create(tenant, {
    name: 'Standard',
    isDefault: true,
    hoursMode: 'business',
    targets: STARTER_TARGETS,
    escalation: { notifyTeamLead: true, notifyAdmins: true, raisePriority: false },
  });
}

/** For workspaces from before policies existed. */
export async function addMissingDefaultPolicy(tenant: TenantScope): Promise<boolean> {
  if (await repository.findDefault(tenant)) return false;
  await createDefaultPolicy(tenant);
  return true;
}

/** Call it inside the transaction that uses the policy. */
export async function requirePolicy(tenant: TenantScope, id: string, path: string): Promise<void> {
  if (await repository.claim(tenant, id)) return;
  throw new AppError('VALIDATION_ERROR', 'Some fields need attention.', [
    { path, message: 'Choose a policy from the list.' },
  ]);
}

/** Plain values without anything of Mongoose, so they can be copied to a ticket. */
export function termsOf(policy: SlaPolicyDocument): PolicySnapshot {
  const { name, hoursMode, targets, escalation } = policy.toObject();
  return { name, hoursMode, targets, escalation } as unknown as PolicySnapshot;
}

/** The given policy, or else the default one. Null in a workspace that has none yet. */
export async function choosePolicy(
  tenant: TenantScope,
  preferredId: string | undefined,
): Promise<{ id: string; snapshot: PolicySnapshot } | null> {
  const preferred = preferredId && (await repository.findUsable(tenant, preferredId));
  const policy = preferred || (await repository.findDefault(tenant));
  return policy && { id: policy.id, snapshot: termsOf(policy) };
}
