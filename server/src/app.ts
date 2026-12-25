import { API_PREFIX } from '@deskora/shared';
import express, { Router, type Express } from 'express';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { Env } from './config/env';
import type { Mailer } from './config/mailer';
import { errorHandler, notFoundHandler } from './middlewares/errors';
import { createGuards } from './middlewares/guards';
import { createPortalGuards } from './middlewares/portal-guard';
import { createRateLimit } from './middlewares/rate-limit';
import { requestLogger } from './middlewares/request-logger';
import { securityMiddleware } from './middlewares/security';
import { receiveFile } from './middlewares/upload';
import { analyticsRoutes } from './modules/analytics/analytics.routes';
import { createAnalyticsService } from './modules/analytics/analytics.service';
import { createReportCache } from './modules/analytics/report-cache';
import { articleCategoryRoutes, articleRoutes } from './modules/articles/article.routes';
import { attachmentRoutes } from './modules/attachments/attachment.routes';
import { createAttachmentService } from './modules/attachments/attachment.service';
import { auditLogRoutes } from './modules/audit-logs/audit-log.routes';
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
import { helpCenterRoutes } from './modules/portal/help-center.routes';
import { portalAuthRoutes } from './modules/portal/portal-auth.routes';
import { createPortalAuthService } from './modules/portal/portal-auth.service';
import { portalConversationRoutes } from './modules/portal/portal-conversation.routes';
import { portalTicketRoutes } from './modules/portal/portal-ticket.routes';
import { slaPolicyRoutes } from './modules/sla/sla-policy.routes';
import { categoryRoutes, tagRoutes } from './modules/taxonomy/taxonomy.routes';
import { teamRoutes } from './modules/teams/team.routes';
import { ticketRoutes } from './modules/tickets/ticket.routes';
import { createPresenceStore } from './sockets/presence';
import type { AppStorage } from './storage/file-storage';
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
  storage: AppStorage;
  readinessChecks: ReadinessChecks;
}

/**
 * Every feature with the path it is mounted at. The isolation tests read this list, and
 * fail if it holds a route they do not know.
 */
export function featureRoutes(dependencies: AppDependencies): [path: string, router: Router][] {
  const { env, logger, redis, mailer, background, storage } = dependencies;
  const secure = env.NODE_ENV === 'production';
  const accessTokens = createAccessTokens(env.JWT_STAFF_SECRET);
  const cookie = createRefreshCookie({ secure });
  const sending = { mailer, background, appUrl: env.APP_URL };
  const auth = createAuthService({ accessTokens, ...sending });
  const shared = { guards: createGuards({ accessTokens, redis, logger }), redis, logger };
  const portalTokens = createPortalTokens(env.JWT_PORTAL_SECRET);
  const inPortal = {
    portalGuards: createPortalGuards({ portalTokens, redis, logger }),
    redis,
    logger,
  };
  const portalAuth = createPortalAuthService({ portalTokens, ...sending });
  const attachments = {
    files: createAttachmentService({ storage, environment: env.NODE_ENV }),
    // One for all, because it also counts how many files are in memory.
    receiveFile: receiveFile(),
  };
  const analytics = createAnalyticsService({ cached: createReportCache({ redis, logger }) });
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
    ['/attachments', attachmentRoutes({ ...shared, ...attachments })],
    ['/articles', articleRoutes(shared)],
    ['/article-categories', articleCategoryRoutes(shared)],
    ['/analytics', analyticsRoutes({ ...shared, service: analytics })],
    ['/audit-logs', auditLogRoutes(shared)],
    ['/portal', helpCenterRoutes({ ...inPortal, secure })],
    [
      '/portal',
      portalAuthRoutes({
        ...inPortal,
        allowedOrigins: env.ALLOWED_ORIGINS,
        service: portalAuth,
        secure,
      }),
    ],
    ['/portal', portalTicketRoutes({ ...inPortal, ...attachments })],
    ['/portal', portalConversationRoutes(inPortal)],
    ...(storage.routes ? [['/files', storage.routes()] as [string, Router]] : []),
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
  // 50,000 characters of Hindi are 150 KB.
  api.use('/articles', express.json({ limit: '300kb' }));
  api.use(express.json({ limit: '100kb' }));
  for (const [path, router] of featureRoutes(dependencies)) api.use(path, router);

  app.use(API_PREFIX, api);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
