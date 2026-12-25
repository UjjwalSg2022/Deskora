import { MAX_FILE_BYTES } from '@deskora/shared';
import type { RequestHandler } from 'express';
import multer, { MulterError } from 'multer';
import { AppError } from '../utils/app-error';

/** Files wait in memory until they are checked, so this many at once need 100 MB at most. */
const MAX_AT_ONCE = 10;

/**
 * Reads the one file of a multipart request into `req.file`. Run it after the checks that say
 * who is asking, so that a stranger cannot make the server read anything.
 */
export function receiveFile(): RequestHandler {
  const read = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 0, parts: 1 },
    // Browsers send the name as UTF-8 without saying so.
    defParamCharset: 'utf8',
  }).single('file');
  let running = 0;

  return (req, res, next) => {
    if (running >= MAX_AT_ONCE) {
      throw new AppError('SERVICE_UNAVAILABLE', 'Many files are arriving. Try again in a moment.');
    }
    running += 1;
    // Also when the browser goes away in the middle.
    res.once('close', () => (running -= 1));
    read(req, res, (error: unknown) => {
      if (error instanceof MulterError) {
        next(
          error.code === 'LIMIT_FILE_SIZE'
            ? new AppError('FILE_TOO_LARGE', 'This file is larger than 10 MB.')
            : new AppError('MALFORMED_REQUEST', 'Send one file in the field "file".'),
        );
      } else if (error) {
        next(new AppError('MALFORMED_REQUEST', 'The file could not be read.'));
      } else if (!req.file) {
        const details = [{ path: 'file', message: 'Choose a file.' }];
        next(new AppError('VALIDATION_ERROR', 'Choose a file.', details));
      } else next();
    });
  };
}
