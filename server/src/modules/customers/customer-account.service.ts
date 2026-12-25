/** The portal account of a customer: their password, their profile and what they chose. */
import type { PortalProfile, UpdatePortalProfileInput } from '@deskora/shared';
import type { TenantScope } from '../../tenancy/tenant-context';
import { AppError } from '../../utils/app-error';
import { isDuplicateKey } from '../../utils/mongo-errors';
import { verifyPassword } from '../../utils/password';
import type { CustomerDocument } from './customer.model';
import * as repository from './customer.repository';

export { noteVisit, setPassword } from './customer.repository';

export const toProfile = (customer: CustomerDocument): PortalProfile => ({
  id: customer.id,
  name: customer.name,
  email: customer.email,
  phone: customer.phone ?? null,
  company: customer.company ?? null,
  emailNotifications: customer.emailNotifications,
});

export interface Account {
  customer: CustomerDocument;
  /** False for someone whom only staff have recorded, or who never opened their link. */
  hasPassword: boolean;
}

/** Null when nobody may sign in with this email. */
export async function findAccount(tenant: TenantScope, email: string): Promise<Account | null> {
  const customer = await repository.findWithPassword(tenant, { email });
  if (customer?.status !== 'active') return null;
  return { customer, hasPassword: Boolean(customer.passwordHash) };
}

/**
 * For the sign-up form. Someone whom staff already know keeps their record, so they will see
 * their earlier tickets. The name in the form changes nothing about them.
 */
export async function findOrRegister(
  tenant: TenantScope,
  { name, email }: { name: string; email: string },
): Promise<Account | null> {
  if (!(await repository.findByEmail(tenant, email))) {
    try {
      const customer = await repository.create(tenant, { name, email }, 'portal');
      return { customer, hasPassword: false };
    } catch (error) {
      // The same form was sent twice at once.
      if (!isDuplicateKey(error)) throw error;
    }
  }
  const account = await findAccount(tenant, email);
  if (account) await repository.renameUnconfirmed(tenant, account.customer.id, name);
  return account;
}

/** Null for a wrong password. An unknown email takes as long as a known one. */
export async function checkPassword(
  tenant: TenantScope,
  by: { email: string } | { id: string },
  password: string,
): Promise<CustomerDocument | null> {
  const customer = await repository.findWithPassword(tenant, by);
  const matches = await verifyPassword(customer?.passwordHash ?? undefined, password);
  return matches ? customer : null;
}

const notFound = () => new AppError('UNAUTHENTICATED', 'Please log in to continue.');

export async function getProfile(tenant: TenantScope, id: string): Promise<PortalProfile> {
  const customer = await repository.findPresent(tenant, id);
  if (!customer) throw notFound();
  return toProfile(customer);
}

export async function updateProfile(
  tenant: TenantScope,
  id: string,
  changes: UpdatePortalProfileInput,
): Promise<PortalProfile> {
  const customer = await repository.update(tenant, id, changes);
  if (!customer) throw notFound();
  return toProfile(customer);
}
