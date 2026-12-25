import type { CustomerContext } from '../../tenancy/customer-context';
import * as customers from '../customers/customer-records.service';
import * as organizations from '../organizations/organization.service';

/**
 * Checks the customer and the portal in the database. Returns null if the portal is closed
 * or the customer may not use it. The caller has already checked the token and its session.
 */
export async function open(
  { customerId, organizationId }: { customerId: string; organizationId: string },
  orgSlug?: string,
): Promise<CustomerContext | null> {
  const [organization, customer] = await Promise.all([
    organizations.findById(organizationId),
    customers.findPresent({ organizationId }, customerId),
  ]);
  const isOpen = organization?.status === 'active' && organization.settings?.portalEnabled;
  if (!isOpen || (orgSlug !== undefined && organization.slug !== orgSlug)) return null;
  if (customer?.status !== 'active') return null;
  return {
    organizationId,
    customerId,
    name: customer.name,
    defaultTeamId: organization.defaultTeamId.toString(),
  };
}
