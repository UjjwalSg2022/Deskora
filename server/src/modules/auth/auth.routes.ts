import {
  changePasswordSchema,
  emailOnlySchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
  switchWorkspaceSchema,
  updateProfileSchema,
  verifyEmailSchema,
} from '@deskora/shared';
import { Router, type Request } from 'express';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { authOf } from '../../middlewares/authenticate';
import { cookieGuard } from '../../middlewares/cookie-guard';
import type { Guards } from '../../middlewares/guards';
import { clientIp, createRateLimit, type RateLimitOptions } from '../../middlewares/rate-limit';
import { validateBody } from '../../middlewares/validate';
import { sha256 } from '../../utils/secrets';
import { createAuthController } from './auth.controller';
import type { AuthService } from './auth.service';
import type { RefreshCookie } from './refresh-cookie';
import { sessionIdOf } from './session.service';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export interface AuthRoutesDependencies {
  allowedOrigins: string[];
  guards: Guards;
  service: AuthService;
  cookie: RefreshCookie;
  logger: Logger;
  redis: Redis;
}

// Emails are hashed, so rate limit keys in Redis hold no personal data.
const emailOf = (req: Request) => sha256((req.body as { email: string }).email);
const accountKey = (req: Request, emailHash: string) => `${clientIp(req)}:${emailHash}`;

export function authRoutes(dependencies: AuthRoutesDependencies): Router {
  const { logger, redis, service, cookie } = dependencies;
  const { signedIn } = dependencies.guards;

  // Limits from docs/blueprint/06-api.md. Those that read the body run after validation.
  const limit = (options: Omit<RateLimitOptions, 'redis' | 'logger' | 'whenRedisIsDown'>) =>
    createRateLimit({ redis, logger, whenRedisIsDown: 'memory', ...options });

  const passwordPerIp = limit({
    name: 'password-ip',
    windowMs: 15 * MINUTE_MS,
    limit: 20,
    failuresOnly: true,
  });
  const loginPerAccount = limit({
    name: 'login-account',
    windowMs: 15 * MINUTE_MS,
    limit: 5,
    failuresOnly: true,
    keyBy: (req) => accountKey(req, emailOf(req)),
  });
  const changePasswordPerUser = limit({
    name: 'change-password',
    windowMs: 15 * MINUTE_MS,
    limit: 5,
    failuresOnly: true,
    keyBy: (req) => authOf(req).userId,
  });
  const emailRoutePerIp = (name: string) =>
    limit({ name: `${name}-ip`, windowMs: HOUR_MS, limit: 5 });
  // Shared by every route that sends an email, so nobody can flood one inbox.
  const perInbox = limit({ name: 'inbox', windowMs: HOUR_MS, limit: 3, keyBy: emailOf });
  const refreshPerSession = limit({
    name: 'refresh',
    windowMs: 15 * MINUTE_MS,
    limit: 30,
    keyBy: (req) => sessionIdOf(cookie.read(req)) ?? clientIp(req),
  });

  const controller = createAuthController({
    service,
    cookie,
    forgetFailedLogins: (req, email) => loginPerAccount.resetKey(accountKey(req, sha256(email))),
  });

  const fromOurApp = cookieGuard(dependencies.allowedOrigins);
  const router = Router();

  router.post(
    '/register',
    validateBody(registerSchema),
    emailRoutePerIp('register'),
    perInbox,
    controller.register,
  );
  router.post(
    '/verify-email',
    validateBody(verifyEmailSchema),
    passwordPerIp,
    controller.verifyEmail,
  );
  router.post(
    '/resend-verification',
    validateBody(emailOnlySchema),
    emailRoutePerIp('resend'),
    perInbox,
    controller.resendVerification,
  );
  router.post(
    '/login',
    validateBody(loginSchema),
    passwordPerIp,
    loginPerAccount,
    controller.login,
  );
  router.post(
    '/refresh',
    fromOurApp,
    validateBody(refreshSchema),
    refreshPerSession,
    controller.refresh,
  );
  router.post('/logout', fromOurApp, controller.logout);
  router.post(
    '/forgot-password',
    validateBody(emailOnlySchema),
    emailRoutePerIp('forgot'),
    perInbox,
    controller.forgotPassword,
  );
  router.post(
    '/reset-password',
    validateBody(resetPasswordSchema),
    passwordPerIp,
    controller.resetPassword,
  );

  router.post(
    '/switch-workspace',
    signedIn,
    validateBody(switchWorkspaceSchema),
    controller.switchWorkspace,
  );
  router.get('/me', signedIn, controller.getCurrentUser);
  router.patch('/me', signedIn, validateBody(updateProfileSchema), controller.updateProfile);
  router.post(
    '/change-password',
    signedIn,
    validateBody(changePasswordSchema),
    changePasswordPerUser,
    controller.changePassword,
  );
  router.get('/sessions', signedIn, controller.listSessions);
  router.delete('/sessions', signedIn, controller.endOtherSessions);
  router.delete('/sessions/:sessionId', signedIn, controller.endSession);

  return router;
}
