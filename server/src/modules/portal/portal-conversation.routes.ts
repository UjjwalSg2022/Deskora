import {
  listMessagesSchema,
  postPortalMessageSchema,
  type ApiSuccess,
  type PortalMessage,
  type PostPortalMessageInput,
} from '@deskora/shared';
import { Router, type RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { PortalGuard } from '../../middlewares/portal-guard';
import { createRateLimit } from '../../middlewares/rate-limit';
import { parseInput, validateBody } from '../../middlewares/validate';
import { customerOf } from '../../tenancy/customer-context';
import { pathId } from '../../utils/object-id';
import * as conversations from '../conversations/conversation.service';

type Params = Record<string, string>;

const list: RequestHandler<Params> = async (req, res) => {
  const query = parseInput(listMessagesSchema, req.query);
  const id = pathId(req.params.ticketId);
  res.json(await conversations.listForCustomer(customerOf(req), id, query));
};

const post: RequestHandler<Params, unknown, PostPortalMessageInput> = async (req, res) => {
  const { message, created } = await conversations.postAsCustomer(
    customerOf(req),
    pathId(req.params.ticketId),
    req.body,
  );
  res.status(created ? 201 : 200).json({ data: message } satisfies ApiSuccess<PortalMessage>);
};

const markRead: RequestHandler<Params> = async (req, res) => {
  await conversations.markReadByCustomer(customerOf(req), pathId(req.params.ticketId));
  res.status(204).end();
};

/** For customers. Mounted at /portal. Nobody can get a customer token before Phase 8. */
export function portalConversationRoutes(dependencies: {
  inPortal: PortalGuard;
  redis: Redis;
  logger: Logger;
}): Router {
  const { inPortal, redis, logger } = dependencies;
  const posting = createRateLimit({
    redis,
    logger,
    name: 'portal-post-message',
    windowMs: 60_000,
    limit: 30,
    keyBy: (req) => customerOf(req).customerId,
  });

  const router = Router();
  router.get('/:orgSlug/tickets/:ticketId/messages', inPortal, list);
  router.post(
    '/:orgSlug/tickets/:ticketId/messages',
    inPortal,
    validateBody(postPortalMessageSchema),
    posting,
    post,
  );
  router.post('/:orgSlug/tickets/:ticketId/read', inPortal, markRead);
  return router;
}
