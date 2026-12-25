import type { FileType } from '@deskora/shared';
import mongoose, { type Types } from 'mongoose';
import type { Actor } from '../../tenancy/history-fields';
import { anyId, scoped, toId } from '../../tenancy/scoped';
import type { TenantScope } from '../../tenancy/tenant-context';
import { systemScope } from '../../tenancy/tenant-guard';
import { AttachmentModel, type AttachmentDocument } from './attachment.model';

const attachments = (tenant: TenantScope) => scoped(AttachmentModel, tenant);
const uploadedBy = ({ kind, id }: Actor) => ({ 'uploadedBy.kind': kind, 'uploadedBy.id': id });
/** Someone could still send it now. */
const unsent = () => ({ expiresAt: mongoose.trusted({ $gt: new Date() }) });

export interface NewAttachment {
  _id: Types.ObjectId;
  uploadedBy: Actor;
  fileName: string;
  mimeType: FileType;
  sizeBytes: number;
  storageKey: string;
  expiresAt: Date;
}

export const create = (tenant: TenantScope, fields: NewAttachment) =>
  attachments(tenant).create(fields) as Promise<AttachmentDocument>;

export const findById = (tenant: TenantScope, id: string) =>
  attachments(tenant)
    .findOne({ _id: toId(id) })
    .exec() as Promise<AttachmentDocument | null>;

export const findByIds = (tenant: TenantScope, ids: string[]) =>
  attachments(tenant)
    .find({ _id: anyId(ids) })
    .exec() as Promise<AttachmentDocument[]>;

/** Those of the description, in the order of their upload. */
export const findOfDescription = (tenant: TenantScope, ticketId: string) =>
  attachments(tenant)
    .find({ ticketId: toId(ticketId), messageId: null, expiresAt: null })
    .sort({ _id: 1 })
    .exec() as Promise<AttachmentDocument[]>;

/** Returns how many files are linked now. Someone can send only what they uploaded themselves. */
export const link = (
  tenant: TenantScope,
  owner: Actor,
  ids: string[],
  to: {
    ticketId: Types.ObjectId;
    messageId: Types.ObjectId | null;
    visibility: 'public' | 'internal';
  },
) =>
  attachments(tenant).updateMany(
    { _id: anyId(ids), ...uploadedBy(owner), ...unsent() },
    { $set: { ...to, expiresAt: null } },
  );

const LONG_AGO = new Date(0);

/** From now on nobody can send or open it, and the next clean-up deletes it. */
export const giveUp = (tenant: TenantScope, owner: Actor, id: string) =>
  attachments(tenant).updateOne(
    { _id: toId(id), ...uploadedBy(owner), ...unsent() },
    { $set: { expiresAt: LONG_AGO } },
  ) as Promise<AttachmentDocument | null>;

export const giveUpTicket = (tenant: TenantScope, ticketId: string) =>
  attachments(tenant).updateMany({ ticketId: toId(ticketId) }, { $set: { expiresAt: LONG_AGO } });

export const remove = (tenant: TenantScope, id: string) =>
  attachments(tenant).deleteOne({ _id: toId(id) });

export const listAll = (tenant: TenantScope, limit: number) =>
  attachments(tenant).find({}).limit(limit).exec() as Promise<AttachmentDocument[]>;

/** Files of all organizations whose time is over. */
export const listExpired = (before: Date, { limit, except }: { limit: number; except: string[] }) =>
  AttachmentModel.find({
    expiresAt: mongoose.trusted({ $lte: before }),
    ...(except.length > 0 && { _id: mongoose.trusted({ $nin: except.map(toId) }) }),
  })
    .setOptions(systemScope('file-cleanup'))
    .select('organizationId storageKey')
    .limit(limit)
    .exec();
