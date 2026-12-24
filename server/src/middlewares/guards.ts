import type { Permission } from '@deskora/shared';
import type { RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { AccessTokens } from '../modules/auth/access-token';
import * as access from '../modules/organizations/workspace-access.service';
import { originOf, requirePermission, tenantOf } from '../tenancy/tenant-context';
import { AppError } from '../utils/app-error';
import { authenticate, authOf } from './authenticate';
import { createRateLimit } from './rate-limit';

export interface WorkspaceGuardOptions {
  /** Lets the owner restore a workspace that is pending deletion. */
  evenWhenClosed?: boolean;
}

export type Guards = ReturnType<typeof createGuards>;

const isRead = (method: string) => method === 'GET' || method === 'HEAD';

/** Loads the membership and role from the database, so a change counts on the next request. */
function openWorkspace({ evenWhenClosed = false }: WorkspaceGuardOptions): RequestHandler {
  return async (req, _res, next) => {
    const { userId, organizationId } = authOf(req);
    const opened = await access.open(userId, organizationId, originOf(req));
    if (!opened) {
      throw new AppError('WORKSPACE_ACCESS_DENIED', 'You do not have access to this workspace.');
    }
    // An ID in the path is never proof of access. It must be the workspace of the token.
    const named = req.params.workspaceId;
    if (named !== undefined && named !== opened.tenant.organizationId) {
      throw new AppError('NOT_FOUND', 'This workspace does not exist.');
    }
    if (opened.organization.status !== 'active' && !evenWhenClosed && !isRead(req.method)) {
      throw new AppError('WORKSPACE_READ_ONLY', 'This workspace cannot be changed right now.');
    }
    req.tenant = opened.tenant;
    next();
  };
}

const allow =
  (permission: Permission): RequestHandler =>
  (req, _res, next) => {
    requirePermission(tenantOf(req), permission);
    next();
  };

/** The checks that stand in front of every protected route. */
export function createGuards(dependencies: {
  accessTokens: AccessTokens;
  redis: Redis;
  logger: Logger;
}) {
  const { accessTokens, redis, logger } = dependencies;
  const perPerson = createRateLimit({
    redis,
    logger,
    name: 'person',
    windowMs: 60_000,
    limit: 300,
    keyBy: (req) => authOf(req).userId,
  });
  const signedIn = [authenticate(accessTokens), perPerson];

  return {
    /** Any signed-in person, with or without a workspace. */
    signedIn,
    /** A member of the token's workspace whose role has this permission. */
    inWorkspace: (permission: Permission, options: WorkspaceGuardOptions = {}) => [
      ...signedIn,
      openWorkspace(options),
      allow(permission),
    ],
  };
}
