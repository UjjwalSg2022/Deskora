import type { InvitableRole, InvitationStatus } from '@deskora/shared';
import mongoose from 'mongoose';
import { scoped, toId } from '../../tenancy/scoped';
import type { TenantScope } from '../../tenancy/tenant-context';
import { systemScope } from '../../tenancy/tenant-guard';
import { InvitationModel, type InvitationDocument } from './invitation.model';

const invitations = (tenant: TenantScope) => scoped(InvitationModel, tenant);
const PENDING = { status: 'pending' } as const;

/** Reads across organizations, but only the one invitation that this secret link opens. */
export const findUsableByToken = (tokenHash: string) =>
  InvitationModel.findOne({
    ...PENDING,
    tokenHash,
    expiresAt: mongoose.trusted({ $gt: new Date() }),
  })
    .setOptions(systemScope('invitation-token'))
    .exec() as Promise<InvitationDocument | null>;

export const findById = (tenant: TenantScope, id: string) =>
  invitations(tenant)
    .findOne({ _id: toId(id) })
    .exec() as Promise<InvitationDocument | null>;

export const findPending = (tenant: TenantScope, email: string) =>
  invitations(tenant)
    .findOne({ ...PENDING, email })
    .exec() as Promise<InvitationDocument | null>;

export const list = (tenant: TenantScope, status?: InvitationStatus) =>
  invitations(tenant)
    .find(status ? { status } : {})
    .sort({ createdAt: -1, _id: -1 })
    .limit(200)
    .exec() as Promise<InvitationDocument[]>;

export interface InvitationFields {
  role: InvitableRole;
  teamIds: string[];
  invitedBy: string;
  tokenHash: string;
  expiresAt: Date;
}

export const create = (tenant: TenantScope, email: string, fields: InvitationFields) =>
  invitations(tenant).create({
    ...fields,
    email,
    teamIds: fields.teamIds.map(toId),
    invitedBy: toId(fields.invitedBy),
  }) as Promise<InvitationDocument>;

/** Changes an invitation only while it is still pending and still has the same link. */
export const updatePending = (
  tenant: TenantScope,
  { id, tokenHash }: { id: string; tokenHash: string },
  changes: Partial<InvitationFields> & { status?: InvitationStatus },
) =>
  invitations(tenant).updateOne(
    { ...PENDING, _id: toId(id), tokenHash },
    { $set: changes },
  ) as Promise<InvitationDocument | null>;

export const revokeAllBy = (tenant: TenantScope, membershipId: string) =>
  invitations(tenant).updateMany(
    { ...PENDING, invitedBy: toId(membershipId) },
    { $set: { status: 'revoked' } },
  );
