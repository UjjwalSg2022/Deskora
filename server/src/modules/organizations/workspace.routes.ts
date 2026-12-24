import {
  createWorkspaceSchema,
  deleteWorkspaceSchema,
  setBusinessHoursSchema,
  slugAvailabilitySchema,
  transferOwnershipSchema,
  updateWorkspaceSchema,
  type ApiSuccess,
  type CreateWorkspaceInput,
  type DeleteWorkspaceInput,
  type SetBusinessHoursInput,
  type TransferOwnershipInput,
  type UpdateWorkspaceInput,
  type Workspace,
  type WorkspaceSummary,
} from '@deskora/shared';
import { Router, type RequestHandler, type Response } from 'express';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { authOf } from '../../middlewares/authenticate';
import type { Guards } from '../../middlewares/guards';
import { createRateLimit } from '../../middlewares/rate-limit';
import { parseInput, validateBody } from '../../middlewares/validate';
import { originOf, tenantOf } from '../../tenancy/tenant-context';
import * as access from './workspace-access.service';
import * as workspaces from './workspace.service';

type Body<T> = RequestHandler<Record<string, string>, unknown, T>;

const send = (res: Response, workspace: Workspace, status = 200) =>
  void res.status(status).json({ data: workspace } satisfies ApiSuccess<Workspace>);

const create: Body<CreateWorkspaceInput> = async (req, res) => {
  send(res, await workspaces.create(authOf(req).userId, req.body, originOf(req)), 201);
};

const listOwn: RequestHandler = async (req, res) => {
  const list = await access.listOwn(authOf(req).userId);
  res.json({ data: list } satisfies ApiSuccess<WorkspaceSummary[]>);
};

const checkSlug: RequestHandler = async (req, res) => {
  const { slug } = parseInput(slugAvailabilitySchema, req.query);
  res.json({ data: { available: await workspaces.isSlugAvailable(slug) } });
};

const get: RequestHandler = async (req, res) => {
  send(res, await workspaces.get(tenantOf(req)));
};

const update: Body<UpdateWorkspaceInput> = async (req, res) => {
  send(res, await workspaces.update(tenantOf(req), req.body));
};

const setBusinessHours: Body<SetBusinessHoursInput> = async (req, res) => {
  send(res, await workspaces.setBusinessHours(tenantOf(req), req.body.businessHours));
};

const requestDeletion: Body<DeleteWorkspaceInput> = async (req, res) => {
  res.status(202).json({ data: await workspaces.requestDeletion(tenantOf(req), req.body) });
};

const restore: RequestHandler = async (req, res) => {
  send(res, await workspaces.restore(tenantOf(req)));
};

const transferOwnership: Body<TransferOwnershipInput> = async (req, res) => {
  send(res, await workspaces.transferOwnership(tenantOf(req), req.body));
};

export function workspaceRoutes(dependencies: {
  guards: Guards;
  redis: Redis;
  logger: Logger;
}): Router {
  const { redis, logger } = dependencies;
  const { signedIn, inWorkspace } = dependencies.guards;
  const keyBy = (req: Parameters<typeof authOf>[0]) => authOf(req).userId;
  // The same count as /auth/change-password, so there are only 5 guesses in total.
  const passwordGuesses = createRateLimit({
    redis,
    logger,
    name: 'change-password',
    windowMs: 15 * 60_000,
    limit: 5,
    failuresOnly: true,
    whenRedisIsDown: 'memory',
    keyBy,
  });
  const creations = createRateLimit({
    redis,
    logger,
    name: 'create-workspace',
    windowMs: 24 * 60 * 60_000,
    limit: 10,
    keyBy,
  });

  const router = Router();
  router.post('/', signedIn, validateBody(createWorkspaceSchema), creations, create);
  router.get('/', signedIn, listOwn);
  router.get('/slug-availability', signedIn, checkSlug);
  router.get('/:workspaceId', inWorkspace('org.read'), get);
  router.patch(
    '/:workspaceId',
    inWorkspace('org.update'),
    validateBody(updateWorkspaceSchema),
    update,
  );
  router.put(
    '/:workspaceId/business-hours',
    inWorkspace('sla.manage'),
    validateBody(setBusinessHoursSchema),
    setBusinessHours,
  );
  router.delete(
    '/:workspaceId',
    inWorkspace('org.delete'),
    validateBody(deleteWorkspaceSchema),
    passwordGuesses,
    requestDeletion,
  );
  router.post(
    '/:workspaceId/restore',
    inWorkspace('org.delete', { evenWhenClosed: true }),
    restore,
  );
  router.post(
    '/:workspaceId/transfer-ownership',
    inWorkspace('org.transfer'),
    validateBody(transferOwnershipSchema),
    passwordGuesses,
    transferOwnership,
  );
  return router;
}
