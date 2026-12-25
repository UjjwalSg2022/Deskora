import { z } from 'zod';
import { calendarDay, cursorLimit, objectId } from './fields';

/** Everything that is written to the audit log. */
export const AUDIT_ACTIONS = [
  'workspace.created',
  'workspace.updated',
  'workspace.business_hours_changed',
  'workspace.deletion_requested',
  'workspace.restored',
  'workspace.ownership_transferred',
  'invitation.created',
  'invitation.resent',
  'invitation.revoked',
  'member.joined',
  'member.role_changed',
  'member.teams_changed',
  'member.suspended',
  'member.reactivated',
  'member.removed',
  'member.left',
  'team.created',
  'team.updated',
  'team.members_changed',
  'team.archived',
  'category.created',
  'category.updated',
  'tag.created',
  'tag.updated',
  'tag.deleted',
  'sla_policy.created',
  'sla_policy.updated',
  'sla_policy.made_default',
  'sla_policy.deleted',
  'customer.blocked',
  'customer.unblocked',
  'customer.anonymised',
  'ticket.deleted',
  'ticket.restored',
  'article.published',
  'article.unpublished',
  'article.deleted',
  'article_category.deleted',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const listAuditLogsSchema = z
  .strictObject({
    action: z.enum(AUDIT_ACTIONS).optional(),
    actorId: objectId.optional(),
    /** Calendar days in the timezone of the workspace. Both are included. */
    from: calendarDay.optional(),
    to: calendarDay.optional(),
    cursor: z.string().max(200).optional(),
    limit: cursorLimit,
  })
  .refine(({ from, to }) => !from || !to || from <= to, {
    path: ['to'],
    message: 'Must not be before the start.',
  });
export type ListAuditLogsQuery = z.infer<typeof listAuditLogsSchema>;

export interface AuditLogEntry {
  id: string;
  action: AuditAction;
  /** The name is null if the person no longer has an account. */
  actor: { id: string | null; name: string | null };
  /** The label is the name at that time. */
  target: { type: string; id: string; label: string };
  changes: { field: string; from: unknown; to: unknown }[];
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
}
