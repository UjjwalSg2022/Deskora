import { screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { apiServer } from './api-server';
import { noSocket, socketNow } from './fake-socket';
import {
  helpArticle,
  MEERA,
  portalMessage,
  portalNotification,
  portalUrl,
  request,
  signInCustomer,
  visitPortal,
} from './portal-support';
import { fail, idOf, noContent, ok, openApp, page, tokenFor } from './support';

const HOME = '/portal/acme';
const REQUEST = `${HOME}/tickets/${request().id}`;
const FILE = { id: idOf(81), fileName: 'invoice.png', mimeType: 'image/png', sizeBytes: 2048 };

describe('help center', () => {
  it('is open to a visitor, without asking for staff and without a live connection', async () => {
    visitPortal();
    apiServer.use(
      http.get(portalUrl('/article-categories'), () =>
        ok([{ name: 'Billing', slug: 'billing', articleCount: 1 }]),
      ),
      http.get(portalUrl('/articles'), () => page([helpArticle()])),
    );
    openApp(HOME);
    expect(await screen.findByRole('heading', { name: 'How can Acme help?' })).toBeVisible();
    expect(await screen.findByRole('link', { name: /Change your invoice address/ })).toBeVisible();
    expect(await screen.findByRole('link', { name: 'Log in' })).toBeVisible();
    expect(document.title).toBe('Help center · Acme');
    expect(noSocket()).toBe(true);
  });

  it('searches, and says so when nothing is found', async () => {
    visitPortal();
    const asked: (string | null)[] = [];
    apiServer.use(
      http.get(portalUrl('/articles'), ({ request }) => {
        asked.push(new URL(request.url).searchParams.get('q'));
        return page([]);
      }),
    );
    const { user, router } = openApp(HOME);
    await user.type(await screen.findByLabelText('Search the help center'), 'refund{Enter}');
    expect(await screen.findByText('Nothing found')).toBeVisible();
    expect(asked.at(-1)).toBe('refund');
    expect(router.state.location.search).toBe('?q=refund');
  });

  it('shows an article with its headings and pictures, but never raw HTML', async () => {
    visitPortal();
    const body =
      '# Steps\n\n![A screen](https://example.com/a.png)\n\n![Old](http://example.com/b.png)\n\n<img src=x onerror=alert(1)>';
    apiServer.use(http.get(portalUrl('/articles/:slug'), () => ok(helpArticle({ body }))));
    openApp(`${HOME}/articles/change-your-invoice-address`);
    expect(await screen.findByRole('heading', { name: 'Steps', level: 2 })).toBeVisible();
    const pictures = screen.getAllByRole('img');
    expect(pictures).toHaveLength(1);
    expect(pictures[0]).toHaveAttribute('referrerpolicy', 'no-referrer');
  });

  it('asks what was missing after a "No"', async () => {
    visitPortal();
    const sent: unknown[] = [];
    apiServer.use(
      http.get(portalUrl('/articles/:slug'), () => ok(helpArticle())),
      http.post(portalUrl('/articles/:slug/feedback'), async ({ request }) => {
        sent.push(await request.json());
        return noContent();
      }),
    );
    const { user } = openApp(`${HOME}/articles/change-your-invoice-address`);
    await user.click(await screen.findByRole('button', { name: 'No' }));
    await user.type(await screen.findByLabelText('What was missing?'), 'A picture');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/Thank you/)).toBeVisible();
    expect(sent).toEqual([{ helpful: false }, { helpful: false, comment: 'A picture' }]);
  });

  it('says that a closed or unknown portal does not exist', async () => {
    apiServer.use(http.get(portalUrl(), () => fail(404, 'NOT_FOUND')));
    openApp(HOME);
    expect(await screen.findByText('This help center does not exist')).toBeVisible();
  });
});

describe('customer session', () => {
  it('returns to the page that was asked for after login', async () => {
    signInCustomer();
    apiServer.use(
      http.post(portalUrl('/auth/refresh'), () => fail(401, 'REFRESH_INVALID')),
      http.post(portalUrl('/auth/login'), () =>
        ok({ accessToken: tokenFor(MEERA.id), customer: MEERA }),
      ),
    );
    const { user, path } = openApp(REQUEST);
    await user.type(await screen.findByLabelText('Email'), MEERA.email);
    await user.type(screen.getByLabelText('Password'), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('heading', { name: 'Invoice is wrong' })).toBeVisible();
    expect(path()).toBe(REQUEST);
  });

  it('answers a sign-up in the same words for every email', async () => {
    visitPortal();
    apiServer.use(http.post(portalUrl('/auth/register'), () => ok(null)));
    const { user } = openApp(`${HOME}/register`);
    await user.type(await screen.findByLabelText('Your name'), 'Meera');
    await user.type(screen.getByLabelText('Email'), MEERA.email);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeVisible();
  });

  it('starts with the link of the email', async () => {
    signInCustomer();
    let sent: unknown;
    apiServer.use(
      http.post(portalUrl('/auth/refresh'), () => fail(401, 'REFRESH_INVALID')),
      http.post(portalUrl('/auth/activate'), async ({ request }) => {
        sent = await request.json();
        return ok({ accessToken: tokenFor(MEERA.id), customer: MEERA });
      }),
    );
    const { user } = openApp(`${HOME}/activate#token=abc`);
    await user.type(await screen.findByLabelText('New password'), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Save and continue' }));
    expect(await screen.findByRole('heading', { name: 'My requests' })).toBeVisible();
    expect(sent).toEqual({ token: 'abc', password: 'correct horse battery' });
  });

  it('leaves nothing on the screen after logout, and closes the connection', async () => {
    signInCustomer();
    apiServer.use(http.post(portalUrl('/auth/logout'), noContent));
    const { user, path } = openApp(`${HOME}/tickets`);
    expect(await screen.findByText('Invoice is wrong')).toBeVisible();
    socketNow().accept();
    await user.click(screen.getByRole('button', { name: 'Your account' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Log out' }));
    await waitFor(() => expect(path()).toBe(`${HOME}/login`));
    expect(screen.queryByText('Invoice is wrong')).not.toBeInTheDocument();
    expect(socketNow().connected).toBe(false);
  });

  it('is told that it ended, for example because the customer was blocked', async () => {
    signInCustomer();
    openApp(`${HOME}/tickets`);
    expect(await screen.findByText('Invoice is wrong')).toBeVisible();
    apiServer.use(http.post(portalUrl('/auth/refresh'), () => fail(401, 'REFRESH_INVALID')));
    socketNow().refuse('UNAUTHENTICATED');
    expect(await screen.findByText(/Your session ended/)).toBeVisible();
  });
});

describe('requests', () => {
  it('sends a new request with a file, and refuses a wrong kind of file at once', async () => {
    signInCustomer();
    let sent: unknown;
    const uploads = vi.fn(() => ok(FILE));
    apiServer.use(
      http.get(portalUrl('/categories'), () => ok([{ id: idOf(91), name: 'Billing' }])),
      http.post(portalUrl('/attachments'), uploads),
      http.post(portalUrl('/tickets'), async ({ request: received }) => {
        sent = await received.json();
        return ok(request());
      }),
    );
    const { user, path } = openApp(`${HOME}/tickets/new`);
    await user.type(await screen.findByLabelText('What is it about?'), 'Invoice is wrong');
    await user.type(screen.getByLabelText('What happened?'), 'The total does not match.');
    await user.selectOptions(await screen.findByLabelText('Subject area'), 'Billing');
    const files = screen.getByLabelText('Files');
    // The dialog of the browser hides such files, but someone can still choose "all files".
    const anyFile = (await import('@testing-library/user-event')).default.setup({
      applyAccept: false,
    });
    await anyFile.upload(files, new File(['MZ'], 'setup.exe'));
    expect(await screen.findByRole('alert')).toHaveTextContent('setup.exe');
    expect(uploads).not.toHaveBeenCalled();

    await user.upload(files, new File(['png'], 'invoice.png', { type: 'image/png' }));
    expect(await screen.findByRole('button', { name: 'Remove invoice.png' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(path()).toBe(REQUEST));
    expect(sent).toEqual({
      subject: 'Invoice is wrong',
      description: 'The total does not match.',
      categoryId: idOf(91),
      attachmentIds: [FILE.id],
    });
  });

  it('shows an answer as it arrives, and who is typing', async () => {
    signInCustomer();
    openApp(REQUEST);
    await screen.findByRole('heading', { name: 'Invoice is wrong' });
    const socket = socketNow();
    socket.accept();
    expect(socket.sentOf('ticket.open')).toEqual([{ ticketId: request().id }]);
    const typing = { ticketId: request().id, name: 'Ravi Kumar', typing: true };
    socket.receiveInPortal('typing.changed', typing);
    expect(await screen.findByText('Ravi Kumar is typing…')).toBeVisible();

    const message = portalMessage({ body: 'We are looking into it.' });
    socket.receiveInPortal('message.created', message);
    socket.receiveInPortal('message.created', message);
    const log = await screen.findByRole('log', { name: 'Messages' });
    expect(within(log).getAllByText('We are looking into it.')).toHaveLength(1);
    expect(screen.queryByText('Ravi Kumar is typing…')).not.toBeInTheDocument();
  });

  it('counts news about the open request as read', async () => {
    signInCustomer();
    let reads = 0;
    apiServer.use(
      http.post(portalUrl('/tickets/:id/read'), () => {
        reads += 1;
        return noContent();
      }),
    );
    openApp(REQUEST);
    await screen.findByLabelText('Your message');
    await waitFor(() => expect(reads).toBe(1));
    socketNow().accept();
    socketNow().receiveInPortal('notification.created', portalNotification());
    await waitFor(() => expect(reads).toBe(2));
  });

  it('keeps the text when sending fails, and sends it again with the same ID', async () => {
    signInCustomer();
    const sent: { clientMessageId: string }[] = [];
    apiServer.use(
      http.post(portalUrl('/tickets/:id/messages'), async ({ request: received }) => {
        const input = (await received.json()) as { clientMessageId: string; body: string };
        sent.push(input);
        if (sent.length === 1) return fail(503, 'SERVICE_UNAVAILABLE', 'Please try again.');
        return ok(portalMessage({ ...input, author: { kind: 'customer', name: MEERA.name } }));
      }),
    );
    const { user } = openApp(REQUEST);
    const field = await screen.findByLabelText('Your message');
    await user.type(field, 'Any news?');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Please try again.')).toBeVisible();
    expect(field).toHaveValue('Any news?');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(field).toHaveValue(''));
    expect(sent[1]?.clientMessageId).toBe(sent[0]?.clientMessageId);
  });

  it('offers a rating as soon as the ticket is solved', async () => {
    let current = request();
    signInCustomer(() => current);
    const rating = { score: 4 as const, comment: 'Quick', createdAt: '2026-12-25T08:00:00.000Z' };
    let sent: unknown;
    apiServer.use(
      http.post(portalUrl('/tickets/:id/rating'), async ({ request: received }) => {
        sent = await received.json();
        current = { ...current, rating, canRate: false };
        return ok(rating);
      }),
    );
    const { user } = openApp(REQUEST);
    await screen.findByText('The team has your request.');
    expect(screen.queryByText('How did we do?')).not.toBeInTheDocument();
    socketNow().accept();
    current = request({ status: 'resolved', canRate: true });
    socketNow().receiveInPortal('ticket.status_changed', {
      ticketId: current.id,
      status: 'resolved',
    });
    await user.click(await screen.findByRole('button', { name: 'Send rating' }));
    expect(await screen.findByText('Choose from 1 to 5.')).toBeVisible();
    await user.click(screen.getByRole('radio', { name: /Good/ }));
    await user.type(await screen.findByLabelText(/Anything to add/), 'Quick');
    await user.click(screen.getByRole('button', { name: 'Send rating' }));
    expect(await screen.findByText('4 out of 5')).toBeVisible();
    expect(sent).toEqual({ score: 4, comment: 'Quick' });
  });

  it('has no place to write once the ticket is closed', async () => {
    signInCustomer(() => request({ status: 'closed', canReply: false }));
    openApp(REQUEST);
    expect(await screen.findByText(/This request is finished/)).toBeVisible();
    expect(screen.queryByLabelText('Your message')).not.toBeInTheDocument();
  });

  it('does not say more than "not found" about the requests of others', async () => {
    signInCustomer();
    apiServer.use(http.get(portalUrl('/tickets/:id'), () => fail(404, 'NOT_FOUND')));
    openApp(REQUEST);
    expect(await screen.findByText('We cannot find this request')).toBeVisible();
  });
});

describe('news and account', () => {
  it('counts news at the bell and lists them', async () => {
    signInCustomer();
    apiServer.use(
      http.get(portalUrl('/notifications/unread-count'), () => ok({ count: 2 })),
      http.get(portalUrl('/notifications'), () =>
        ok(
          [
            portalNotification({ id: idOf(72), type: 'status_changed', status: 'resolved' }),
            portalNotification(),
          ],
          { nextCursor: null, hasMore: false },
        ),
      ),
    );
    const { user } = openApp(HOME);
    await user.click(await screen.findByRole('link', { name: 'Notifications, 2 unread' }));
    expect(await screen.findByText(/Your request is now: Resolved/)).toBeVisible();
    expect(screen.getByText(/The team answered/)).toBeVisible();
  });

  it('clears a field that is left empty, and can stop emails', async () => {
    signInCustomer();
    let sent: unknown;
    apiServer.use(
      http.get(portalUrl('/me'), () => ok({ ...MEERA, phone: '+49 30 123456' })),
      http.patch(portalUrl('/me'), async ({ request: received }) => {
        sent = await received.json();
        return ok(MEERA);
      }),
    );
    const { user } = openApp(`${HOME}/account`);
    await user.clear(await screen.findByLabelText(/Phone/));
    await user.click(screen.getByLabelText(/Send me an email/));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Your details are saved.')).toBeVisible();
    expect(sent).toEqual({
      name: 'Meera Shah',
      phone: null,
      company: null,
      emailNotifications: false,
    });
  });
});
