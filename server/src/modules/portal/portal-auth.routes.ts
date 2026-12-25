import {
  changePasswordSchema,
  emailOnlySchema,
  loginSchema,
  portalRegisterSchema,
  resetPasswordSchema,
  updatePortalProfileSchema,
  type ApiSuccess,
  type ChangePasswordInput,
  type EmailOnlyInput,
  type LoginInput,
  type PortalProfile,
  type PortalRefreshResult,
  type PortalRegisterInput,
  type PortalSignInResult,
  type ResetPasswordInput,
  type UpdatePortalProfileInput,
} from '@deskora/shared';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { cookieGuard } from '../../middlewares/cookie-guard';
import type { PortalGuards } from '../../middlewares/portal-guard';
import { clientIp, createRateLimit, type RateLimitOptions } from '../../middlewares/rate-limit';
import { validateBody } from '../../middlewares/validate';
import { customerOf } from '../../tenancy/customer-context';
import { portalOf } from '../../tenancy/portal-context';
import { AppError } from '../../utils/app-error';
import { sha256 } from '../../utils/secrets';
import { clientOf } from '../auth/auth.controller';
import { createPortalCookie } from '../auth/refresh-cookie';
import { sessionIdOf } from '../auth/session.service';
import * as accounts from '../customers/customer-account.service';
import type { PortalAuthService, SignedIn } from './portal-auth.service';

type Params = Record<string, string>;
type Handler = RequestHandler<Params>;
type Body<T> = RequestHandler<Params, unknown, T>;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export interface PortalAuthRoutesDependencies {
  allowedOrigins: string[];
  portalGuards: PortalGuards;
  service: PortalAuthService;
  logger: Logger;
  redis: Redis;
  secure: boolean;
}

/** The account of a customer. Mounted at /portal. The limits are those of auth.routes.ts. */
export function portalAuthRoutes(dependencies: PortalAuthRoutesDependencies): Router {
  const { logger, redis, service, secure } = dependencies;
  const { openPortal, inPortal } = dependencies.portalGuards;
  const cookieOf = (orgSlug: string) => createPortalCookie({ secure, orgSlug });

  const limit = (options: Omit<RateLimitOptions, 'redis' | 'logger' | 'whenRedisIsDown'>) =>
    createRateLimit({ redis, logger, whenRedisIsDown: 'memory', ...options });
  // One address can have an account in many organizations, and each is counted by itself.
  const accountKey = (req: Pick<Request, 'ip' | 'portal'>, email: string) =>
    `${clientIp(req as Request)}:${portalOf(req).organizationId}:${sha256(email)}`;
  const emailOf = (req: Request) => (req.body as { email: string }).email;

  const passwordPerIp = limit({
    name: 'portal-password-ip',
    windowMs: 15 * MINUTE_MS,
    limit: 20,
    failuresOnly: true,
  });
  const loginPerAccount = limit({
    name: 'portal-login-account',
    windowMs: 15 * MINUTE_MS,
    limit: 5,
    failuresOnly: true,
    keyBy: (req) => accountKey(req, emailOf(req)),
  });
  const changePasswordPerCustomer = limit({
    name: 'portal-change-password',
    windowMs: 15 * MINUTE_MS,
    limit: 5,
    failuresOnly: true,
    keyBy: (req) => customerOf(req).customerId,
  });
  const emailRoutePerIp = (name: string) =>
    limit({ name: `portal-${name}-ip`, windowMs: HOUR_MS, limit: 5 });
  // The same count as for staff and over all organizations, so nobody can flood one inbox.
  const perInbox = limit({
    name: 'inbox',
    windowMs: HOUR_MS,
    limit: 3,
    keyBy: (req) => sha256(emailOf(req)),
  });
  const refreshPerSession = limit({
    name: 'portal-refresh',
    windowMs: 15 * MINUTE_MS,
    limit: 30,
    keyBy: (req) => sessionIdOf(cookieOf(portalOf(req).slug).read(req)) ?? clientIp(req),
  });

  function sendSignedIn(
    req: Pick<Request, 'portal'>,
    res: Response,
    { result, refreshToken }: SignedIn,
  ): void {
    cookieOf(portalOf(req).slug).set(res, refreshToken);
    res.json({ data: result } satisfies ApiSuccess<PortalSignInResult>);
  }

  const register: Body<PortalRegisterInput> = (req, res) => {
    service.register(portalOf(req), req.body);
    res.status(202).json({ data: null });
  };
  const forgotPassword: Body<EmailOnlyInput> = (req, res) => {
    service.forgotPassword(portalOf(req), req.body.email);
    res.status(202).json({ data: null });
  };
  const activate: Body<ResetPasswordInput> = async (req, res) => {
    sendSignedIn(req, res, await service.activate(portalOf(req), req.body, clientOf(req)));
  };
  const login: Body<LoginInput> = async (req, res) => {
    sendSignedIn(req, res, await service.login(portalOf(req), req.body, clientOf(req)));
  };
  const resetPassword: Body<ResetPasswordInput> = async (req, res) => {
    const email = await service.resetPassword(portalOf(req), req.body);
    loginPerAccount.resetKey(accountKey(req, email));
    res.status(204).end();
  };
  const refresh: Handler = async (req, res) => {
    const cookie = cookieOf(portalOf(req).slug);
    try {
      const { accessToken, refreshToken } = await service.refresh(portalOf(req), cookie.read(req));
      if (refreshToken) cookie.set(res, refreshToken);
      res.json({ data: { accessToken } } satisfies ApiSuccess<PortalRefreshResult>);
    } catch (error) {
      if (error instanceof AppError) cookie.clear(res);
      throw error;
    }
  };
  const logout: Handler = async (req, res) => {
    const cookie = cookieOf(portalOf(req).slug);
    await service.logout(portalOf(req), cookie.read(req));
    cookie.clear(res);
    res.status(204).end();
  };

  const getProfile: Handler = async (req, res) => {
    const customer = customerOf(req);
    const profile = await accounts.getProfile(customer, customer.customerId);
    res.json({ data: profile } satisfies ApiSuccess<PortalProfile>);
  };
  const updateProfile: Body<UpdatePortalProfileInput> = async (req, res) => {
    const customer = customerOf(req);
    const profile = await accounts.updateProfile(customer, customer.customerId, req.body);
    res.json({ data: profile } satisfies ApiSuccess<PortalProfile>);
  };
  const changePassword: Body<ChangePasswordInput> = async (req, res) => {
    await service.changePassword(customerOf(req), req.body);
    res.status(204).end();
  };

  /** Most visitors have no account. They must not use up the refreshes of their whole office. */
  const withSession: Handler = (req, _res, next) => {
    if (!cookieOf(portalOf(req).slug).read(req)) {
      throw new AppError('REFRESH_INVALID', 'Please log in to continue.');
    }
    next();
  };

  const fromOurApp = cookieGuard(dependencies.allowedOrigins) as Handler;
  const router = Router();
  router.post(
    '/:orgSlug/auth/register',
    openPortal,
    validateBody(portalRegisterSchema),
    emailRoutePerIp('register'),
    perInbox,
    register,
  );
  router.post(
    '/:orgSlug/auth/forgot-password',
    openPortal,
    validateBody(emailOnlySchema),
    emailRoutePerIp('forgot'),
    perInbox,
    forgotPassword,
  );
  router.post(
    '/:orgSlug/auth/activate',
    openPortal,
    validateBody(resetPasswordSchema),
    passwordPerIp,
    activate,
  );
  router.post(
    '/:orgSlug/auth/reset-password',
    openPortal,
    validateBody(resetPasswordSchema),
    passwordPerIp,
    resetPassword,
  );
  router.post(
    '/:orgSlug/auth/login',
    openPortal,
    validateBody(loginSchema),
    passwordPerIp,
    loginPerAccount,
    login,
  );
  router.post(
    '/:orgSlug/auth/refresh',
    fromOurApp,
    openPortal,
    withSession,
    refreshPerSession,
    refresh,
  );
  router.post('/:orgSlug/auth/logout', fromOurApp, openPortal, logout);

  router.get('/:orgSlug/me', inPortal, getProfile);
  router.patch('/:orgSlug/me', inPortal, validateBody(updatePortalProfileSchema), updateProfile);
  router.post(
    '/:orgSlug/me/change-password',
    inPortal,
    validateBody(changePasswordSchema),
    changePasswordPerCustomer,
    changePassword,
  );
  return router;
}
