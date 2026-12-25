import type { BusinessHours, CreateSlaPolicyInput, Workspace } from '@deskora/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import { describe, expect, it } from 'vitest';
import { nextDeadline } from '../src/features/sla/ticket-clocks';
import { formatMinutes, formatSpan, parseMinutes } from '../src/utils/duration';
import { apiServer } from './api-server';
import { socketNow } from './fake-socket';
import {
  clock,
  fail,
  idOf,
  message,
  ok,
  openApp,
  page,
  pausedClock,
  policy,
  serveTicket,
  signIn,
  ticket,
  url,
  workspace,
} from './support';

const PATH = '/app/acme/settings/sla';
const sla = (firstResponse = clock(30), resolution = clock(400)) => ({
  policyName: 'Standard',
  hoursMode: 'business' as const,
  firstResponse,
  resolution,
});

const fullWorkspace = (changes: Partial<Workspace> = {}): Workspace => ({
  ...workspace(),
  timezone: 'Europe/Berlin',
  defaultTeamId: idOf(21),
  businessHours: [{ weekday: 1, start: '09:00', end: '18:00' }],
  settings: { adminsCanManageSla: false, portalEnabled: true, autoCloseDays: 7 },
  purgeAt: null,
  createdAt: '2026-12-01T08:00:00.000Z',
  ...changes,
});
const serveWorkspace = () =>
  apiServer.use(http.get(url('/workspaces/:id'), () => ok(fullWorkspace())));

describe('times as text', () => {
  it.each([
    ['30m', 30],
    ['4h', 240],
    ['1h 30m', 90],
    ['1.5h', 90],
    [' 2H15min ', 135],
    ['', null],
    ['4', null],
    ['soon', null],
    ['-1h', null],
  ])('reads "%s"', (text, minutes) => {
    expect(parseMinutes(text)).toBe(minutes);
  });

  it('writes what it can read again', () => {
    for (const minutes of [5, 60, 90, 1440, 2885]) {
      expect(parseMinutes(formatMinutes(minutes))).toBe(minutes);
    }
    expect(formatMinutes(0)).toBe('0m');
  });

  it('shortens a length of time', () => {
    expect([1, 50 * 60_000, 3 * 3_600_000, 72 * 3_600_000].map(formatSpan)).toEqual([
      '1 min',
      '50 min',
      '3 h',
      '3 d',
    ]);
  });
});

describe('the next deadline of a ticket', () => {
  const deadline = (firstResponse = clock(30), resolution = clock(400), status = 'open' as const) =>
    nextDeadline({ sla: sla(firstResponse, resolution), status }, Date.now());

  it('is the promise that ends first', () => {
    expect(deadline()).toEqual({ text: 'Reply in 30 min', urgency: 'calm' });
    expect(deadline(clock(0, { state: 'met', dueAt: null }))).toMatchObject({
      text: 'Solve in 7 h',
    });
  });

  it('becomes urgent after the warning, and late after the end', () => {
    expect(deadline(clock(5))?.urgency).toBe('soon');
    // The server marks it within a minute. The page does not wait for that.
    expect(deadline(clock(-3))).toEqual({ text: 'Reply overdue by 3 min', urgency: 'late' });
  });

  it('stays late while a ticket waits for the customer', () => {
    const breachedAt = new Date(Date.now() - 7_200_000).toISOString();
    expect(deadline(pausedClock({ breachedAt }), pausedClock())).toEqual({
      text: 'Reply overdue by 2 h',
      urgency: 'late',
    });
  });

  it('does not exist for paused, finished and old tickets', () => {
    expect(deadline(pausedClock(), pausedClock())).toBeNull();
    expect(nextDeadline({ sla: sla(clock(-3)), status: 'resolved' }, Date.now())).toBeNull();
    expect(nextDeadline({ sla: null, status: 'open' }, Date.now())).toBeNull();
  });
});

describe('tickets', () => {
  it('show their deadline in the list', async () => {
    signIn();
    apiServer.use(http.get(url('/tickets'), () => page([ticket({ sla: sla(clock(-10)) })])));
    openApp('/app/acme/tickets?view=overdue');
    expect(await screen.findByText('Reply overdue by 10 min')).toBeVisible();
  });

  it('show both promises on their page', async () => {
    signIn();
    const metAt = '2026-12-24T09:00:00.000Z';
    serveTicket(() =>
      ticket({
        status: 'pending',
        sla: sla(clock(0, { state: 'met', metAt, dueAt: null, warnAt: null }), pausedClock()),
      }),
    );
    openApp('/app/acme/tickets/1001');
    const box = within(await screen.findByRole('region', { name: 'Service times' }));
    expect(box.getByText(/^Done in time, 24 Dec 2026/)).toBeVisible();
    expect(box.getByText('Paused, 1h 30m left')).toBeVisible();
    expect(box.getByText('Policy: Standard, business hours')).toBeVisible();
  });

  it('say so when a ticket ended without a reply', async () => {
    signIn();
    serveTicket(() =>
      ticket({ status: 'resolved', sla: sla(pausedClock(), clock(0, { state: 'met' })) }),
    );
    openApp('/app/acme/tickets/1001');
    expect(await screen.findByText('Ended without a reply')).toBeVisible();
  });
});

describe('the first reply', () => {
  it('of a colleague stops the clock on an open page', async () => {
    signIn();
    let current = ticket({ sla: sla() });
    serveTicket(() => current);
    openApp('/app/acme/tickets/1001');
    await screen.findByText(/^Due .* in 30 min$/);
    socketNow().accept();
    // The version stays the same, because a message does not change the ticket.
    const met = clock(0, { state: 'met', metAt: '2026-12-24T09:00:00.000Z', dueAt: null });
    current = { ...current, sla: sla({ ...met, warnAt: null }) };
    socketNow().receive(
      'message.created',
      message({ author: { kind: 'staff', id: idOf(12), name: 'Ravi Kumar' } }),
    );
    expect(await screen.findByText(/^Done in time/)).toBeVisible();
  });
});

describe('policies', () => {
  it('starts a new one from the default, and sends minutes', async () => {
    signIn();
    serveWorkspace();
    const sent: CreateSlaPolicyInput[] = [];
    apiServer.use(
      http.post(url('/sla-policies'), async ({ request }) => {
        sent.push((await request.json()) as CreateSlaPolicyInput);
        return ok(policy({ id: idOf(62), isDefault: false }));
      }),
    );
    const { user } = openApp(PATH);
    await user.click(await screen.findByRole('button', { name: 'New policy' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'New policy' }));
    await user.type(dialog.getByLabelText('Name'), 'VIP');
    const field = dialog.getByLabelText('Urgent: First reply');
    expect(field).toHaveValue('30m');
    await user.clear(field);
    await user.type(field, 'fast');
    await user.click(dialog.getByRole('button', { name: 'Create policy' }));
    expect(await dialog.findByText('Enter a time such as 30m, 4h or 1h 30m.')).toBeVisible();
    await user.clear(field);
    await user.type(field, '5h');
    await user.click(dialog.getByRole('button', { name: 'Create policy' }));
    expect(await dialog.findByText('Must not be shorter than the first response.')).toBeVisible();
    await user.clear(field);
    await user.type(field, '15m');
    await user.click(dialog.getByLabelText('Raise the priority by one level, once'));
    await user.click(dialog.getByRole('button', { name: 'Create policy' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const { targets, escalation } = policy();
    expect(sent).toEqual([
      {
        name: 'VIP',
        hoursMode: 'business',
        targets: { ...targets, urgent: { firstResponseMinutes: 15, resolutionMinutes: 240 } },
        escalation: { ...escalation, raisePriority: true },
      },
    ]);
  });

  it('protects the default one', async () => {
    signIn();
    serveWorkspace();
    let policies = [policy(), policy({ id: idOf(62), name: 'VIP', isDefault: false })];
    apiServer.use(
      http.get(url('/sla-policies'), () => ok(policies)),
      http.post(url('/sla-policies/:id/make-default'), () => {
        policies = policies.map((item) => ({ ...item, isDefault: !item.isDefault })).reverse();
        return ok(policies[0]);
      }),
    );
    const { user } = openApp(PATH);
    await screen.findByRole('button', { name: 'Delete VIP' });
    expect(screen.queryByRole('button', { name: 'Delete Standard' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Make VIP the default' }));
    expect(await screen.findByRole('button', { name: 'Delete Standard' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Delete VIP' })).not.toBeInTheDocument();
  });
});

describe('business hours', () => {
  it('can have a break, and can end at midnight', async () => {
    signIn();
    serveWorkspace();
    const sent: { businessHours: BusinessHours }[] = [];
    apiServer.use(
      http.put(url('/workspaces/:id/business-hours'), async ({ request }) => {
        sent.push((await request.json()) as { businessHours: BusinessHours });
        return ok(fullWorkspace());
      }),
    );
    const { user } = openApp(PATH);
    await user.click(await screen.findByRole('button', { name: 'Monday: add hours' }));
    const closes = screen.getAllByLabelText('Monday: closes');
    expect(closes).toHaveLength(2);
    await user.clear(closes[1]!);
    await user.type(closes[1]!, '00:00');
    await user.click(screen.getByRole('button', { name: 'Tuesday: add hours' }));
    await user.click(screen.getByRole('button', { name: 'Save hours' }));
    expect(await screen.findByText('Business hours saved.')).toBeVisible();
    expect(sent[0]?.businessHours).toEqual([
      { weekday: 1, start: '09:00', end: '18:00' },
      { weekday: 1, start: '19:00', end: '24:00' },
      { weekday: 2, start: '09:00', end: '18:00' },
    ]);
  });

  it('names the day that has a mistake', async () => {
    signIn();
    serveWorkspace();
    const { user } = openApp(PATH);
    const opens = await screen.findByLabelText('Monday: opens');
    await user.clear(opens);
    await user.type(opens, '19:00');
    await user.click(screen.getByRole('button', { name: 'Save hours' }));
    expect(await screen.findByText('Monday: Must be after the start.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: /^Monday: remove/ }));
    await user.click(screen.getByRole('button', { name: 'Save hours' }));
    expect(await screen.findByText('Add at least one working period.')).toBeVisible();
  });

  it('shows why the server refused them', async () => {
    signIn();
    serveWorkspace();
    apiServer.use(
      http.put(url('/workspaces/:id/business-hours'), () =>
        fail(403, 'FORBIDDEN', 'You may not do this.'),
      ),
    );
    const { user } = openApp(PATH);
    await user.click(await screen.findByRole('button', { name: 'Save hours' }));
    expect(await screen.findByText('You may not do this.')).toBeVisible();
  });
});

describe('rules of the workspace', () => {
  it('are saved together', async () => {
    signIn();
    serveWorkspace();
    const sent: unknown[] = [];
    apiServer.use(
      http.patch(url('/workspaces/:id'), async ({ request }) => {
        sent.push(await request.json());
        return ok(fullWorkspace());
      }),
    );
    const { user } = openApp('/app/acme/settings/general');
    const days = await screen.findByLabelText('Close solved tickets after (days)');
    await user.clear(days);
    await user.type(days, '14');
    await user.click(screen.getByLabelText(/^Admins can change SLA/));
    await user.click(screen.getByRole('button', { name: 'Save rules' }));
    await waitFor(() =>
      expect(sent).toEqual([{ settings: { autoCloseDays: 14, adminsCanManageSla: true } }]),
    );
  });
});
