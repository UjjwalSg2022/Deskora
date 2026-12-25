import type { BusinessHours, OrganizationStatus, UpdateWorkspaceInput } from '@deskora/shared';
import mongoose, { type Types } from 'mongoose';
import type { TenantScope } from '../../tenancy/tenant-context';
import { OrganizationModel, type OrganizationDocument } from './organization.model';

export async function create(fields: {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  timezone: string;
  defaultTeamId: Types.ObjectId;
}): Promise<OrganizationDocument> {
  return await new OrganizationModel(fields).save();
}

export const findById = (id: string): Promise<OrganizationDocument | null> =>
  OrganizationModel.findById(id).exec();

export const findBySlug = (slug: string): Promise<OrganizationDocument | null> =>
  OrganizationModel.findOne({ slug }).exec();

export const findByIds = (ids: string[]): Promise<OrganizationDocument[]> =>
  OrganizationModel.find({ _id: mongoose.trusted({ $in: ids }) }).exec();

/** For data migrations only. A request never looks at more than one organization. */
export const listAllIds = async (): Promise<string[]> =>
  (await OrganizationModel.find().select('_id').exec()).map((organization) => organization.id);

export async function slugExists(slug: string): Promise<boolean> {
  return (await OrganizationModel.exists({ slug })) !== null;
}

const update = ({ organizationId }: TenantScope, filter: object, changes: object) =>
  OrganizationModel.findOneAndUpdate(
    { _id: organizationId, ...filter },
    { $set: changes },
    { returnDocument: 'after', runValidators: true },
  ).exec();

export function updateDetails(
  tenant: TenantScope,
  { settings, ...details }: UpdateWorkspaceInput,
): Promise<OrganizationDocument | null> {
  // Dotted paths change the given settings and leave the others alone.
  const changes: Record<string, unknown> = { ...details };
  for (const [key, value] of Object.entries(settings ?? {})) changes[`settings.${key}`] = value;
  return update(tenant, {}, changes);
}

export const setBusinessHours = (tenant: TenantScope, businessHours: BusinessHours) =>
  update(tenant, {}, { businessHours });

/** Matches only while the status is still `from`. */
export const changeStatus = (
  tenant: TenantScope,
  from: OrganizationStatus,
  to: { status: OrganizationStatus; purgeAt: Date | null },
) => update(tenant, { status: from, purgeStartedAt: null }, to);

/** Workspaces whose time to change their mind is over, also those that are half erased. */
export const listToPurge = async (now: Date): Promise<string[]> =>
  (
    await OrganizationModel.find({
      status: 'pending_deletion',
      purgeAt: mongoose.trusted({ $lte: now }),
    })
      .select('_id')
      .exec()
  ).map((organization) => organization.id);

/** Returns false if the owner restored it a moment ago. */
export const startPurge = async (tenant: TenantScope, now: Date): Promise<boolean> =>
  (await update(
    tenant,
    { status: 'pending_deletion', purgeAt: mongoose.trusted({ $lte: now }) },
    { purgeStartedAt: now },
  )) !== null;

export async function erase({ organizationId }: TenantScope): Promise<void> {
  await OrganizationModel.deleteOne({ _id: organizationId });
}
