import type { Message, PostMessageInput, TicketDetail } from '@deskora/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import { describe, expect, it } from 'vitest';
import { Markdown } from '../src/features/conversations/Markdown';
import { apiServer } from './api-server';
import { socketNow } from './fake-socket';
import {
  ASHA,
  fail,
  message,
  messagePage,
  MY_MEMBERSHIP,
  ok,
  openApp,
  page,
  serveTicket,
  signIn,
  ticket,
  url,
} from './support';

const PATH = '/app/acme/tickets/1001';
const TICKET_ID = ticket().id;
const ME = { kind: 'staff', id: MY_MEMBERSHIP, name: ASHA.name } as const;
const RAVI = { kind: 'staff', id: 'e'.repeat(24), name: 'Ravi Kumar' } as const;
const TOM = message().author;

/** Opens the ticket page with these messages, newest first, and a live connection. */
async function openTicket(messages: Message[], changes: Partial<TicketDetail> = {}) {
  signIn();
  serveTicket(() => ticket(changes));
  apiServer.use(http.get(url('/tickets/:id/messages'), () => messagePage(messages)));
  const app = openApp(PATH);
  await screen.findByRole('region', { name: 'Conversation' });
  socketNow().accept();
  return { ...app, socket: socketNow() };
}

/** Answers every new message, and keeps what was sent. */
function acceptMessages() {
  const sent: PostMessageInput[] = [];
  apiServer.use(
    http.post(url('/tickets/:id/messages'), async ({ request }) => {
      const input = (await request.json()) as PostMessageInput;
      sent.push(input);
      return ok(message({ ...input, author: ME }));
    }),
  );
  return sent;
}

const log = () => screen.findByRole('log', { name: 'Messages' });
const texts = async () =>
  within(await log())
    .getAllByRole('listitem')
    .map((item) => /Message \w+|Hello \w+/.exec(item.textContent)?.[0]);

describe('reading', () => {
  it('shows the oldest message first, and marks notes', async () => {
    await openTicket([
      message({ body: 'Message B', type: 'internal_note', author: RAVI }),
      message({ body: 'Message A' }),
    ]);
    expect(await texts()).toEqual(['Message A', 'Message B']);
    const [first, second] = within(await log()).getAllByRole('listitem');
    expect(first).toHaveTextContent('Customer');
    expect(first).not.toHaveTextContent('Internal note');
    expect(second).toHaveTextContent('Internal note');
  });

  it('loads earlier messages above', async () => {
    signIn();
    serveTicket(() => ticket());
    apiServer.use(
      http.get(url('/tickets/:id/messages'), ({ request }) =>
        new URL(request.url).searchParams.get('cursor') === 'older'
          ? messagePage([message({ body: 'Message A' })])
          : messagePage([message({ body: 'Message B' })], 'older'),
      ),
    );
    const { user } = openApp(PATH);
    await user.click(await screen.findByRole('button', { name: 'Show earlier messages' }));
    await waitFor(async () => expect(await texts()).toEqual(['Message A', 'Message B']));
    expect(screen.queryByRole('button', { name: /earlier messages/ })).not.toBeInTheDocument();
  });

  it('adds a live message once, also when it is announced twice', async () => {
    const { socket } = await openTicket([message({ body: 'Message A' })]);
    await log();
    const next = message({ body: 'Message B' });
    socket.receive('message.created', next);
    socket.receive('message.created', next);
    // Another ticket is not mixed in.
    socket.receive('message.created', message({ ticketId: 'd'.repeat(24), body: 'Message C' }));
    expect(await texts()).toEqual(['Message A', 'Message B']);
  });

  it('loads a message that was saved before the ticket was opened', async () => {
    signIn();
    serveTicket(() => ticket());
    const missed = message({ body: 'Message B' });
    let stored = [message({ body: 'Message A' })];
    apiServer.use(http.get(url('/tickets/:id/messages'), () => messagePage(stored)));
    openApp(PATH);
    expect(await texts()).toEqual(['Message A']);
    stored = [missed, ...stored];
    socketNow().answers['ticket.open'] = () => ({
      ok: true,
      version: 1,
      latestMessageId: missed.id,
      customerPresence: 'online',
    });
    socketNow().accept();
    await waitFor(async () => expect(await texts()).toEqual(['Message A', 'Message B']));
    expect(screen.getByText('Tom Becker is online')).toBeVisible();
  });

  it('marks the ticket as read when it is opened and when a message arrives', async () => {
    let reads = 0;
    signIn();
    apiServer.use(
      http.post(url('/tickets/:id/read'), () => {
        reads += 1;
        return new Response(null, { status: 204 });
      }),
    );
    serveTicket(() => ticket({ unreadCount: 1 }));
    apiServer.use(http.get(url('/tickets/:id/messages'), () => messagePage([message()])));
    openApp(PATH);
    await waitFor(() => expect(reads).toBe(1));
    socketNow().accept();
    socketNow().receive('message.created', message());
    await waitFor(() => expect(reads).toBe(2));
    // My own message is nothing new to me.
    socketNow().receive('message.created', message({ author: ME, body: 'Hello me' }));
    expect(await screen.findByText('Hello me')).toBeVisible();
    expect(reads).toBe(2);
  });

  it('shows who is typing, until their message arrives', async () => {
    const { socket } = await openTicket([message()]);
    await log();
    const typing = { ticketId: TICKET_ID, typing: true };
    socket.receive('typing.changed', { ...typing, person: TOM, note: false });
    expect(screen.getByText('Tom Becker is typing…')).toBeVisible();
    socket.receive('typing.changed', { ...typing, person: RAVI, note: true });
    expect(screen.getByText('Tom Becker is typing, Ravi Kumar is writing a note…')).toBeVisible();
    socket.receive('message.created', message());
    expect(screen.getByText('Ravi Kumar is writing a note…')).toBeVisible();
    socket.drop('transport close');
    expect(screen.queryByText(/writing a note/)).not.toBeInTheDocument();
  });
});

describe('writing', () => {
  it('sends a reply, shows it once and clears the field', async () => {
    const { user, socket } = await openTicket([]);
    const sent = acceptMessages();
    const field = await screen.findByLabelText('Your reply');
    expect(field).toHaveAccessibleDescription('Tom Becker will see this.');
    expect(screen.getByRole('button', { name: 'Send reply' })).toBeDisabled();
    await user.type(field, 'Hello Tom');
    expect(socket.sentOf('typing.start')).toEqual([{ ticketId: TICKET_ID, note: false }]);
    await user.click(screen.getByRole('button', { name: 'Send reply' }));
    expect(await texts()).toEqual(['Hello Tom']);
    expect(field).toHaveValue('');
    expect(field).toHaveFocus();
    expect(socket.sentOf('typing.stop')).toHaveLength(1);
    expect(sent).toMatchObject([{ type: 'public', body: 'Hello Tom' }]);
  });

  it('keeps a note apart from a reply', async () => {
    const { user, socket } = await openTicket([]);
    const sent = acceptMessages();
    await user.type(await screen.findByLabelText('Your reply'), 'Hello Tom');
    await user.click(screen.getByRole('button', { name: 'Internal note' }));
    const note = screen.getByLabelText('Your internal note');
    // The reply does not become a note, and the note will not become a reply.
    expect(note).toHaveValue('');
    expect(note).toHaveAccessibleDescription(/Only your team sees this/);
    await user.type(note, 'Hello team');
    expect(socket.sentOf('typing.start').at(-1)).toEqual({ ticketId: TICKET_ID, note: true });
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(await screen.findByText('Hello team')).toBeVisible();
    expect(sent).toMatchObject([{ type: 'internal_note', body: 'Hello team' }]);
    await user.click(screen.getByRole('button', { name: 'Reply' }));
    expect(screen.getByLabelText('Your reply')).toHaveValue('Hello Tom');
  });

  it('keeps the text after a failure, and the second try cannot create a second message', async () => {
    const { user } = await openTicket([]);
    const ids: string[] = [];
    apiServer.use(
      http.post(url('/tickets/:id/messages'), async ({ request }) => {
        const input = (await request.json()) as PostMessageInput;
        ids.push(input.clientMessageId);
        return ids.length === 1
          ? fail(500, 'INTERNAL_ERROR', 'Something broke.')
          : ok(message({ ...input, author: ME }));
      }),
    );
    const field = await screen.findByLabelText('Your reply');
    await user.type(field, 'Hello Tom');
    await user.click(screen.getByRole('button', { name: 'Send reply' }));
    expect(await screen.findByText('Something broke.')).toBeVisible();
    expect(field).toHaveValue('Hello Tom');
    await user.click(screen.getByRole('button', { name: 'Send reply' }));
    await waitFor(() => expect(field).toHaveValue(''));
    expect(ids[1]).toBe(ids[0]);

    await user.type(field, 'Hello again');
    await user.click(screen.getByRole('button', { name: 'Send reply' }));
    await waitFor(() => expect(ids).toHaveLength(3));
    expect(ids[2]).not.toBe(ids[0]);
  });

  it('keeps an unfinished text while the person looks at another page', async () => {
    const { user, router } = await openTicket([]);
    await user.type(await screen.findByLabelText('Your reply'), 'Hello Tom');
    await router.navigate('/app/acme/tickets');
    expect(await screen.findByRole('heading', { name: 'Tickets' })).toBeVisible();
    await waitFor(() =>
      expect(socketNow().sentOf('ticket.leave')).toEqual([{ ticketId: TICKET_ID }]),
    );
    await router.navigate(PATH);
    expect(await screen.findByLabelText('Your reply')).toHaveValue('Hello Tom');
  });

  it('opens the right field with a key', async () => {
    const { user } = await openTicket([]);
    await screen.findByLabelText('Your reply');
    await user.keyboard('n');
    expect(screen.getByLabelText('Your internal note')).toHaveFocus();
    expect(screen.getByLabelText('Your internal note')).toHaveValue('');
  });

  it('is not possible in a closed ticket', async () => {
    await openTicket([message()], { status: 'closed' });
    expect(await screen.findByText(/This ticket is closed/)).toBeVisible();
    expect(screen.queryByRole('textbox', { name: /Your/ })).not.toBeInTheDocument();
  });
});

describe('unread messages', () => {
  it('are counted in the list, and the mark goes away in all tabs', async () => {
    signIn();
    apiServer.use(http.get(url('/tickets'), () => page([ticket({ unreadCount: 2 })])));
    openApp('/app/acme/tickets');
    expect(await screen.findByText('unread messages', { exact: false })).toBeInTheDocument();
    socketNow().receive('ticket.read', { ticketId: TICKET_ID });
    await waitFor(() =>
      expect(screen.queryByText('unread messages', { exact: false })).not.toBeInTheDocument(),
    );
  });
});

describe('Markdown of strangers', () => {
  it('never becomes HTML, a script or a request', () => {
    const { container } = render(
      <Markdown>
        {[
          '<img src=x onerror="alert(1)"> <script>alert(1)</script> **bold**',
          '[click](javascript:alert(1)) [data](data:text/html,hi) [ok](https://example.com)',
          '![pixel](https://tracker.example/p.png)',
          '# Title',
        ].join('\n\n')}
      </Markdown>,
    );
    expect(container.querySelector('img, script, h1, iframe')).toBeNull();
    // What looks like HTML is shown as the text that it is.
    expect(container).toHaveTextContent('<script>alert(1)</script>');
    for (const element of container.querySelectorAll('*')) {
      for (const { name, value } of element.attributes) {
        expect(`${name}=${value}`).not.toMatch(/^on|javascript:|data:/);
      }
    }
    expect(screen.getByText('bold').tagName).toBe('STRONG');
    for (const name of ['ok', 'pixel']) {
      const link = screen.getByRole('link', { name });
      expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow');
      expect(link).toHaveAttribute('target', '_blank');
    }
    expect(screen.queryByRole('link', { name: 'click' })?.getAttribute('href') ?? '').toBe('');
  });
});
