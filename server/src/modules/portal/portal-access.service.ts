import type { CustomerContext } from '../../tenancy/customer-context';
import type { PortalContext } from '../../tenancy/portal-context';
import * as customers from '../customers/customer-records.service';
import * as organizations from '../organizations/organization.service';

/** Null if there is no such workspace, or its portal is closed. */
function toPortal(organization: organizations.OrganizationDocument | null): PortalContext | null {
  if (organization?.status !== 'active' || !organization.settings?.portalEnabled) return null;
  const { id, name, slug, defaultTeamId } = organization;
  return { organizationId: id, name, slug, defaultTeamId: defaultTeamId.toString() };
}

/** For visitors. The address is all that is known about them. */
export const findPortal = async (orgSlug: string): Promise<PortalContext | null> =>
  toPortal(await organizations.findBySlug(orgSlug));

export const findPortalOf = async (organizationId: string): Promise<PortalContext | null> =>
  toPortal(await organizations.findById(organizationId));

/**
 * Checks the customer and the portal in the database. Returns null if the portal is closed
 * or the customer may not use it. The caller has already checked the token and its session.
 */
export async function open(
  { customerId, organizationId }: { customerId: string; organizationId: string },
  orgSlug?: string,
): Promise<CustomerContext | null> {
  const [portal, customer] = await Promise.all([
    findPortalOf(organizationId),
    customers.findPresent({ organizationId }, customerId),
  ]);
  if (!portal || (orgSlug !== undefined && portal.slug !== orgSlug)) return null;
  if (customer?.status !== 'active') return null;
  return {
    organizationId,
    customerId,
    name: customer.name,
    defaultTeamId: portal.defaultTeamId,
  };
}
