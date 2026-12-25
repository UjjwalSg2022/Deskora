import type { ApiSuccess, Attachment, DownloadLink } from '@deskora/shared';
import { Router, type RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { Guards } from '../../middlewares/guards';
import { createRateLimit } from '../../middlewares/rate-limit';
import { tenantOf } from '../../tenancy/tenant-context';
import { pathId } from '../../utils/object-id';
import { asStaff, type AttachmentService } from './attachment.service';

type Params = Record<string, string>;

/** For staff. Mounted at /attachments. */
export function attachmentRoutes(dependencies: {
  guards: Guards;
  redis: Redis;
  logger: Logger;
  files: AttachmentService;
  receiveFile: RequestHandler;
}): Router {
  const { guards, redis, logger, files, receiveFile } = dependencies;
  const { inWorkspace } = guards;
  const uploading = createRateLimit({
    redis,
    logger,
    name: 'upload',
    windowMs: 10 * 60_000,
    limit: 20,
    keyBy: (req) => tenantOf(req).userId,
  });

  const upload: RequestHandler = async (req, res) => {
    const attachment = await files.upload(asStaff(tenantOf(req)), req.file!);
    res.status(201).json({ data: attachment } satisfies ApiSuccess<Attachment>);
  };
  const download: RequestHandler<Params> = async (req, res) => {
    const link = await files.download(asStaff(tenantOf(req)), pathId(req.params.attachmentId));
    res.json({ data: link } satisfies ApiSuccess<DownloadLink>);
  };
  const discard: RequestHandler<Params> = async (req, res) => {
    await files.discard(asStaff(tenantOf(req)), pathId(req.params.attachmentId));
    res.status(204).end();
  };

  const router = Router();
  router.post('/', inWorkspace('attachments.upload'), uploading, receiveFile, upload);
  router.get('/:attachmentId/download', inWorkspace('attachments.read'), download);
  router.delete('/:attachmentId', inWorkspace('attachments.upload'), discard);
  return router;
}
