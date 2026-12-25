import {
  isReservedSlug,
  type BusinessHours,
  type CreateWorkspaceInput,
  type DeleteWorkspaceInput,
  type TransferOwnershipInput,
  type UpdateWorkspaceInput,
  type Workspace,
} from '@deskora/shared';
import { Types } from 'mongoose';
import { runInTransaction } from '../../config/database';
import { publish } from '../../events/domain-events';
import type { RequestOrigin, TenantContext } from '../../tenancy/tenant-context';
import { AppError } from '../../utils/app-error';
import { isDuplicateKey } from '../../utils/mongo-errors';
import * as audit from '../audit-logs/audit-log.service';
import * as memberships from '../memberships/membership.service';
import * as sla from '../sla/sla-records.service';
import * as taxonomy from '../taxonomy/taxonomy-records.service';
import * as teams from '../teams/team-records.service';
import * as users from '../users/user.service';
import type { OrganizationDocument } from './organization.model';
import * as repository from './organization.repository';

const DELETION_GRACE_MS = 30 * 24 * 60 * 60 * 1000;

const notFound = () => new AppError('NOT_FOUND', 'This workspace does not exist.');
const invalidField = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 'Some fields need attention.', [{ path, message }]);

function toWorkspace(
  { role, membershipId }: Pick<TenantContext, 'role' | 'membershipId'>,
  organization: OrganizationDocument,
): Workspace {
  // toObject() turns Mongoose's own lists and nested documents into plain values.
  const { businessHours, settings } = organization.toObject();
  return {
    id: organization.id,
    name: organization.name,
    slug: organization.slug,
    status: organization.status,
    role,
    membershipId,
    timezone: organization.timezone,
    defaultTeamId: organization.defaultTeamId.toString(),
    businessHours,
    settings: settings as Workspace['settings'],
    purgeAt: organization.purgeAt?.toISOString() ?? null,
    createdAt: organization.createdAt.toISOString(),
  };
}

const targetOf = (organization: OrganizationDocument) => ({
  type: 'workspace' as const,
  id: organization.id,
  label: organization.name,
});

/** Ends every live connection. People who still have access connect again by themselves. */
const publishAccessChange = ({ organizationId }: TenantContext) =>
  publish('workspace.access_changed', { organizationId });

async function requirePassword(userId: string, password: string): Promise<void> {
  if (!(await users.checkPasswordById(userId, password))) {
    throw new AppError('INVALID_CREDENTIALS', 'The password is incorrect.');
  }
}

export async function isSlugAvailable(slug: string): Promise<boolean> {
  return !isReservedSlug(slug) && !(await repository.slugExists(slug));
}

/** The workspace and everything it starts with are saved together, or nothing is. */
export async function create(
  userId: string,
  { name, slug, timezone }: CreateWorkspaceInput,
  origin: RequestOrigin,
): Promise<Workspace> {
  const slugTaken = new AppError('SLUG_TAKEN', 'This address is not available.', [
    { path: 'slug', message: 'Choose another address.' },
  ]);
  if (isReservedSlug(slug)) throw slugTaken;

  // The three documents point to each other, so their IDs are chosen first.
  const organizationId = new Types.ObjectId();
  const defaultTeamId = new Types.ObjectId();
  const membershipId = new Types.ObjectId();
  const tenant = {
    organizationId: organizationId.toString(),
    membershipId: membershipId.toString(),
    origin,
  };
  try {
    const organization = await runInTransaction(async () => {
      const created = await repository.create({
        _id: organizationId,
        name,
        slug,
        timezone,
        defaultTeamId,
      });
      await teams.createDefault(tenant, defaultTeamId);
      await taxonomy.createStarterCategories(tenant);
      await sla.createDefaultPolicy(tenant);
      await memberships.create(tenant, {
        _id: membershipId,
        userId,
        role: 'owner',
        teamIds: [defaultTeamId.toString()],
      });
      await audit.record(tenant, { action: 'workspace.created', target: targetOf(created) });
      return created;
    });
    return toWorkspace({ role: 'owner', membershipId: tenant.membershipId }, organization);
  } catch (error) {
    // The unique index decides, because two people can ask for one address together.
    if (isDuplicateKey(error)) throw slugTaken;
    throw error;
  }
}

export async function get(tenant: TenantContext): Promise<Workspace> {
  const organization = await repository.findById(tenant.organizationId);
  if (!organization) throw notFound();
  return toWorkspace(tenant, organization);
}

export async function update(
  tenant: TenantContext,
  input: UpdateWorkspaceInput,
): Promise<Workspace> {
  return runInTransaction(async () => {
    const before = await repository.findById(tenant.organizationId);
    const after = await repository.updateDetails(tenant, input);
    if (!before || !after) throw notFound();
    if (input.settings?.portalEnabled === false) publishAccessChange(tenant);

    const fieldsOf = ({ name, timezone, settings }: Workspace) => ({ name, timezone, ...settings });
    await audit.record(tenant, {
      action: 'workspace.updated',
      target: targetOf(after),
      changes: audit.changesBetween(
        fieldsOf(toWorkspace(tenant, before)),
        fieldsOf(toWorkspace(tenant, after)),
      ),
    });
    return toWorkspace(tenant, after);
  });
}

export async function setBusinessHours(
  tenant: TenantContext,
  businessHours: BusinessHours,
): Promise<Workspace> {
  return runInTransaction(async () => {
    const before = await repository.findById(tenant.organizationId);
    const after = await repository.setBusinessHours(tenant, businessHours);
    if (!before || !after) throw notFound();
    await audit.record(tenant, {
      action: 'workspace.business_hours_changed',
      target: targetOf(after),
      changes: audit.changesBetween(
        { businessHours: toWorkspace(tenant, before).businessHours },
        { businessHours },
      ),
    });
    return toWorkspace(tenant, after);
  });
}

/** Closes the workspace now. Its data stays for 30 days, so the owner can change their mind. */
export async function requestDeletion(
  tenant: TenantContext,
  { confirmSlug, password }: DeleteWorkspaceInput,
): Promise<{ purgeAt: string }> {
  const current = await repository.findById(tenant.organizationId);
  if (!current) throw notFound();
  if (confirmSlug !== current.slug) {
    throw invalidField('confirmSlug', 'Type the address of this workspace.');
  }
  await requirePassword(tenant.userId, password);

  const purgeAt = new Date(Date.now() + DELETION_GRACE_MS);
  await runInTransaction(async () => {
    const closed = await repository.changeStatus(tenant, 'active', {
      status: 'pending_deletion',
      purgeAt,
    });
    if (!closed) throw new AppError('WORKSPACE_READ_ONLY', 'This workspace is already closed.');
    publishAccessChange(tenant);
    await audit.record(tenant, {
      action: 'workspace.deletion_requested',
      target: targetOf(closed),
    });
  });
  return { purgeAt: purgeAt.toISOString() };
}

export async function restore(tenant: TenantContext): Promise<Workspace> {
  return runInTransaction(async () => {
    const restored = await repository.changeStatus(tenant, 'pending_deletion', {
      status: 'active',
      purgeAt: null,
    });
    if (!restored) {
      throw new AppError('NOT_PENDING_DELETION', 'This workspace is not waiting for deletion.');
    }
    await audit.record(tenant, { action: 'workspace.restored', target: targetOf(restored) });
    return toWorkspace(tenant, restored);
  });
}

export async function transferOwnership(
  tenant: TenantContext,
  { membershipId, password }: TransferOwnershipInput,
): Promise<Workspace> {
  if (membershipId === tenant.membershipId) {
    throw new AppError('CANNOT_CHANGE_SELF', 'You already own this workspace.');
  }
  await requirePassword(tenant.userId, password);

  return runInTransaction(async () => {
    const heir = await memberships.findMember(tenant, membershipId);
    if (!heir || heir.status !== 'active') {
      throw invalidField('membershipId', 'Choose an active member of this workspace.');
    }
    // First the old owner steps down, because the database never allows two owners.
    const steppedDown = await memberships.update(
      tenant,
      tenant.membershipId,
      { role: 'admin' },
      'owner',
    );
    if (!steppedDown) throw new AppError('FORBIDDEN', 'You no longer own this workspace.');
    await memberships.update(tenant, membershipId, { role: 'owner' });
    publish('members.access_changed', {
      organizationId: tenant.organizationId,
      membershipIds: [tenant.membershipId, membershipId],
    });

    const organization = await repository.findById(tenant.organizationId);
    if (!organization) throw notFound();
    await audit.record(tenant, {
      action: 'workspace.ownership_transferred',
      target: targetOf(organization),
      changes: [{ field: 'ownerMembershipId', from: tenant.membershipId, to: membershipId }],
    });
    return toWorkspace({ ...tenant, role: 'admin' }, organization);
  });
}
