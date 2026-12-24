import {
  acceptInvitationSchema,
  createInvitationSchema,
  listInvitationsSchema,
  previewInvitationSchema,
  type AcceptInvitationInput,
  type ApiSuccess,
  type CreateInvitationInput,
  type Invitation,
  type InvitationPreview,
  type PreviewInvitationInput,
  type SignInResult,
} from '@deskora/shared';
import { Router, type RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { authenticateIfPresent } from '../../middlewares/authenticate';
import type { Guards } from '../../middlewares/guards';
import { createRateLimit } from '../../middlewares/rate-limit';
import { parseInput, validateBody } from '../../middlewares/validate';
import { originOf, tenantOf } from '../../tenancy/tenant-context';
import { pathId } from '../../utils/object-id';
import { sha256 } from '../../utils/secrets';
import type { AccessTokens } from '../auth/access-token';
import { clientOf } from '../auth/auth.controller';
import type { AuthService } from '../auth/auth.service';
import type { RefreshCookie } from '../auth/refresh-cookie';
import type { InvitationService } from './invitation.service';

type Params = Record<string, string>;
type Body<T> = RequestHandler<Params, unknown, T>;

const DAY_MS = 24 * 60 * 60_000;

export interface InvitationRoutesDependencies {
  guards: Guards;
  redis: Redis;
  logger: Logger;
  service: InvitationService;
}

/** Managing invitations. Mounted at /workspaces. */
export function workspaceInvitationRoutes(dependencies: InvitationRoutesDependencies): Router {
  const { guards, redis, logger, service } = dependencies;

  // Invitations go to strangers, so a workspace cannot be used to send email in bulk.
  const perWorkspace = createRateLimit({
    redis,
    logger,
    name: 'invite-workspace',
    windowMs: DAY_MS,
    limit: 50,
    whenRedisIsDown: 'memory',
    keyBy: (req) => tenantOf(req).organizationId,
  });
  // Counted inside one workspace. A shared count would reveal invitations by others.
  const perPerson = createRateLimit({
    redis,
    logger,
    name: 'invite-person',
    windowMs: DAY_MS,
    limit: 5,
    whenRedisIsDown: 'memory',
    keyBy: (req) => {
      const { email } = (req.body ?? {}) as { email?: string };
      const person = email ? sha256(email) : String(req.params.invitationId);
      return `${tenantOf(req).organizationId}:${person}`;
    },
  });

  const list: RequestHandler = async (req, res) => {
    const { status } = parseInput(listInvitationsSchema, req.query);
    const found = await service.list(tenantOf(req), status);
    res.json({ data: found } satisfies ApiSuccess<Invitation[]>);
  };
  const create: Body<CreateInvitationInput> = async (req, res) => {
    const created = await service.create(tenantOf(req), req.body);
    res.status(201).json({ data: created } satisfies ApiSuccess<Invitation>);
  };
  const resend: RequestHandler<Params> = async (req, res) => {
    const sent = await service.resend(tenantOf(req), pathId(req.params.invitationId));
    res.json({ data: sent } satisfies ApiSuccess<Invitation>);
  };
  const revoke: RequestHandler<Params> = async (req, res) => {
    await service.revoke(tenantOf(req), pathId(req.params.invitationId));
    res.status(204).end();
  };

  const router = Router();
  const mayInvite = guards.inWorkspace('members.invite');
  const path = '/:workspaceId/invitations';
  router.get(path, mayInvite, list);
  router.post(
    path,
    mayInvite,
    validateBody(createInvitationSchema),
    perPerson,
    perWorkspace,
    create,
  );
  router.post(`${path}/:invitationId/resend`, mayInvite, perPerson, perWorkspace, resend);
  router.delete(`${path}/:invitationId`, mayInvite, revoke);
  return router;
}

/** For the person who got the email. Mounted at /invitations. */
export function publicInvitationRoutes(
  dependencies: InvitationRoutesDependencies & {
    accessTokens: AccessTokens;
    auth: AuthService;
    cookie: RefreshCookie;
  },
): Router {
  const { redis, logger, service, accessTokens, auth, cookie } = dependencies;
  const failuresPerIp = createRateLimit({
    redis,
    logger,
    name: 'invitation-ip',
    windowMs: 15 * 60_000,
    limit: 20,
    failuresOnly: true,
    whenRedisIsDown: 'memory',
  });

  const preview: Body<PreviewInvitationInput> = async (req, res) => {
    const found = await service.preview(req.body.token);
    res.json({ data: found } satisfies ApiSuccess<InvitationPreview>);
  };
  const accept: Body<AcceptInvitationInput> = async (req, res) => {
    const joined = await service.accept(req.body, req.auth?.userId, originOf(req));
    if (req.auth) {
      const result = await auth.continueIn(req.auth, joined.organizationId);
      res.json({ data: result } satisfies ApiSuccess<SignInResult>);
      return;
    }
    const signedIn = await auth.signIn(joined.user, clientOf(req), joined.organizationId);
    cookie.set(res, signedIn.refreshToken);
    res.json({ data: signedIn.result } satisfies ApiSuccess<SignInResult>);
  };

  const router = Router();
  router.post('/preview', validateBody(previewInvitationSchema), failuresPerIp, preview);
  router.post(
    '/accept',
    authenticateIfPresent(accessTokens),
    validateBody(acceptInvitationSchema),
    failuresPerIp,
    accept,
  );
  return router;
}
