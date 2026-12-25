import { UNSENT_FILE_HOURS, type Attachment, type DownloadLink } from '@deskora/shared';
import { Types } from 'mongoose';
import type { FileStorage } from '../../storage/file-storage';
import type { CustomerContext } from '../../tenancy/customer-context';
import { customerActor, staffActor, type Actor } from '../../tenancy/history-fields';
import type { TenantContext, TenantScope } from '../../tenancy/tenant-context';
import { AppError } from '../../utils/app-error';
import * as tickets from '../tickets/ticket.service';
import { toAttachment } from './attachment-records.service';
import type { AttachmentDocument } from './attachment.model';
import * as repository from './attachment.repository';
import { cleanFileName, fileTypeOf } from './file-type';

const LINK_LIFETIME_MS = 5 * 60 * 1000;
const UNSENT_FOR_MS = UNSENT_FILE_HOURS * 60 * 60 * 1000;

/** The same answer for a file of someone else and one that does not exist. */
const notFound = () => new AppError('NOT_FOUND', 'This file does not exist.');

/** Someone who works with files. `requireTicket` fails if they may not see the ticket. */
interface FileUser {
  scope: TenantScope;
  actor: Actor;
  requireTicket: (id: string) => Promise<unknown>;
  mayOpen: (file: AttachmentDocument) => boolean;
}

export const asStaff = (tenant: TenantContext): FileUser => ({
  scope: tenant,
  actor: staffActor(tenant),
  requireTicket: (id) => tickets.requireVisible(tenant, id),
  mayOpen: () => true,
});
export const asCustomer = (customer: CustomerContext): FileUser => ({
  scope: customer,
  actor: customerActor(customer),
  requireTicket: (id) => tickets.requireOwn(customer, id),
  mayOpen: ({ visibility }) => visibility === 'public',
});

export interface UploadedFile {
  originalname: string;
  buffer: Buffer;
}

export type AttachmentService = ReturnType<typeof createAttachmentService>;

export function createAttachmentService({
  storage,
  environment,
}: {
  storage: FileStorage;
  /** Keeps the files of two installations apart that share one Cloudinary account. */
  environment: string;
}) {
  return {
    /** The file belongs to nothing yet. Sending a ticket or a message with its ID links it. */
    async upload(
      { scope, actor }: FileUser,
      { originalname, buffer }: UploadedFile,
    ): Promise<Attachment> {
      const fileName = cleanFileName(originalname);
      const mimeType = fileTypeOf(buffer, fileName);
      if (!mimeType) {
        throw new AppError(
          'FILE_TYPE_NOT_ALLOWED',
          'This kind of file is not allowed, or its content does not match its name.',
        );
      }
      const _id = new Types.ObjectId();
      // A download is named after the last part, so it holds the name in plain letters.
      const plainName = fileName.normalize('NFKD').replace(/[^\w.-]+/g, '_');
      // The record comes first. If the process dies now, the clean-up still finds the file.
      const file = await repository.create(scope, {
        _id,
        uploadedBy: actor,
        fileName,
        mimeType,
        sizeBytes: buffer.length,
        storageKey: `deskora/${environment}/${scope.organizationId}/${_id.toString()}/${plainName}`,
        expiresAt: new Date(Date.now() + UNSENT_FOR_MS),
      });
      try {
        await storage.save(file, buffer);
      } catch (error) {
        await repository.giveUp(scope, actor, file.id);
        throw error;
      }
      return toAttachment(file);
    },

    async download(user: FileUser, id: string): Promise<DownloadLink> {
      const { scope, actor, requireTicket, mayOpen } = user;
      const file = await repository.findById(scope, id);
      if (!file) throw notFound();
      if (file.expiresAt) {
        const isMine =
          file.uploadedBy.kind === actor.kind && String(file.uploadedBy.id) === String(actor.id);
        if (!isMine || file.expiresAt <= new Date()) throw notFound();
      } else {
        if (!file.ticketId || !mayOpen(file)) throw notFound();
        await requireTicket(file.ticketId.toString());
      }
      const expiresAt = new Date(Date.now() + LINK_LIFETIME_MS);
      return { url: storage.linkTo(file, expiresAt), expiresAt: expiresAt.toISOString() };
    },

    /** For someone who changes their mind before sending. */
    async discard({ scope, actor }: FileUser, id: string): Promise<void> {
      if (await repository.giveUp(scope, actor, id)) return;
      const file = await repository.findById(scope, id);
      const isMine =
        file?.uploadedBy.kind === actor.kind && String(file.uploadedBy.id) === String(actor.id);
      if (!file || !isMine) throw notFound();
      if (!file.expiresAt) {
        throw new AppError('ATTACHMENT_IN_USE', 'This file was already sent and stays.');
      }
    },
  };
}
