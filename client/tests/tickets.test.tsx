import { screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import { describe, expect, it } from 'vitest';
import { apiServer } from './api-server';
import {
  fail,
  MY_MEMBERSHIP,
  ok,
  openApp,
  page,
  serveTicket,
  signIn,
  ticket,
  url,
} from './support';

describe('ticket list', () => {
  it('asks the API for the filters in the address', async () => {
    signIn();
    let asked = new URLSearchParams();
    apiServer.use(
      http.get(url('/tickets'), ({ request }) => {
        asked = new URL(request.url).searchParams;
        return page([ticket()]);
      }),
    );
    openApp('/app/acme/tickets?view=unassigned&priority=urgent,high&sort=createdAt');
    expect(await screen.findByRole('link', { name: /Invoice shows/ })).toBeVisible();
    expect(Object.fromEntries(asked)).toMatchObject({
      status: 'open,in_progress,pending',
      assignedAgentId: 'unassigned',
      priority: 'high,urgent',
      sort: 'createdAt',
    });
  });

  it('puts a search into the address and offers to clear it when nothing matches', async () => {
    signIn();
    const { user, router } = openApp('/app/acme/tickets');
    expect(await screen.findByText('Nothing to do')).toBeVisible();
    await user.type(screen.getByRole('searchbox'), 'refund');
    expect(await screen.findByText('No ticket matches')).toBeVisible();
    expect(router.state.location.search).toBe('?q=refund');
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByText('Nothing to do')).toBeVisible();
    expect(router.state.location.search).toBe('');
  });

  it('shows a failure and recovers', async () => {
    signIn();
    apiServer.use(http.get(url('/tickets'), () => fail(500, 'INTERNAL_ERROR', 'Something broke.')));
    const { user } = openApp('/app/acme/tickets');
    expect(await screen.findByText('Something broke.')).toBeVisible();
    serveTicket(() => ticket());
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: /Invoice shows/ })).toBeVisible();
  });
});

describe('ticket page', () => {
  const PATH = '/app/acme/tickets/1001';
  const heading = () => screen.findByRole('heading', { name: /Invoice shows the old address/ });

  it('claims a ticket with the version that was on the screen', async () => {
    signIn();
    let current = ticket({ version: 7 });
    serveTicket(() => current);
    let sent: unknown;
    apiServer.use(
      http.patch(url('/tickets/:id/assign'), async ({ request }) => {
        sent = await request.json();
        current = ticket({ version: 8, assignee: { id: MY_MEMBERSHIP, name: 'Asha Rao' } });
        return ok(current);
      }),
    );
    const { user } = openApp(PATH);
    await heading();
    await user.click(screen.getByRole('button', { name: 'Assign to me' }));
    expect(await screen.findByText('This ticket is yours now.')).toBeVisible();
    expect(sent).toEqual({ version: 7, assignedAgentId: MY_MEMBERSHIP });
    expect(screen.queryByRole('button', { name: 'Assign to me' })).not.toBeInTheDocument();
    // Work can only start once someone has the ticket.
    expect(screen.getByRole('button', { name: 'Start work' })).toBeVisible();
  });

  it('tells the slower of two people, and shows who was faster', async () => {
    signIn();
    let current = ticket();
    serveTicket(() => current);
    apiServer.use(
      http.patch(url('/tickets/:id/assign'), () => {
        current = ticket({ version: 2, assignee: { id: 'f'.repeat(24), name: 'Ravi Kumar' } });
        return fail(409, 'VERSION_CONFLICT', 'Someone else changed this ticket.');
      }),
    );
    const { user } = openApp(PATH);
    await heading();
    await user.click(screen.getByRole('button', { name: 'Assign to me' }));
    expect(await screen.findByText('Someone else changed this ticket.')).toBeVisible();
    await waitFor(() => expect(screen.getByLabelText('Assigned to')).toHaveValue('f'.repeat(24)));
  });

  it('keeps the text of an edit after a conflict and saves it on the second try', async () => {
    signIn();
    let current = ticket({ version: 1 });
    serveTicket(() => current);
    const versions: number[] = [];
    apiServer.use(
      http.patch(url('/tickets/:id'), async ({ request }) => {
        const body = (await request.json()) as { version: number; subject: string };
        versions.push(body.version);
        if (body.version === 1) {
          current = ticket({ version: 2, priority: 'low' });
          return fail(409, 'VERSION_CONFLICT');
        }
        current = ticket({ version: 3, subject: body.subject });
        return ok(current);
      }),
    );
    const { user } = openApp(PATH);
    await heading();
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit ticket #1001' });
    const subject = within(dialog).getByLabelText('Subject');
    await user.clear(subject);
    await user.type(subject, 'A better subject');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText(/Someone else changed this ticket/)).toBeVisible();
    expect(subject).toHaveValue('A better subject');

    // The page behind the form must have the new version before it can be used.
    await waitFor(() => expect(screen.getByLabelText('Priority')).toHaveValue('low'));
    await user.click(within(dialog).getByRole('button', { name: 'Save again' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(versions).toEqual([1, 2]);
    expect(screen.getByRole('heading', { name: /A better subject/ })).toBeVisible();
  });

  it('offers only the steps that the API allows', async () => {
    signIn();
    serveTicket(() => ticket({ status: 'closed' }));
    openApp(PATH);
    await heading();
    for (const name of ['Assign to me', 'Edit', 'Resolve', 'Reopen']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(screen.getByLabelText('Priority')).toBeDisabled();
  });

  it('explains a ticket that cannot be seen', async () => {
    signIn();
    openApp('/app/acme/tickets/9999');
    expect(await screen.findByText('You cannot see this ticket')).toBeVisible();
  });
});

describe('new ticket', () => {
  it('asks for a customer, a subject and a description before it sends', async () => {
    signIn();
    apiServer.use(http.get(url('/customers'), () => page([])));
    const { user, path } = openApp('/app/acme/tickets/new');
    await user.click(await screen.findByRole('button', { name: 'Create ticket' }));
    expect(await screen.findByText('Describe the problem.')).toBeVisible();
    expect(screen.getByText('Choose a customer.')).toBeVisible();
    expect(screen.getByLabelText('Subject')).toBeInvalid();
    expect(path()).toBe('/app/acme/tickets/new');
  });
});
