import { act, screen, waitFor } from '@testing-library/react';
import { http } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiServer } from './api-server';
import { socketNow } from './fake-socket';
import {
  ASHA,
  fail,
  idOf,
  me,
  MY_MEMBERSHIP,
  ok,
  openApp,
  page,
  serveTicket,
  signIn,
  ticket,
  tokenFor,
  url,
  workspace,
} from './support';

const LIST = '/app/acme/tickets';
const PATH = '/app/acme/tickets/1001';
const news = { ticketId: ticket().id, number: 1001, version: 2 };

afterEach(() => vi.useRealTimers());

const openList = async () => {
  const app = openApp(LIST);
  await screen.findByRole('heading', { name: 'Tickets' });
  return { ...app, socket: socketNow() };
};

describe('news', () => {
  it('shows a change of someone else without a reload', async () => {
    signIn();
    let current = ticket();
    serveTicket(() => current);
    openApp(PATH);
    await screen.findByRole('heading', { name: /Invoice shows/ });
    socketNow().accept();
    current = ticket({ version: 2, subject: 'A new subject' });
    socketNow().receive('ticket.updated', news);
    expect(await screen.findByRole('heading', { name: /A new subject/ })).toBeVisible();
  });

  it('takes away a ticket that moved to another team', async () => {
    signIn();
    serveTicket(() => ticket());
    openApp(PATH);
    await screen.findByRole('heading', { name: /Invoice shows/ });
    socketNow().accept();
    apiServer.use(http.get(url('/tickets'), () => page([])));
    socketNow().receive('ticket.removed', news);
    expect(await screen.findByText('You cannot see this ticket')).toBeVisible();
  });

  it('loads the lists at most once in two seconds, however much happens', async () => {
    signIn();
    let loads = 0;
    apiServer.use(
      http.get(url('/tickets'), () => {
        loads += 1;
        return page([ticket({ subject: `Load ${loads}` })]);
      }),
    );
    const { socket } = await openList();
    await screen.findByText(/Load 1/);
    for (let count = 0; count < 20; count += 1) socket.receive('ticket.updated', news);
    await screen.findByText(/Load 2/);
    expect(loads).toBe(2);
    // The last news is not forgotten.
    await waitFor(() => expect(loads).toBe(3), { timeout: 3_000 });
  });

  it('shows who is online', async () => {
    signIn();
    const members = [
      {
        id: MY_MEMBERSHIP,
        name: ASHA.name,
        email: ASHA.email,
        role: 'owner',
        status: 'active',
        teams: [],
        presence: 'offline',
      },
    ];
    apiServer.use(
      http.get(url('/workspaces/:id/members'), () => page(members)),
      http.get(url('/workspaces/:id/invitations'), () => ok([])),
    );
    openApp('/app/acme/settings/members');
    expect(await screen.findByText(ASHA.email)).toBeVisible();
    expect(screen.queryByText('Online')).not.toBeInTheDocument();
    const person = { kind: 'staff', id: MY_MEMBERSHIP } as const;
    socketNow().receive('presence.changed', { person, presence: 'online' });
    expect(await screen.findByText('Online')).toBeVisible();
    socketNow().receive('presence.changed', { person, presence: 'offline' });
    await waitFor(() => expect(screen.queryByText('Online')).not.toBeInTheDocument());
  });
});

describe('connection', () => {
  it('says when live updates are paused, and catches up afterwards', async () => {
    signIn();
    let loads = 0;
    apiServer.use(
      http.get(url('/tickets'), () => {
        loads += 1;
        return page([]);
      }),
    );
    const { socket } = await openList();
    socket.accept();
    await waitFor(() => expect(loads).toBe(2));

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    socket.drop('transport close');
    act(() => void vi.advanceTimersByTime(4_000));
    expect(screen.queryByText(/Live updates are paused/)).not.toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(1_500));
    expect(screen.getByText(/Live updates are paused/)).toBeVisible();
    vi.useRealTimers();

    socket.accept();
    expect(screen.queryByText(/Live updates are paused/)).not.toBeInTheDocument();
    await waitFor(() => expect(loads).toBe(3));
  });

  it('gets a new token when the old one is refused, and tries again', async () => {
    signIn();
    const { socket } = await openList();
    const second = tokenFor(ASHA.id, { second: true });
    apiServer.use(
      http.post(url('/auth/refresh'), () =>
        ok({ accessToken: second, activeWorkspaceId: idOf(31) }),
      ),
    );
    expect(socket.token()).not.toBe(second);
    socket.refuse('UNAUTHENTICATED');
    await waitFor(() => expect(socket.attempts).toBe(2));
    expect(socket.token()).toBe(second);
  });

  it('reads the rights again when the server ends it, and comes back', async () => {
    signIn();
    const { socket } = await openList();
    socket.accept();
    expect(screen.getByRole('link', { name: 'Settings' })).toBeVisible();
    apiServer.use(http.get(url('/auth/me'), () => ok(me('agent'))));
    socket.drop('io server disconnect');
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(socket.attempts).toBe(2));
  });

  it('stops when the person was removed from the workspace', async () => {
    signIn();
    const { socket } = await openList();
    apiServer.use(
      http.get(url('/auth/me'), () => ok(me('agent', { workspaces: [], activeWorkspaceId: null }))),
    );
    socket.refuse('WORKSPACE_ACCESS_DENIED');
    expect(await screen.findByText('You cannot open this workspace')).toBeVisible();
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(socket.attempts).toBe(1);
  });

  it('renews the token before it ends, and tells the server', async () => {
    const short = tokenFor(ASHA.id, { iat: 0, exp: 1 });
    const long = tokenFor(ASHA.id, { iat: 0, exp: 900 });
    signIn();
    let refreshes = 0;
    apiServer.use(
      http.post(url('/auth/refresh'), () => {
        refreshes += 1;
        return ok({ accessToken: refreshes === 1 ? short : long, activeWorkspaceId: idOf(31) });
      }),
    );
    const { socket } = await openList();
    socket.accept();
    await waitFor(() => expect(socket.sentOf('auth.refresh')).toEqual([{ token: long }]));
    expect(refreshes).toBe(2);
  });

  it('is a new one in another workspace', async () => {
    const both = [workspace(), workspace({ id: idOf(32), slug: 'beta', name: 'Beta' })];
    let active = idOf(31);
    signIn();
    apiServer.use(
      http.get(url('/auth/me'), () =>
        ok(me('owner', { workspaces: both, activeWorkspaceId: active })),
      ),
      http.post(url('/auth/switch-workspace'), () => {
        active = idOf(32);
        return ok({ accessToken: tokenFor(ASHA.id, { beta: 1 }), activeWorkspaceId: active });
      }),
    );
    const { socket, router } = await openList();
    socket.accept();
    await router.navigate('/app/beta/tickets');
    await waitFor(() => expect(socketNow()).not.toBe(socket));
    expect(socket.connected).toBe(false);
    // The old connection must never see the token of the other workspace.
    expect(socket.sentOf('auth.refresh')).toEqual([]);
  });

  it('gives up quietly when the session is over', async () => {
    signIn();
    const { socket } = await openList();
    apiServer.use(http.post(url('/auth/refresh'), () => fail(401, 'REFRESH_INVALID')));
    socket.refuse('UNAUTHENTICATED');
    expect(await screen.findByRole('button', { name: 'Log in' })).toBeVisible();
  });
});
