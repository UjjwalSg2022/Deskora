import type { AuditAction, AuditLogEntry, Role } from '@deskora/shared';
import { ROLE_LABELS } from '../../utils/labels';

/** The middle of a sentence: "Asha" + "created the team" + "Billing". */
export const ACTION_TEXTS: Record<AuditAction, string> = {
  'workspace.created': 'created the workspace',
  'workspace.updated': 'changed the settings of',
  'workspace.business_hours_changed': 'changed the business hours of',
  'workspace.deletion_requested': 'asked to delete the workspace',
  'workspace.restored': 'restored the workspace',
  'workspace.ownership_transferred': 'handed over the ownership of',
  'invitation.created': 'invited',
  'invitation.resent': 'sent another invitation to',
  'invitation.revoked': 'withdrew the invitation of',
  'member.joined': 'accepted the invitation as',
  'member.role_changed': 'changed the role of',
  'member.teams_changed': 'changed the teams of',
  'member.suspended': 'suspended',
  'member.reactivated': 'reactivated',
  'member.removed': 'removed the member',
  'member.left': 'left the workspace as',
  'team.created': 'created the team',
  'team.updated': 'changed the team',
  'team.members_changed': 'changed the members of the team',
  'team.archived': 'archived the team',
  'category.created': 'created the category',
  'category.updated': 'changed the category',
  'tag.created': 'created the tag',
  'tag.updated': 'changed the tag',
  'tag.deleted': 'deleted the tag',
  'sla_policy.created': 'created the SLA policy',
  'sla_policy.updated': 'changed the SLA policy',
  'sla_policy.made_default': 'made this SLA policy the default:',
  'sla_policy.deleted': 'deleted the SLA policy',
  'customer.blocked': 'blocked the customer',
  'customer.unblocked': 'unblocked the customer',
  'customer.anonymised': 'deleted the data of the customer',
  'ticket.deleted': 'deleted the ticket',
  'ticket.restored': 'restored the ticket',
  'article.published': 'published the article',
  'article.unpublished': 'took the article offline:',
  'article.deleted': 'deleted the article',
  'article_category.deleted': 'deleted the article category',
};

/** The same actions as names in a list. */
export const ACTION_NAMES: Record<AuditAction, string> = {
  'workspace.created': 'Workspace created',
  'workspace.updated': 'Workspace settings changed',
  'workspace.business_hours_changed': 'Business hours changed',
  'workspace.deletion_requested': 'Workspace deletion requested',
  'workspace.restored': 'Workspace restored',
  'workspace.ownership_transferred': 'Ownership handed over',
  'invitation.created': 'Invitation sent',
  'invitation.resent': 'Invitation sent again',
  'invitation.revoked': 'Invitation withdrawn',
  'member.joined': 'Member joined',
  'member.role_changed': 'Role changed',
  'member.teams_changed': 'Teams of a member changed',
  'member.suspended': 'Member suspended',
  'member.reactivated': 'Member reactivated',
  'member.removed': 'Member removed',
  'member.left': 'Member left',
  'team.created': 'Team created',
  'team.updated': 'Team changed',
  'team.members_changed': 'Members of a team changed',
  'team.archived': 'Team archived',
  'category.created': 'Category created',
  'category.updated': 'Category changed',
  'tag.created': 'Tag created',
  'tag.updated': 'Tag changed',
  'tag.deleted': 'Tag deleted',
  'sla_policy.created': 'SLA policy created',
  'sla_policy.updated': 'SLA policy changed',
  'sla_policy.made_default': 'Default SLA policy changed',
  'sla_policy.deleted': 'SLA policy deleted',
  'customer.blocked': 'Customer blocked',
  'customer.unblocked': 'Customer unblocked',
  'customer.anonymised': 'Customer data deleted',
  'ticket.deleted': 'Ticket deleted',
  'ticket.restored': 'Ticket restored',
  'article.published': 'Article published',
  'article.unpublished': 'Article taken offline',
  'article.deleted': 'Article deleted',
  'article_category.deleted': 'Article category deleted',
};

/** Turns the IDs in an entry into names. */
export interface AuditNames {
  person: (id: string) => string;
  team: (id: string) => string;
  policy: (id: string) => string;
}
type Write = (value: unknown, names: AuditNames) => string | null;

const NOTHING = 'nothing';
const list = (values: unknown, write: (id: string) => string) =>
  Array.isArray(values) && values.length > 0
    ? values.map((value) => write(String(value))).join(', ')
    : 'nobody';
/** For values without IDs in them. Objects are too long for one line. */
const plain: Write = (value) => {
  if (value === null || value === '') return NOTHING;
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  return typeof value === 'string' || typeof value === 'number' ? String(value) : null;
};
const one =
  (name: keyof AuditNames): Write =>
  (value, names) =>
    typeof value === 'string' ? names[name](value) : NOTHING;

const FIELDS: Record<string, [label: string, write?: Write]> = {
  name: ['Name'],
  description: ['Description'],
  timezone: ['Timezone'],
  adminsCanManageSla: ['Admins can change SLA'],
  portalEnabled: ['Customer portal'],
  autoCloseDays: ['Days until solved tickets close'],
  businessHours: ['Business hours'],
  role: ['Role', (value) => ROLE_LABELS[value as Role] ?? plain(value, NO_NAMES)],
  teamIds: [
    'Teams',
    (value, names) => (Array.isArray(value) && value.length > 0 ? list(value, names.team) : 'none'),
  ],
  membershipIds: ['Members', (value, names) => list(value, names.person)],
  leadMembershipId: ['Team lead', one('person')],
  ownerMembershipId: ['Owner', one('person')],
  ticketsMovedToTeamId: ['Tickets moved to', one('team')],
  defaultTeamId: ['Team for new tickets', one('team')],
  slaPolicyId: ['SLA policy', one('policy')],
  visibleInPortal: ['Shown in the portal'],
  archivedAt: ['Archived', (value) => (value ? 'yes' : 'no')],
  color: ['Colour'],
  hoursMode: ['Hours', (value) => (value === 'calendar' ? 'day and night' : 'business hours')],
  targets: ['Targets'],
  escalation: ['Escalation'],
  reason: ['Reason'],
};
const NO_NAMES: AuditNames = { person: String, team: String, policy: String };

/** "Role: Agent → Admin". Only what is new if there was nothing before. */
export const describeChanges = ({ changes }: AuditLogEntry, names: AuditNames): string[] =>
  changes.map(({ field, from, to }) => {
    const [label, write = plain] = FIELDS[field] ?? [field];
    const [before, after] = [write(from, names), write(to, names)];
    if (after === null || (before === null && from !== null)) return `${label} changed`;
    return from === null || from === '' ? `${label}: ${after}` : `${label}: ${before} → ${after}`;
  });
