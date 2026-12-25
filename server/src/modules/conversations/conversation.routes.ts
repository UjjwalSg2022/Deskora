import {
  listMessagesSchema,
  postMessageSchema,
  type ApiSuccess,
  type Message,
  type PostMessageInput,
} from '@deskora/shared';
import { Router, type RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { Guards } from '../../middlewares/guards';
import { createRateLimit } from '../../middlewares/rate-limit';
import { parseInput, validateBody } from '../../middlewares/validate';
import { tenantOf } from '../../tenancy/tenant-context';
import { pathId } from '../../utils/object-id';
import * as conversations from './conversation.service';

type Params = Record<string, string>;

const list: RequestHandler<Params> = async (req, res) => {
  const query = parseInput(listMessagesSchema, req.query);
  res.json(await conversations.listForStaff(tenantOf(req), pathId(req.params.ticketId), query));
};

const post: RequestHandler<Params, unknown, PostMessageInput> = async (req, res) => {
  const { message, created } = await conversations.postAsStaff(
    tenantOf(req),
    pathId(req.params.ticketId),
    req.body,
  );
  res.status(created ? 201 : 200).json({ data: message } satisfies ApiSuccess<Message>);
};

const markRead: RequestHandler<Params> = async (req, res) => {
  await conversations.markReadByStaff(tenantOf(req), pathId(req.params.ticketId));
  res.status(204).end();
};

/** For staff. Mounted at /tickets. */
export function conversationRoutes(dependencies: {
  guards: Guards;
  redis: Redis;
  logger: Logger;
}): Router {
  const { guards, redis, logger } = dependencies;
  const { inWorkspace } = guards;
  const posting = createRateLimit({
    redis,
    logger,
    name: 'post-message',
    windowMs: 60_000,
    limit: 30,
    keyBy: (req) => tenantOf(req).userId,
  });

  const router = Router();
  router.get('/:ticketId/messages', inWorkspace('messages.read'), list);
  // The service also checks messages.note when the message is a note.
  router.post(
    '/:ticketId/messages',
    inWorkspace('messages.reply'),
    validateBody(postMessageSchema),
    posting,
    post,
  );
  router.post('/:ticketId/read', inWorkspace('messages.read'), markRead);
  return router;
}
