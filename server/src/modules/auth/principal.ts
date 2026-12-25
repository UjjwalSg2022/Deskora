/** Who a session or an email link belongs to. A customer exists in one organization only. */
export type Principal = { principalType: 'user'; principalId: string } | CustomerPrincipal;

export interface CustomerPrincipal {
  principalType: 'customer';
  principalId: string;
  organizationId: string;
}

/** Whose sessions and links count at a login. Staff ones never work in a portal, or the reverse. */
export type Audience = { principalType: 'user' } | Omit<CustomerPrincipal, 'principalId'>;

export const STAFF: Audience = { principalType: 'user' };
export const customersOf = (organizationId: string): Audience => ({
  principalType: 'customer',
  organizationId,
});

export const userPrincipal = (userId: string): Principal => ({
  principalType: 'user',
  principalId: userId,
});
export const customerPrincipal = (
  organizationId: string,
  customerId: string,
): CustomerPrincipal => ({ principalType: 'customer', principalId: customerId, organizationId });
