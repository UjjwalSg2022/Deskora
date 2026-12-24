import { hasPermission, type Permission, type Role } from '@deskora/shared';
import type { Request } from 'express';
import { AppError } from '../utils/app-error';

/** The least that is needed to reach one organization's records. */
export interface TenantScope {
  organizationId: string;
}

/** Where a request came from. Written to the audit log. */
export interface RequestOrigin {
  ip: string | undefined;
  userAgent: string | undefined;
  requestId: string;
}

/**
 * Who is acting, and in which organization. Built from the database on every request,
 * never from what the client sent. Services take it as their first argument.
 */
export interface TenantContext extends TenantScope {
  membershipId: string;
  userId: string;
  role: Role;
  teamIds: string[];
  adminsCanManageSla: boolean;
  defaultTeamId: string;
  origin: RequestOrigin;
}

declare global {
  // Express offers no other way to add a typed field to every request.
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      tenant?: TenantContext;
    }
  }
}

/** For handlers behind inWorkspace(). */
export function tenantOf(req: Pick<Request, 'tenant'>): TenantContext {
  if (!req.tenant) throw new Error('This route has no tenant context. Add inWorkspace() to it.');
  return req.tenant;
}

export const originOf = (req: Pick<Request, 'ip' | 'get' | 'id'>): RequestOrigin => ({
  ip: req.ip,
  userAgent: req.get('User-Agent')?.slice(0, 300),
  // requestLogger always generates a string.
  requestId: req.id as string,
});

export function requirePermission(tenant: TenantContext, permission: Permission): void {
  if (!hasPermission(tenant, permission)) {
    throw new AppError('FORBIDDEN', 'Your role does not allow this.');
  }
}
