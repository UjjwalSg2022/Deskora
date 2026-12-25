import { permissionsOf, type Permission, type WorkspaceSummary } from '@deskora/shared';
import type { RequestOrigin, TenantContext } from '../../tenancy/tenant-context';
import * as memberships from '../memberships/membership.service';
import type { OrganizationDocument } from './organization.model';
import * as organizations from './organization.repository';

/** A workspace waiting for deletion is closed to all but its owner, and in the end to them too. */
const isOpenTo = (organization: OrganizationDocument, { role }: memberships.MembershipDocument) =>
  organization.status !== 'pending_deletion' || (role === 'owner' && !organization.purgeStartedAt);

/** The workspaces that this person can open, oldest membership first. */
export async function listOwn(userId: string): Promise<WorkspaceSummary[]> {
  const own = await memberships.listOwnActive(userId);
  const found = await organizations.findByIds(own.map((item) => item.organizationId.toString()));
  const byId = new Map(found.map((organization) => [organization.id, organization]));

  return own.flatMap((membership) => {
    const organization = byId.get(membership.organizationId.toString());
    if (!organization || !isOpenTo(organization, membership)) return [];
    return {
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      status: organization.status,
      role: membership.role,
      membershipId: membership.id,
    };
  });
}

export const findOwn = (workspaces: WorkspaceSummary[], id: string | null) =>
  workspaces.find((workspace) => workspace.id === id)?.id ?? null;

/** The preferred workspace if it is still available, or else the first active one. */
export const chooseDefault = (
  workspaces: WorkspaceSummary[],
  preferred: string | null | undefined,
): string | null =>
  findOwn(workspaces, preferred ?? null) ??
  workspaces.find((workspace) => workspace.status === 'active')?.id ??
  workspaces[0]?.id ??
  null;

export interface OpenedWorkspace {
  tenant: TenantContext;
  organization: OrganizationDocument;
}

/** Checks the membership in the database. Returns null if this person has no access. */
export async function open(
  userId: string,
  organizationId: string | null,
  origin: RequestOrigin,
): Promise<OpenedWorkspace | null> {
  if (!organizationId) return null;
  const [membership, organization] = await Promise.all([
    memberships.findActiveByUser({ organizationId }, userId),
    organizations.findById(organizationId),
  ]);
  if (!membership || !organization || !isOpenTo(organization, membership)) return null;

  const tenant: TenantContext = {
    organizationId,
    membershipId: membership.id,
    userId,
    role: membership.role,
    teamIds: membership.teamIds.map(String),
    adminsCanManageSla: organization.settings?.adminsCanManageSla ?? true,
    defaultTeamId: organization.defaultTeamId.toString(),
    origin,
  };
  return { tenant, organization };
}

export async function listPermissions(
  userId: string,
  organizationId: string | null,
): Promise<Permission[]> {
  const origin = { ip: undefined, userAgent: undefined, requestId: '' };
  const opened = await open(userId, organizationId, origin);
  return opened ? permissionsOf(opened.tenant) : [];
}
