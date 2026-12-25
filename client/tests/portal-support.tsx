import type {
  HelpArticle,
  PortalMessage,
  PortalNotification,
  PortalProfile,
  PortalTicket,
} from '@deskora/shared';
import { http } from 'msw';
import { apiServer } from './api-server';
import { fail, idOf, noContent, ok, page, tokenFor, url } from './support';

export const portalUrl = (path = '') => url(`/portal/acme${path}`);

export const MEERA: PortalProfile = {
  id: idOf(51),
  name: 'Meera Shah',
  email: 'meera@example.com',
  phone: null,
  company: null,
  emailNotifications: true,
};

export const request = (changes: Partial<PortalTicket> = {}): PortalTicket => ({
  id: idOf(41),
  number: 1001,
  subject: 'Invoice is wrong',
  description: 'The total does not match.',
  status: 'open',
  category: null,
  unreadCount: 0,
  createdAt: '2026-12-24T08:00:00.000Z',
  lastMessageAt: null,
  agentName: null,
  attachments: [],
  rating: null,
  canReply: true,
  canRate: false,
  ...changes,
});

let counter = 0;
export const portalMessage = (changes: Partial<PortalMessage> = {}): PortalMessage => {
  counter += 1;
  return {
    id: idOf(20_000 + counter),
    ticketId: idOf(41),
    author: { kind: 'staff', name: 'Ravi Kumar' },
    body: `Message ${counter}`,
    attachments: [],
    clientMessageId: `client-${counter}`,
    createdAt: new Date(Date.UTC(2026, 11, 24, 9, counter)).toISOString(),
    ...changes,
  };
};

export const portalNotification = (
  changes: Partial<PortalNotification> = {},
): PortalNotification => ({
  id: idOf(71),
  type: 'agent_replied',
  ticket: { id: idOf(41), number: 1001, subject: 'Invoice is wrong' },
  status: null,
  readAt: null,
  createdAt: '2026-12-24T09:00:00.000Z',
  ...changes,
});

export const helpArticle = (changes: Partial<HelpArticle> = {}): HelpArticle => ({
  title: 'Change your invoice address',
  slug: 'change-your-invoice-address',
  excerpt: 'Where to find the setting.',
  category: { name: 'Billing', slug: 'billing' },
  updatedAt: '2026-12-24T08:00:00.000Z',
  body: '# Steps\n\nOpen the settings.',
  ...changes,
});

/** An open portal, and a visitor who has no account. */
export function visitPortal(): void {
  apiServer.use(
    http.get(portalUrl(), () => ok({ name: 'Acme', slug: 'acme' })),
    http.post(portalUrl('/auth/refresh'), () => fail(401, 'REFRESH_INVALID')),
    http.get(portalUrl('/article-categories'), () => ok([])),
    http.get(portalUrl('/articles'), () => page([])),
  );
}

const nothing = () => ok([], { nextCursor: null, hasMore: false });

/** A browser in which Meera is logged in to the portal of Acme. */
export function signInCustomer(current: () => PortalTicket = () => request()): void {
  visitPortal();
  apiServer.use(
    http.post(portalUrl('/auth/refresh'), () => ok({ accessToken: tokenFor(MEERA.id) })),
    http.get(portalUrl('/me'), () => ok(MEERA)),
    http.get(portalUrl('/categories'), () => ok([])),
    http.get(portalUrl('/tickets'), () => page([current()])),
    http.get(portalUrl('/tickets/:id'), () => ok(current())),
    http.get(portalUrl('/tickets/:id/messages'), nothing),
    http.post(portalUrl('/tickets/:id/read'), noContent),
    http.get(portalUrl('/notifications'), nothing),
    http.get(portalUrl('/notifications/unread-count'), () => ok({ count: 0 })),
  );
}
