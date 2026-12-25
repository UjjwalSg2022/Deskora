import type { Request, RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { PortalClaims, PortalTokens } from '../modules/auth/access-token';
import * as sessions from '../modules/auth/session.service';
import * as portal from '../modules/portal/portal-access.service';
import { customerOf } from '../tenancy/customer-context';
import { AppError } from '../utils/app-error';
import { bearerToken } from './authenticate';
import { createRateLimit } from './rate-limit';

type Handler = RequestHandler<Record<string, string>>;

export interface PortalGuards {
  /** Anybody, on a portal that is open. Sets req.portal. */
  openPortal: Handler;
  /**
   * An active customer of the organization in the path. A staff token never passes. Sets
   * req.customer.
   */
  inPortal: Handler[];
  /** Like openPortal, and also sets req.customer for someone who is signed in there. */
  openPortalAsAnyone: Handler[];
}

const notFound = () => new AppError('NOT_FOUND', 'This page does not exist.');

export function createPortalGuards(dependencies: {
  portalTokens: PortalTokens;
  redis: Redis;
  logger: Logger;
}): PortalGuards {
  const { portalTokens, redis, logger } = dependencies;

  async function claimsOf(req: Pick<Request, 'get'>): Promise<PortalClaims | null> {
    const token = bearerToken(req);
    const claims = token ? await portalTokens.verify(token) : null;
    return claims && (await sessions.isActiveForCustomer(claims.sessionId, claims)) ? claims : null;
  }

  const openPortal: Handler = async (req, _res, next) => {
    const opened = await portal.findPortal(req.params.orgSlug ?? '');
    if (!opened) throw notFound();
    req.portal = opened;
    next();
  };

  const openAsCustomer: Handler = async (req, _res, next) => {
    const claims = await claimsOf(req);
    if (!claims) throw new AppError('UNAUTHENTICATED', 'Please log in to continue.');
    // The same answer for a closed portal, another organization and a blocked customer.
    const customer = await portal.open(claims, req.params.orgSlug);
    if (!customer) throw notFound();
    req.customer = { ...customer, sessionId: claims.sessionId };
    next();
  };

  const recognise: Handler = async (req, _res, next) => {
    const claims = await claimsOf(req);
    const customer = claims && (await portal.open(claims, req.params.orgSlug));
    if (customer) req.customer = { ...customer, sessionId: claims.sessionId };
    next();
  };

  const perPerson = createRateLimit({
    redis,
    logger,
    name: 'customer',
    windowMs: 60_000,
    limit: 300,
    keyBy: (req) => customerOf(req).customerId,
  }) as Handler;

  return {
    openPortal,
    inPortal: [openAsCustomer, perPerson],
    openPortalAsAnyone: [openPortal, recognise],
  };
}
