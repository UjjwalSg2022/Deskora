import type { Permission } from '@deskora/shared';

const PAGES: { path: string; label: string; needs: Permission }[] = [
  { path: 'general', label: 'General', needs: 'org.update' },
  { path: 'members', label: 'Members', needs: 'members.manage' },
  { path: 'teams', label: 'Teams', needs: 'teams.manage' },
  { path: 'taxonomy', label: 'Categories and tags', needs: 'taxonomy.manage' },
  { path: 'sla', label: 'SLA and hours', needs: 'sla.manage' },
  { path: 'audit-log', label: 'Audit log', needs: 'audit.read' },
];

/** The settings that this person may open, in the order of the tabs. */
export const settingsPages = (can: (permission: Permission) => boolean) =>
  PAGES.filter(({ needs }) => can(needs));
