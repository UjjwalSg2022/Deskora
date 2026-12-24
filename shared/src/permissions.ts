export const ROLES = ['owner', 'admin', 'agent'] as const;
export type Role = (typeof ROLES)[number];

/**
 * `limited` means the role has the permission, but only for some records or only when a
 * setting allows it. The service that uses the permission applies that limit.
 */
export type Access = 'full' | 'limited' | 'none';

type Row = Readonly<Record<Role, Access>>;
const row = (owner: Access, admin: Access, agent: Access): Row => ({ owner, admin, agent });

/** The matrix in docs/blueprint/03-permissions.md. A test compares the two, cell by cell. */
export const ROLE_PERMISSIONS = {
  'org.read': row('full', 'full', 'full'),
  'org.update': row('full', 'none', 'none'),
  'org.delete': row('full', 'none', 'none'),
  'org.transfer': row('full', 'none', 'none'),
  'members.read': row('full', 'full', 'limited'),
  'members.invite': row('full', 'limited', 'none'),
  'members.manage': row('full', 'limited', 'none'),
  'members.manage_admins': row('full', 'none', 'none'),
  'teams.read': row('full', 'full', 'full'),
  'teams.manage': row('full', 'full', 'none'),
  'customers.read': row('full', 'full', 'limited'),
  'customers.write': row('full', 'full', 'limited'),
  'customers.block': row('full', 'full', 'none'),
  'customers.delete': row('full', 'full', 'none'),
  'taxonomy.read': row('full', 'full', 'full'),
  'taxonomy.manage': row('full', 'full', 'none'),
  'tickets.read': row('full', 'full', 'limited'),
  'tickets.create': row('full', 'full', 'full'),
  'tickets.update': row('full', 'full', 'limited'),
  'tickets.assign': row('full', 'full', 'limited'),
  'tickets.change_status': row('full', 'full', 'limited'),
  'tickets.bulk': row('full', 'full', 'limited'),
  'tickets.delete': row('full', 'full', 'none'),
  'messages.read': row('full', 'full', 'limited'),
  'messages.reply': row('full', 'full', 'limited'),
  'messages.note': row('full', 'full', 'limited'),
  'attachments.read': row('full', 'full', 'limited'),
  'attachments.upload': row('full', 'full', 'full'),
  'sla.read': row('full', 'full', 'full'),
  'sla.manage': row('full', 'limited', 'none'),
  'articles.read': row('full', 'full', 'limited'),
  'articles.manage': row('full', 'full', 'none'),
  'analytics.org': row('full', 'full', 'none'),
  'analytics.team': row('full', 'full', 'limited'),
  'analytics.self': row('full', 'full', 'full'),
  'notifications.self': row('full', 'full', 'full'),
  'audit.read': row('full', 'none', 'none'),
  'canned.read': row('full', 'full', 'full'),
  'canned.manage': row('full', 'full', 'none'),
} as const satisfies Record<string, Row>;

export type Permission = keyof typeof ROLE_PERMISSIONS;
export const PERMISSIONS = Object.keys(ROLE_PERMISSIONS) as Permission[];

/** Who is asking, and the workspace settings that change what a role may do. */
export interface PermissionHolder {
  role: Role;
  adminsCanManageSla: boolean;
}

export function hasPermission(holder: PermissionHolder, permission: Permission): boolean {
  if (permission === 'sla.manage' && holder.role === 'admin') return holder.adminsCanManageSla;
  return ROLE_PERMISSIONS[permission][holder.role] !== 'none';
}

export const permissionsOf = (holder: PermissionHolder): Permission[] =>
  PERMISSIONS.filter((permission) => hasPermission(holder, permission));
