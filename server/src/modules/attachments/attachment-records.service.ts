/** What tickets, messages and jobs need from files. The rest is in attachment.service.ts. */
import type { Attachment } from '@deskora/shared';
import type { Types } from 'mongoose';
import type { FileStorage } from '../../storage/file-storage';
import type { Actor } from '../../tenancy/history-fields';
import type { TenantScope } from '../../tenancy/tenant-context';
import { AppError } from '../../utils/app-error';
import type { AttachmentDocument } from './attachment.model';
import * as repository from './attachment.repository';

export { giveUpTicket } from './attachment.repository';

const PAGE = 100;
/** Someone may be sending the file at the moment when its time ends. */
const MARGIN_MS = 60 * 60 * 1000;

export const toAttachment = (file: AttachmentDocument): Attachment => ({
  id: file.id,
  fileName: file.fileName,
  mimeType: file.mimeType,
  sizeBytes: file.sizeBytes,
});

/** Call it inside the transaction that saves the ticket or message. */
export async function linkFiles(
  tenant: TenantScope,
  owner: Actor,
  ids: string[] | undefined,
  to: {
    ticketId: Types.ObjectId;
    messageId?: Types.ObjectId;
    visibility: 'public' | 'internal';
  },
): Promise<void> {
  if (!ids?.length) return;
  const linked = await repository.link(tenant, owner, ids, { messageId: null, ...to });
  if (linked !== ids.length) {
    throw new AppError('ATTACHMENT_INVALID', 'A file is no longer available. Add it again.');
  }
}

export const findOfDescription = async (
  tenant: TenantScope,
  ticketId: string,
): Promise<Attachment[]> =>
  (await repository.findOfDescription(tenant, ticketId)).map(toAttachment);

export async function findByIds(
  tenant: TenantScope,
  ids: string[],
): Promise<Map<string, Attachment>> {
  if (ids.length === 0) return new Map();
  const files = await repository.findByIds(tenant, ids);
  return new Map(files.map((file) => [file.id, toAttachment(file)]));
}

/** The content goes first. If that fails, the record is still there for the next attempt. */
async function erase(
  storage: FileStorage,
  { id, organizationId, storageKey }: AttachmentDocument,
): Promise<void> {
  await storage.remove({ storageKey });
  await repository.remove({ organizationId: organizationId.toString() }, id);
}

/** Deletes files that were never sent, and those of tickets that were erased. */
export async function eraseExpired(
  storage: FileStorage,
  onFailure: (error: unknown, attachmentId: string) => void,
): Promise<number> {
  const before = new Date(Date.now() - MARGIN_MS);
  const failed: string[] = [];
  let erased = 0;
  for (;;) {
    const files = await repository.listExpired(before, { limit: PAGE, except: failed });
    for (const file of files) {
      try {
        await erase(storage, file);
        erased += 1;
      } catch (error) {
        failed.push(file.id);
        onFailure(error, file.id);
      }
    }
    if (files.length < PAGE) return erased;
  }
}

/** For a workspace that is erased. Fails if a file cannot be deleted, so that it is tried again. */
export async function eraseAll(tenant: TenantScope, storage: FileStorage): Promise<void> {
  for (;;) {
    const files = await repository.listAll(tenant, PAGE);
    if (files.length === 0) return;
    for (const file of files) await erase(storage, file);
  }
}
