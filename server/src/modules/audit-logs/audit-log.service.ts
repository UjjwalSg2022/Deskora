import type { AuditAction } from '@deskora/shared';
import { scoped, toId } from '../../tenancy/scoped';
import type { TenantContext } from '../../tenancy/tenant-context';
import type { Change } from '../../utils/changes';
import { staffActor } from '../../tenancy/history-fields';
import { AuditLogModel } from './audit-log.model';

const LIFETIME_MS = 365 * 24 * 60 * 60 * 1000;

export { changesBetween } from '../../utils/changes';

export interface AuditEvent {
  action: AuditAction;
  target: {
    type:
      | 'workspace'
      | 'invitation'
      | 'member'
      | 'team'
      | 'category'
      | 'tag'
      | 'sla_policy'
      | 'customer'
      | 'ticket'
      | 'article'
      | 'article_category';
    id: string;
    label: string;
  };
  changes?: Change[];
}

/**
 * Call it inside the transaction that makes the change, so that a change can never be
 * saved without its entry. There is deliberately no function to edit or delete one.
 */
export async function record(
  tenant: Pick<TenantContext, 'organizationId' | 'membershipId' | 'origin'>,
  { action, target, changes }: AuditEvent,
): Promise<void> {
  await scoped(AuditLogModel, tenant).create({
    actor: staffActor(tenant),
    action,
    target: { ...target, id: toId(target.id) },
    ...(changes?.length && { changes: changes as never }),
    ...tenant.origin,
    expiresAt: new Date(Date.now() + LIFETIME_MS),
  });
}
