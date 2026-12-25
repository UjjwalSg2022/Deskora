import {
  ROLE_PERMISSIONS,
  type ApiPage,
  type BlockCustomerInput,
  type CreateCustomerInput,
  type Customer,
  type CustomerDetail,
  type ListCustomersQuery,
  type UpdateCustomerInput,
} from '@deskora/shared';
import { runInTransaction } from '../../config/database';
import { publish } from '../../events/domain-events';
import type { TenantContext } from '../../tenancy/tenant-context';
import { AppError } from '../../utils/app-error';
import { isDuplicateKey } from '../../utils/mongo-errors';
import * as audit from '../audit-logs/audit-log.service';
import * as authTokens from '../auth/auth-token.service';
import { customerPrincipal } from '../auth/principal';
import * as sessions from '../auth/session.service';
import * as tickets from '../tickets/ticket-records.service';
import type { CustomerDocument } from './customer.model';
import * as repository from './customer.repository';

const notFound = () => new AppError('NOT_FOUND', 'This customer does not exist.');

const toCustomer = (customer: CustomerDocument): Customer => ({
  id: customer.id,
  name: customer.name,
  email: customer.email,
  phone: customer.phone ?? null,
  company: customer.company ?? null,
  status: customer.status,
  createdAt: customer.createdAt.toISOString(),
});

/** Agents see a customer only through a ticket that they may see. */
const seesEveryone = ({ role }: TenantContext) =>
  ROLE_PERMISSIONS['customers.read'][role] === 'full';

async function requireVisible(tenant: TenantContext, id: string): Promise<CustomerDocument> {
  const customer = await repository.findPresent(tenant, id);
  const visible = seesEveryone(tenant) || (await tickets.hasVisibleTicket(tenant, id));
  if (!customer || !visible) throw notFound();
  return customer;
}

export async function list(
  tenant: TenantContext,
  query: ListCustomersQuery,
): Promise<ApiPage<Customer>> {
  const onlyIds = seesEveryone(tenant) ? undefined : await tickets.visibleCustomerIds(tenant);
  const { customers, total } = await repository.searchPage(tenant, query, onlyIds);
  const { page, limit } = query;
  return {
    data: customers.map(toCustomer),
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function get(tenant: TenantContext, id: string): Promise<CustomerDetail> {
  const customer = await requireVisible(tenant, id);
  return {
    ...toCustomer(customer),
    ticketCounts: await tickets.countByStatus(tenant, { customerId: id }),
  };
}

export async function create(tenant: TenantContext, input: CreateCustomerInput): Promise<Customer> {
  try {
    return toCustomer(await repository.create(tenant, input));
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    throw new AppError('EMAIL_TAKEN', 'A customer with this email already exists.');
  }
}

export async function update(
  tenant: TenantContext,
  id: string,
  changes: UpdateCustomerInput,
): Promise<Customer> {
  await requireVisible(tenant, id);
  const updated = await repository.update(tenant, id, changes);
  if (!updated) throw notFound();
  return toCustomer(updated);
}

// The label holds no name or email. Otherwise erasing a customer would leave them in the log.
const targetOf = (id: string) => ({ type: 'customer' as const, id, label: `Customer ${id}` });

/** Ends the sessions, the live connections, and the links that would open a new session. */
async function endAccess({ organizationId }: TenantContext, customerId: string): Promise<void> {
  const customer = customerPrincipal(organizationId, customerId);
  await sessions.endAll(customer, 'access_ended');
  await authTokens.cancelAll(customer);
  publish('customer.access_ended', { organizationId, customerId });
}

export const block = (
  tenant: TenantContext,
  id: string,
  { reason }: BlockCustomerInput,
): Promise<Customer> =>
  runInTransaction(async () => {
    // Blocking twice is not an error, and does not add a second audit entry.
    if (await repository.changeStatus(tenant, id, 'active', 'blocked')) {
      const changes = reason ? [{ field: 'reason', to: reason }] : [];
      await audit.record(tenant, { action: 'customer.blocked', target: targetOf(id), changes });
      await endAccess(tenant, id);
    }
    return toCustomer(await requireVisible(tenant, id));
  });

export const unblock = (tenant: TenantContext, id: string): Promise<Customer> =>
  runInTransaction(async () => {
    if (await repository.changeStatus(tenant, id, 'blocked', 'active')) {
      await audit.record(tenant, { action: 'customer.unblocked', target: targetOf(id) });
    }
    return toCustomer(await requireVisible(tenant, id));
  });

export const anonymise = (tenant: TenantContext, id: string): Promise<void> =>
  runInTransaction(async () => {
    if (!(await repository.anonymise(tenant, id))) throw notFound();
    await endAccess(tenant, id);
    await audit.record(tenant, { action: 'customer.anonymised', target: targetOf(id) });
  });
