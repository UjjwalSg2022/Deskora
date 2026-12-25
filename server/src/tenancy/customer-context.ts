import type { Request } from 'express';
import type { TenantScope } from './tenant-context';

/**
 * A customer in the portal of one organization, read from the database on every request.
 * It has no role and no permissions: a customer reaches their own records only.
 */
export interface CustomerContext extends TenantScope {
  customerId: string;
  name: string;
  defaultTeamId: string;
}

export interface SignedInCustomer extends CustomerContext {
  sessionId: string;
}

declare global {
  // Express offers no other way to add a typed field to every request.
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      customer?: SignedInCustomer;
    }
  }
}

/** For handlers behind inPortal. */
export function customerOf(req: Pick<Request, 'customer'>): SignedInCustomer {
  if (!req.customer) throw new Error('This route has no customer. Add inPortal to it.');
  return req.customer;
}
