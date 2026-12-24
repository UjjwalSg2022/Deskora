import {
  changePasswordSchema,
  emailOnlySchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  updateProfileSchema,
  verifyEmailSchema,
} from '@deskora/shared';
import { Router, type Request } from 'express';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { Env } from '../../config/env';
import type { Mailer } from '../../config/mailer';
import { authenticate, authOf } from '../../middlewares/authenticate';
import { cookieGuard } from '../../middlewares/cookie-guard';
import { clientIp, createRateLimit, type RateLimitOptions } from '../../middlewares/rate-limit';
import { validateBody } from '../../middlewares/validate';
import type { Background } from '../../utils/background';
import { sha256 } from '../../utils/secrets';
import { createAccessTokens } from './access-token';
import { createAuthController } from './auth.controller';
import { createAuthService } from './auth.service';
import { createRefreshCookie } from './refresh-cookie';
import { sessionIdOf } from './session.service';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export interface AuthRoutesDependencies {
  env: Pick<Env, 'NODE_ENV' | 'ALLOWED_ORIGINS' | 'APP_URL' | 'JWT_STAFF_SECRET'>;
  logger: Logger;
  redis: Redis;
  mailer: Mailer;
  background: Background;
}

// Emails are hashed, so rate limit keys in Redis hold no personal data.
const emailOf = (req: Request) => sha256((req.body as { email: string }).email);
const accountKey = (req: Request, emailHash: string) => `${clientIp(req)}:${emailHash}`;

export function authRoutes(dependencies: AuthRoutesDependencies): Router {
  const { env, logger, redis, mailer, background } = dependencies;
  const accessTokens = createAccessTokens(env.JWT_STAFF_SECRET);
  const cookie = createRefreshCookie({ secure: env.NODE_ENV === 'production' });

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
  const perPerson = createRateLimit({
    redis,
    logger,
    name: 'person',
    windowMs: MINUTE_MS,
    limit: 300,
    keyBy: (req) => authOf(req).userId,
  });

  const controller = createAuthController({
    service: createAuthService({ accessTokens, mailer, background, appUrl: env.APP_URL }),
    cookie,
    forgetFailedLogins: (req, email) => loginPerAccount.resetKey(accountKey(req, sha256(email))),
  });

  const fromOurApp = cookieGuard(env.ALLOWED_ORIGINS);
  const signedIn = [authenticate(accessTokens), perPerson];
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
  router.post('/refresh', fromOurApp, refreshPerSession, controller.refresh);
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

  router.get('/me', signedIn, controller.getProfile);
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
