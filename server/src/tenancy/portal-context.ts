import type { Request } from 'express';
import type { TenantScope } from './tenant-context';

/** The open portal that the address names. It says nothing about who is asking. */
export interface PortalContext extends TenantScope {
  name: string;
  slug: string;
  defaultTeamId: string;
}

declare global {
  // Express offers no other way to add a typed field to every request.
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      portal?: PortalContext;
    }
  }
}

/** For handlers behind openPortal. */
export function portalOf(req: Pick<Request, 'portal'>): PortalContext {
  if (!req.portal) throw new Error('This route has no portal. Add openPortal to it.');
  return req.portal;
}
