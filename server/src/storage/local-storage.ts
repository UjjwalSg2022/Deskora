import { API_PREFIX } from '@deskora/shared';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Router, type RequestHandler } from 'express';
import { AppError } from '../utils/app-error';
import type { FileStorage, StoredFile } from './file-storage';

/** What a link says. The signature makes sure that nobody else wrote it. */
type Ticket = StoredFile & { expiresAt: number };

/**
 * A folder on this computer, for development and tests. It behaves like Cloudinary: a file
 * opens only with a signed link that ends.
 */
export function createLocalStorage({ directory, appUrl }: { directory: string; appUrl: string }) {
  const root = path.resolve(directory);
  // Links live for minutes, so they may end when the API starts again.
  const secret = randomBytes(32);

  function pathOf({ storageKey }: Pick<StoredFile, 'storageKey'>): string {
    const full = path.resolve(root, storageKey);
    if (!full.startsWith(root + path.sep)) throw new Error('This file is outside the folder');
    return full;
  }

  const signatureOf = (text: string) => createHmac('sha256', secret).update(text).digest();

  function read(token: string): Ticket | null {
    const [text = '', signature = ''] = token.split('.');
    const given = Buffer.from(signature, 'base64url');
    const expected = signatureOf(text);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    const ticket = JSON.parse(Buffer.from(text, 'base64url').toString()) as Ticket;
    return ticket.expiresAt > Date.now() ? ticket : null;
  }

  const download: RequestHandler<{ token: string }> = (req, res, next) => {
    const ticket = read(req.params.token);
    if (!ticket) throw new AppError('NOT_FOUND', 'This link has expired.');
    res.type(ticket.mimeType);
    // Dotfiles are allowed, because the folder itself can start with a dot.
    res.download(pathOf(ticket), ticket.fileName, { dotfiles: 'allow' }, (error) => {
      if (error) next(res.headersSent ? error : new AppError('NOT_FOUND', 'This file is gone.'));
    });
  };

  const storage: FileStorage = {
    async save(file, content) {
      const target = pathOf(file);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, content);
    },
    remove: (file) => rm(pathOf(file), { force: true }),
    linkTo({ storageKey, fileName, mimeType }, expiresAt) {
      const ticket: Ticket = { storageKey, fileName, mimeType, expiresAt: expiresAt.getTime() };
      const text = Buffer.from(JSON.stringify(ticket)).toString('base64url');
      return `${appUrl}${API_PREFIX}/files/${text}.${signatureOf(text).toString('base64url')}`;
    },
  };

  /** Mounted at /files. With Cloudinary these downloads do not reach our server at all. */
  const routes = (): Router => Router().get('/:token', download);
  return { ...storage, routes };
}
