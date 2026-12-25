import { DEFAULT_NOTIFICATION_PREFERENCES, type Notification } from '@deskora/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { apiServer } from './api-server';
import { socketNow } from './fake-socket';
import { clock, idOf, ok, openApp, serveTicket, signIn, ticket, url } from './support';

const PATH = '/app/acme/notifications';
const notification = (number: number, changes: Partial<Notification> = {}): Notification => ({
  id: idOf(100 + number),
  type: 'ticket_assigned',
  ticket: { id: idOf(41), number: 1001, subject: 'Invoice shows the old address' },
  target: null,
  readAt: null,
  createdAt: '2026-12-24T09:00:00.000Z',
  ...changes,
});

/** Behaves like the API for one person. */
function serveNotifications(initial: Notification[]) {
  let all = initial;
  const readNow = (id?: string) => {
    all = all.map((item) =>
      !id || item.id === id ? { ...item, readAt: '2026-12-24T10:00:00.000Z' } : item,
    );
    return new HttpResponse(null, { status: 204 });
  };
  const unread = () => all.filter(({ readAt }) => !readAt);
  apiServer.use(
    http.get(url('/notifications'), ({ request }) => {
      const onlyUnread = new URL(request.url).searchParams.get('unread') === 'true';
      return ok(onlyUnread ? unread() : all, { nextCursor: null, hasMore: false });
    }),
    http.get(url('/notifications/unread-count'), () => ok({ count: unread().length })),
    http.patch(url('/notifications/:id/read'), ({ params }) => readNow(params.id as string)),
    http.post(url('/notifications/read-all'), () => readNow()),
    http.get(url('/notification-preferences'), () => ok(DEFAULT_NOTIFICATION_PREFERENCES)),
  );
  return { add: (item: Notification) => (all = [item, ...all]), readNow };
}

const items = async () =>
  within(await screen.findByRole('list', { name: 'Notifications' })).findAllByRole('link');
const navLink = () =>
  within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', {
    name: /^Notifications/,
  });

describe('notifications', () => {
  it('say what happened, and can be read one by one or all at once', async () => {
    signIn();
    serveNotifications([
      notification(1, { type: 'sla_breached', target: 'first_response' }),
      notification(2, { type: 'customer_replied' }),
      notification(3, { readAt: '2026-12-24T09:30:00.000Z' }),
    ]);
    const { user } = openApp(PATH);
    const links = await items();
    expect(links).toHaveLength(3);
    expect(links[0]).toHaveTextContent('First reply is overdue, unread');
    expect(links[1]).toHaveTextContent('The customer replied, unread');
    expect(links[2]).not.toHaveTextContent('unread');
    await waitFor(() => expect(navLink()).toHaveAccessibleName(/^Notifications ?2 ?unread$/));

    await user.click(screen.getByLabelText('Only unread'));
    await waitFor(async () => expect(await items()).toHaveLength(2));
    await user.click(screen.getByRole('button', { name: 'Mark all as read' }));
    expect(await screen.findByText('You have read everything')).toBeVisible();
    await waitFor(() => expect(navLink()).toHaveAccessibleName('Notifications'));
  });

  it('open their ticket and count as read then', async () => {
    signIn();
    serveTicket(() => ticket());
    serveNotifications([notification(1)]);
    const { user, path } = openApp(PATH);
    await user.click((await items())[0]!);
    await waitFor(() => expect(path()).toBe('/app/acme/tickets/1001'));
    await waitFor(() => expect(navLink()).toHaveAccessibleName('Notifications'));
  });

  it('arrive while the page is open, and are read in all tabs', async () => {
    signIn();
    const server = serveNotifications([]);
    openApp('/app/acme/dashboard');
    await screen.findByRole('heading', { name: 'Dashboard' });
    socketNow().accept();
    expect(navLink()).toHaveAccessibleName('Notifications');
    const news = notification(1);
    server.add(news);
    socketNow().receive('notification.created', news);
    await waitFor(() => expect(navLink()).toHaveAccessibleName(/^Notifications ?1 ?unread$/));
    server.readNow();
    socketNow().receive('notifications.read');
    await waitFor(() => expect(navLink()).toHaveAccessibleName('Notifications'));
  });

  it('about a deadline also bring the clock of an open ticket up to date', async () => {
    signIn();
    let current = ticket({
      sla: {
        policyName: 'Standard',
        hoursMode: 'calendar',
        firstResponse: clock(30),
        resolution: clock(400),
      },
    });
    serveTicket(() => current);
    serveNotifications([]);
    openApp('/app/acme/tickets/1001');
    await screen.findByText(/^Due .* in 30 min$/);
    socketNow().accept();
    const sla = { ...current.sla!, firstResponse: clock(-1) };
    current = { ...current, sla };
    socketNow().receive(
      'notification.created',
      notification(1, { type: 'sla_breached', target: 'first_response' }),
    );
    expect(await screen.findByText('Overdue by 1 min')).toBeVisible();
  });

  it('are read with a ticket that has no messages', async () => {
    signIn();
    serveTicket(() => ticket());
    let reads = 0;
    apiServer.use(
      http.post(url('/tickets/:id/read'), () => {
        reads += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    openApp('/app/acme/tickets/1001');
    await waitFor(() => expect(reads).toBe(1));
  });
});

describe('preferences', () => {
  it('are saved for all kinds together', async () => {
    signIn();
    serveNotifications([]);
    const sent: unknown[] = [];
    apiServer.use(
      http.put(url('/notification-preferences'), async ({ request }) => {
        const body = (await request.json()) as object;
        sent.push(body);
        return ok(body);
      }),
    );
    const { user } = openApp(PATH);
    const box = await screen.findByLabelText('Your team gets a new ticket: Email');
    expect(box).not.toBeChecked();
    await user.click(box);
    await user.click(screen.getByLabelText('A deadline is missed: Here'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Your choice is saved.')).toBeVisible();
    expect(sent).toEqual([
      {
        ...DEFAULT_NOTIFICATION_PREFERENCES,
        ticket_created: { inApp: true, email: true },
        sla_breached: { inApp: false, email: true },
      },
    ]);
  });
});
