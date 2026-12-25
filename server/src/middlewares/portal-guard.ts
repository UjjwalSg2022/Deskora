import type { RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { PortalTokens } from '../modules/auth/access-token';
import * as sessions from '../modules/auth/session.service';
import * as portal from '../modules/portal/portal-access.service';
import { customerOf } from '../tenancy/customer-context';
import { AppError } from '../utils/app-error';
import { bearerToken } from './authenticate';
import { createRateLimit } from './rate-limit';

export type PortalGuard = RequestHandler<Record<string, string>>[];

/** An active customer of the organization in the path. A staff token never passes. */
export function createPortalGuard(dependencies: {
  portalTokens: PortalTokens;
  redis: Redis;
  logger: Logger;
}): PortalGuard {
  const { portalTokens, redis, logger } = dependencies;

  const openPortal: RequestHandler<Record<string, string>> = async (req, _res, next) => {
    const token = bearerToken(req);
    const claims = token && (await portalTokens.verify(token));
    if (!claims || !(await sessions.isActiveForCustomer(claims.sessionId, claims))) {
      throw new AppError('UNAUTHENTICATED', 'Please log in to continue.');
    }
    // The same answer for a closed portal, another organization and a blocked customer.
    const customer = await portal.open(claims, req.params.orgSlug);
    if (!customer) throw new AppError('NOT_FOUND', 'This page does not exist.');
    req.customer = customer;
    next();
  };
  const perPerson = createRateLimit({
    redis,
    logger,
    name: 'customer',
    windowMs: 60_000,
    limit: 300,
    keyBy: (req) => customerOf(req).customerId,
  }) as RequestHandler<Record<string, string>>;

  return [openPortal, perPerson];
}
