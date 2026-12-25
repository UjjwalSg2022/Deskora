import { listAuditLogsSchema } from '@deskora/shared';
import type { AuditLogFilters } from './audit-log-api';

const { action, actorId, from, to } = listAuditLogsSchema.shape;

/** Reads the address. Anything a person mistyped there is ignored. */
export function readAuditFilters(params: URLSearchParams): AuditLogFilters {
  const read = (name: string) => params.get(name) ?? undefined;
  const first = from.safeParse(read('from')).data;
  const last = to.safeParse(read('to')).data;
  return {
    action: action.safeParse(read('action')).data,
    actorId: actorId.safeParse(read('actor')).data,
    from: first,
    // Someone who has just moved the start behind the end sees everything after the start.
    to: first && last && last < first ? undefined : last,
  };
}
