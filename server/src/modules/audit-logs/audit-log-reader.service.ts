/** Reading the audit log. Writing is in audit-log.service.ts, which every module needs. */
import type {
  ApiCursorPage,
  AuditAction,
  AuditLogEntry,
  ListAuditLogsQuery,
} from '@deskora/shared';
import mongoose, { type HydratedDocument } from 'mongoose';
import { scoped, toId } from '../../tenancy/scoped';
import type { TenantContext } from '../../tenancy/tenant-context';
import { AppError } from '../../utils/app-error';
import { endOfDay, startOfDay } from '../../utils/calendar';
import { decodeCursor, olderThan, toCursorPage } from '../../utils/cursor';
import * as organizations from '../organizations/organization.service';
import { findStaffNames } from '../tickets/ticket-records.service';
import { AuditLogModel, type AuditLogFields } from './audit-log.model';

type StoredEntry = HydratedDocument<AuditLogFields> & { createdAt: Date };

/** Newest first. */
export async function list(
  tenant: TenantContext,
  { action, actorId, from, to, cursor, limit }: ListAuditLogsQuery,
): Promise<ApiCursorPage<AuditLogEntry>> {
  const organization = await organizations.findById(tenant.organizationId);
  if (!organization) throw new AppError('NOT_FOUND', 'This workspace does not exist.');
  const { timezone } = organization;

  const found = (await scoped(AuditLogModel, tenant)
    .find({
      ...(action && { action }),
      ...(actorId && { 'actor.id': toId(actorId) }),
      ...((from ?? to) && {
        createdAt: mongoose.trusted({
          ...(from && { $gte: startOfDay(from, timezone) }),
          ...(to && { $lt: endOfDay(to, timezone) }),
        }),
      }),
      // In a list of its own, because it also limits createdAt.
      ...(cursor && { $and: [olderThan(decodeCursor(cursor))] }),
    })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .exec()) as unknown as StoredEntry[];

  const { items, meta } = toCursorPage(found, limit);
  const actorIds = items.flatMap(({ actor }) => (actor.id ? [actor.id.toString()] : []));
  const names = await findStaffNames(tenant, [...new Set(actorIds)]);
  return { data: items.map((item) => toEntry(item, names)), meta };
}

function toEntry(
  entry: StoredEntry,
  names: Awaited<ReturnType<typeof findStaffNames>>,
): AuditLogEntry {
  const { id, action, actor, target, changes, ip, userAgent, createdAt } = entry;
  const actorId = actor.id?.toString() ?? null;
  return {
    id: id,
    action: action as AuditAction,
    actor: { id: actorId, name: names.get(actorId ?? '')?.name ?? null },
    target: { type: target.type, id: target.id.toString(), label: target.label },
    changes: (changes ?? []).map(({ field, from, to }) => ({
      field,
      from: (from as unknown) ?? null,
      to: (to as unknown) ?? null,
    })),
    ip: ip ?? null,
    userAgent: userAgent ?? null,
    createdAt: createdAt.toISOString(),
  };
}
