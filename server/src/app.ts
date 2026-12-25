import { API_PREFIX } from '@deskora/shared';
import express, { Router, type Express } from 'express';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { Env } from './config/env';
import type { Mailer } from './config/mailer';
import { errorHandler, notFoundHandler } from './middlewares/errors';
import { createGuards } from './middlewares/guards';
import { createPortalGuard } from './middlewares/portal-guard';
import { createRateLimit } from './middlewares/rate-limit';
import { requestLogger } from './middlewares/request-logger';
import { securityMiddleware } from './middlewares/security';
import { createAccessTokens, createPortalTokens } from './modules/auth/access-token';
import { authRoutes } from './modules/auth/auth.routes';
import { createAuthService } from './modules/auth/auth.service';
import { createRefreshCookie } from './modules/auth/refresh-cookie';
import { conversationRoutes } from './modules/conversations/conversation.routes';
import { customerRoutes } from './modules/customers/customer.routes';
import { healthRoutes, type ReadinessChecks } from './modules/health/health.routes';
import {
  publicInvitationRoutes,
  workspaceInvitationRoutes,
} from './modules/invitations/invitation.routes';
import { createInvitationService } from './modules/invitations/invitation.service';
import { memberRoutes } from './modules/memberships/member.routes';
import {
  notificationPreferenceRoutes,
  notificationRoutes,
} from './modules/notifications/notification.routes';
import { workspaceRoutes } from './modules/organizations/workspace.routes';
import { portalConversationRoutes } from './modules/portal/portal-conversation.routes';
import { slaPolicyRoutes } from './modules/sla/sla-policy.routes';
import { categoryRoutes, tagRoutes } from './modules/taxonomy/taxonomy.routes';
import { teamRoutes } from './modules/teams/team.routes';
import { ticketRoutes } from './modules/tickets/ticket.routes';
import { createPresenceStore } from './sockets/presence';
import type { Background } from './utils/background';

export interface AppDependencies {
  env: Pick<
    Env,
    'NODE_ENV' | 'ALLOWED_ORIGINS' | 'APP_URL' | 'JWT_STAFF_SECRET' | 'JWT_PORTAL_SECRET'
  >;
  logger: Logger;
  redis: Redis;
  mailer: Mailer;
  background: Background;
  readinessChecks: ReadinessChecks;
}

/**
 * Every feature with the path it is mounted at. The isolation tests read this list, and
 * fail if it holds a route they do not know.
 */
export function featureRoutes(dependencies: AppDependencies): [path: string, router: Router][] {
  const { env, logger, redis, mailer, background } = dependencies;
  const accessTokens = createAccessTokens(env.JWT_STAFF_SECRET);
  const cookie = createRefreshCookie({ secure: env.NODE_ENV === 'production' });
  const sending = { mailer, background, appUrl: env.APP_URL };
  const auth = createAuthService({ accessTokens, ...sending });
  const shared = { guards: createGuards({ accessTokens, redis, logger }), redis, logger };
  const portalTokens = createPortalTokens(env.JWT_PORTAL_SECRET);
  const inPortal = createPortalGuard({ portalTokens, redis, logger });
  const invitations = { ...shared, service: createInvitationService(sending) };

  return [
    [
      '/auth',
      authRoutes({ ...shared, allowedOrigins: env.ALLOWED_ORIGINS, service: auth, cookie }),
    ],
    ['/workspaces', workspaceRoutes(shared)],
    ['/workspaces', memberRoutes({ ...shared, presence: createPresenceStore({ redis, logger }) })],
    ['/workspaces', workspaceInvitationRoutes(invitations)],
    ['/invitations', publicInvitationRoutes({ ...invitations, accessTokens, auth, cookie })],
    ['/teams', teamRoutes(shared)],
    ['/customers', customerRoutes(shared)],
    ['/categories', categoryRoutes(shared)],
    ['/tags', tagRoutes({ ...shared, background })],
    ['/sla-policies', slaPolicyRoutes(shared)],
    ['/tickets', ticketRoutes(shared)],
    ['/tickets', conversationRoutes(shared)],
    ['/notifications', notificationRoutes(shared)],
    ['/notification-preferences', notificationPreferenceRoutes(shared)],
    ['/portal', portalConversationRoutes({ inPortal, redis, logger })],
  ];
}

/**
 * Builds the Express app without opening a port, so tests can use it directly.
 * The order of middleware matters: see docs/architecture.md.
 */
export function createApp(dependencies: AppDependencies): Express {
  const { env, logger, redis, readinessChecks } = dependencies;
  const app = express();
  app.disable('x-powered-by');

  app.use(requestLogger(logger));
  app.use(securityMiddleware(env.ALLOWED_ORIGINS));

  const api = Router();
  // Health checks come before the rate limit, so monitoring is never blocked.
  api.use('/health', healthRoutes(readinessChecks));
  // A flood guard per IP. It is high because a whole office can share one address.
  // Signed-in people also have their own limit of 300.
  api.use(createRateLimit({ redis, logger, name: 'api', windowMs: 60_000, limit: 1_000 }));
  api.use(express.json({ limit: '100kb' }));
  for (const [path, router] of featureRoutes(dependencies)) api.use(path, router);

  app.use(API_PREFIX, api);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
