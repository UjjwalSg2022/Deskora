import {
  createPortalTicketSchema,
  listNotificationsSchema,
  listPortalTicketsSchema,
  rateTicketSchema,
  type ApiSuccess,
  type Attachment,
  type CategoryRef,
  type CreatePortalTicketInput,
  type DownloadLink,
  type PortalNotification,
  type PortalTicket,
  type RateTicketInput,
  type TicketRating,
} from '@deskora/shared';
import { Router, type RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { PortalGuards } from '../../middlewares/portal-guard';
import { createRateLimit } from '../../middlewares/rate-limit';
import { parseInput, validateBody } from '../../middlewares/validate';
import { customerOf } from '../../tenancy/customer-context';
import { pathId } from '../../utils/object-id';
import { asCustomer, type AttachmentService } from '../attachments/attachment.service';
import * as notifications from '../notifications/portal-notification.service';
import * as tickets from '../tickets/customer-ticket.service';

type Params = Record<string, string>;
type Handler = RequestHandler<Params>;
type Body<T> = RequestHandler<Params, unknown, T>;

const listCategories: Handler = async (req, res) => {
  const categories = await tickets.listCategories(customerOf(req));
  res.json({ data: categories } satisfies ApiSuccess<CategoryRef[]>);
};
const list: Handler = async (req, res) => {
  const query = parseInput(listPortalTicketsSchema, req.query);
  res.json(await tickets.list(customerOf(req), query));
};
const get: Handler = async (req, res) => {
  const ticket = await tickets.get(customerOf(req), pathId(req.params.ticketId));
  res.json({ data: ticket } satisfies ApiSuccess<PortalTicket>);
};
const create: Body<CreatePortalTicketInput> = async (req, res) => {
  const ticket = await tickets.create(customerOf(req), req.body);
  res.status(201).json({ data: ticket } satisfies ApiSuccess<PortalTicket>);
};
const rate: Body<RateTicketInput> = async (req, res) => {
  const rating = await tickets.rate(customerOf(req), pathId(req.params.ticketId), req.body);
  res.status(201).json({ data: rating } satisfies ApiSuccess<TicketRating>);
};

const listNotifications: Handler = async (req, res) => {
  const query = parseInput(listNotificationsSchema, req.query);
  res.json(await notifications.list(customerOf(req), query));
};
const countNotifications: Handler = async (req, res) => {
  const count = await notifications.countUnread(customerOf(req));
  res.json({ data: { count } } satisfies ApiSuccess<{ count: number }>);
};
const readNotification: Handler = async (req, res) => {
  const id = pathId(req.params.notificationId);
  const notification = await notifications.markRead(customerOf(req), id);
  res.json({ data: notification } satisfies ApiSuccess<PortalNotification>);
};
const readAllNotifications: Handler = async (req, res) => {
  await notifications.markAllRead(customerOf(req));
  res.status(204).end();
};

/** What a signed-in customer does with their own tickets. Mounted at /portal. */
export function portalTicketRoutes(dependencies: {
  portalGuards: PortalGuards;
  redis: Redis;
  logger: Logger;
  files: AttachmentService;
  receiveFile: RequestHandler;
}): Router {
  const { redis, logger, files, receiveFile } = dependencies;
  const { inPortal } = dependencies.portalGuards;
  const perCustomer = (name: string, windowMs: number, limit: number) =>
    createRateLimit({
      redis,
      logger,
      name,
      windowMs,
      limit,
      keyBy: (req) => customerOf(req).customerId,
    }) as Handler;

  const upload: Handler = async (req, res) => {
    const attachment = await files.upload(asCustomer(customerOf(req)), req.file!);
    res.status(201).json({ data: attachment } satisfies ApiSuccess<Attachment>);
  };
  const download: Handler = async (req, res) => {
    const id = pathId(req.params.attachmentId);
    const link = await files.download(asCustomer(customerOf(req)), id);
    res.json({ data: link } satisfies ApiSuccess<DownloadLink>);
  };
  const discard: Handler = async (req, res) => {
    await files.discard(asCustomer(customerOf(req)), pathId(req.params.attachmentId));
    res.status(204).end();
  };

  const router = Router();
  router.get('/:orgSlug/categories', inPortal, listCategories);
  router.get('/:orgSlug/tickets', inPortal, list);
  router.post(
    '/:orgSlug/tickets',
    inPortal,
    validateBody(createPortalTicketSchema),
    perCustomer('portal-create-ticket', 60 * 60_000, 20),
    create,
  );
  router.get('/:orgSlug/tickets/:ticketId', inPortal, get);
  router.post('/:orgSlug/tickets/:ticketId/rating', inPortal, validateBody(rateTicketSchema), rate);

  router.post(
    '/:orgSlug/attachments',
    inPortal,
    perCustomer('portal-upload', 10 * 60_000, 20),
    receiveFile as Handler,
    upload,
  );
  router.get('/:orgSlug/attachments/:attachmentId/download', inPortal, download);
  router.delete('/:orgSlug/attachments/:attachmentId', inPortal, discard);

  router.get('/:orgSlug/notifications', inPortal, listNotifications);
  router.get('/:orgSlug/notifications/unread-count', inPortal, countNotifications);
  router.post('/:orgSlug/notifications/read-all', inPortal, readAllNotifications);
  router.patch('/:orgSlug/notifications/:notificationId/read', inPortal, readNotification);
  return router;
}
