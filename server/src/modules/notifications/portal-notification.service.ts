import type { ApiCursorPage, ListNotificationsQuery, PortalNotification } from '@deskora/shared';
import type { Recipient } from '../../events/domain-events';
import type { CustomerContext } from '../../tenancy/customer-context';
import { toPortalNotification } from './notification.view';
import * as own from './own-notifications.service';

const recipientOf = ({ customerId }: CustomerContext): Recipient => ({
  kind: 'customer',
  id: customerId,
});

export async function list(
  customer: CustomerContext,
  query: ListNotificationsQuery,
): Promise<ApiCursorPage<PortalNotification>> {
  const { items, meta } = await own.list(customer, recipientOf(customer), query);
  return { data: items.map(toPortalNotification), meta };
}

export const countUnread = (customer: CustomerContext) =>
  own.countUnread(customer, recipientOf(customer));

export const markRead = async (
  customer: CustomerContext,
  id: string,
): Promise<PortalNotification> =>
  toPortalNotification(await own.markRead(customer, recipientOf(customer), id));

export const markAllRead = (customer: CustomerContext) =>
  own.markAllRead(customer, recipientOf(customer));
