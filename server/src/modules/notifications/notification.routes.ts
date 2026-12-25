import {
  listNotificationsSchema,
  notificationPreferencesSchema,
  type ApiSuccess,
  type Notification,
  type NotificationPreferences,
} from '@deskora/shared';
import { Router, type RequestHandler } from 'express';
import type { Guards } from '../../middlewares/guards';
import { parseInput, validateBody } from '../../middlewares/validate';
import { tenantOf } from '../../tenancy/tenant-context';
import { pathId } from '../../utils/object-id';
import * as notifications from './notification.service';

type Params = Record<string, string>;

const list: RequestHandler = async (req, res) => {
  const query = parseInput(listNotificationsSchema, req.query);
  res.json(await notifications.list(tenantOf(req), query));
};
const count: RequestHandler = async (req, res) => {
  const unread = await notifications.countUnread(tenantOf(req));
  res.json({ data: { count: unread } } satisfies ApiSuccess<{ count: number }>);
};
const markRead: RequestHandler<Params> = async (req, res) => {
  const id = pathId(req.params.notificationId);
  const notification = await notifications.markRead(tenantOf(req), id);
  res.json({ data: notification } satisfies ApiSuccess<Notification>);
};
const markAllRead: RequestHandler = async (req, res) => {
  await notifications.markAllRead(tenantOf(req));
  res.status(204).end();
};
const getPreferences: RequestHandler = async (req, res) => {
  const preferences = await notifications.getPreferences(tenantOf(req));
  res.json({ data: preferences } satisfies ApiSuccess<NotificationPreferences>);
};
const setPreferences: RequestHandler<Params, unknown, NotificationPreferences> = async (
  req,
  res,
) => {
  const preferences = await notifications.setPreferences(tenantOf(req), req.body);
  res.json({ data: preferences } satisfies ApiSuccess<NotificationPreferences>);
};

/** Mounted at /notifications. Everyone reaches only their own. */
export function notificationRoutes({ guards: { inWorkspace } }: { guards: Guards }): Router {
  const router = Router();
  const self = inWorkspace('notifications.self');
  router.get('/', self, list);
  router.get('/unread-count', self, count);
  router.post('/read-all', self, markAllRead);
  router.patch('/:notificationId/read', self, markRead);
  return router;
}

/** Mounted at /notification-preferences. */
export function notificationPreferenceRoutes({
  guards: { inWorkspace },
}: {
  guards: Guards;
}): Router {
  const router = Router();
  const self = inWorkspace('notifications.self');
  router.get('/', self, getPreferences);
  router.put('/', self, validateBody(notificationPreferencesSchema), setPreferences);
  return router;
}
