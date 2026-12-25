import type { ComparedReport, Figures, Role, TicketsReport } from '@deskora/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import { describe, expect, it } from 'vitest';
import {
  readReportFilters,
  todayIn,
  toReportQuery,
  writeReportFilters,
} from '../src/features/reports/report-period';
import { compareText } from '../src/features/reports/figures-text';
import { formatLength } from '../src/utils/duration';
import { formatShare } from '../src/utils/format';
import { apiServer } from './api-server';
import { fail, idOf, me, MY_MEMBERSHIP, ok, openApp, signIn, url } from './support';

const REPORTS = '/app/acme/reports';
const BILLING = { id: idOf(21), name: 'Billing' };

const figures = (changes: Partial<Figures> = {}): Figures => ({
  created: 12,
  byStatus: { open: 3, in_progress: 2, pending: 1, resolved: 4, closed: 2 },
  firstResponse: { count: 10, averageMinutes: 95, medianMinutes: 50 },
  sla: { first_response: { met: 8, breached: 2 }, resolution: { met: 3, breached: 1 } },
  solved: { count: 6, averageMinutes: 3000, medianMinutes: 600 },
  ratings: { count: 4, positive: 3, average: 4.25 },
  ...changes,
});
const NOTHING = figures({
  created: 0,
  byStatus: { open: 0, in_progress: 0, pending: 0, resolved: 0, closed: 0 },
  firstResponse: { count: 0, averageMinutes: null, medianMinutes: null },
  sla: { first_response: { met: 0, breached: 0 }, resolution: { met: 0, breached: 0 } },
  solved: { count: 0, averageMinutes: null, medianMinutes: null },
  ratings: { count: 0, positive: 0, average: null },
});
const report = {
  from: '2026-11-25',
  to: '2026-12-24',
  timezone: 'Asia/Kolkata',
  generatedAt: '2026-12-24T08:00:00.000Z',
};
const compared = (current = figures(), previous = figures({ created: 10 })): ComparedReport => ({
  ...report,
  current,
  previous,
});
const tickets: TicketsReport = {
  ...report,
  interval: 'day',
  trend: [
    { date: '2026-12-23', created: 5, solved: 2 },
    { date: '2026-12-24', created: 7, solved: 4 },
  ],
  byPriority: [{ priority: 'urgent', created: 12, solved: 6 }],
  byCategory: [{ category: null, created: 12, solved: 6 }],
};

/** Signs in, and notes what the page asked for. */
function openReports(path: string, role: Role = 'owner') {
  signIn(me(role));
  const asked: URLSearchParams[] = [];
  apiServer.use(
    http.get(url('/workspaces/:id'), () => ok({ id: idOf(31), timezone: 'Asia/Kolkata' })),
    http.get(url('/analytics/overview'), ({ request }) => {
      asked.push(new URL(request.url).searchParams);
      return ok(compared());
    }),
    http.get(url('/analytics/tickets'), () => ok(tickets)),
  );
  return { asked, open: () => openApp(path) };
}

// The explanation at the end has some of the same words.
const tile = (label: string) => screen.getAllByText(label, { selector: 'dt' })[0]!.parentElement;

describe('the period of a report', () => {
  const read = (search: string) =>
    toReportQuery(readReportFilters(new URLSearchParams(search)), '2026-03-10');

  it('is a range of whole days that ends today', () => {
    expect(read('').query).toEqual({ from: '2026-02-09', to: '2026-03-10' });
    expect(read('period=7d').query).toEqual({ from: '2026-03-04', to: '2026-03-10' });
    expect(read('period=month').query).toEqual({ from: '2026-03-01', to: '2026-03-10' });
    expect(read('period=last_month').query).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('ignores a mistyped address, and explains days that make no sense', () => {
    expect(read('period=nonsense&team=1').query).toEqual({ from: '2026-02-09', to: '2026-03-10' });
    expect(read('period=toString').query).toEqual({ from: '2026-02-09', to: '2026-03-10' });
    expect(read('period=custom&from=2026-03-05&to=2026-03-01').problem).toBe(
      'End: Must not be before the start.',
    );
    expect(read('period=custom&from=2024-01-01&to=2026-03-01').problem).toMatch(/at most 366 days/);
  });

  it('is short in the address when it is the usual one', () => {
    const filters = readReportFilters(new URLSearchParams());
    expect(writeReportFilters(filters).toString()).toBe('');
    expect(writeReportFilters({ ...filters, period: '7d' }).toString()).toBe('period=7d');
  });

  it('ends on the day that it is in the workspace', () => {
    const lateEvening = Date.parse('2026-12-24T20:00:00Z');
    expect(todayIn('Asia/Kolkata', lateEvening)).toBe('2026-12-25');
    expect(todayIn('UTC', lateEvening)).toBe('2026-12-24');
  });
});

it('writes shares, times and changes in words', () => {
  expect([0, 0.001, 0.5, 0.999, 1].map(formatShare)).toEqual(['0%', '<1%', '50%', '99%', '100%']);
  expect([0, 0.4, 59, 200, 3120].map(formatLength)).toEqual([
    '0m',
    '<1m',
    '59m',
    '3h 20m',
    '2d 4h',
  ]);
  expect(compareText(12, 10, String)).toBe('Up from 10 before');
  expect(compareText(0.501, 0.502, formatShare)).toBe('Same as before');
  expect(compareText(12, null, String)).toBe('Nothing to compare with before');
});

describe('the reports', () => {
  it('open with the overview of the last 30 days', async () => {
    const { asked, open } = openReports(REPORTS);
    const { path } = open();
    expect(await screen.findByRole('heading', { name: 'Overview report' })).toBeVisible();
    expect(path()).toBe(`${REPORTS}/overview`);
    expect(await screen.findByText('First reply, median')).toBeVisible();
    expect(tile('Created')).toHaveTextContent('12Up from 10 before');
    expect(tile('First reply, median')).toHaveTextContent('50m');
    expect(tile('Time to solve, average')).toHaveTextContent('2d 2h');
    expect(tile('First replies in time')).toHaveTextContent('80%');
    expect(tile('Satisfaction')).toHaveTextContent('75%Same as before');
    const { from, to } = Object.fromEntries(asked[0]!);
    expect(Date.parse(to!) - Date.parse(from!)).toBe(29 * 24 * 60 * 60 * 1000);
  });

  it('keep the period and the team from one report to the next', async () => {
    const { asked, open } = openReports(`${REPORTS}/overview?team=${BILLING.id}`);
    const { user, router } = open();
    await user.selectOptions(await screen.findByLabelText('Period'), 'Last 7 days');
    await waitFor(() => expect(asked).toHaveLength(2));
    expect(asked[1]!.get('teamId')).toBe(BILLING.id);
    const nav = screen.getByRole('navigation', { name: 'Reports' });
    await user.click(within(nav).getByRole('link', { name: 'Tickets' }));
    expect(await screen.findByRole('heading', { name: 'Tickets report' })).toBeVisible();
    expect(router.state.location.search).toBe(`?period=7d&team=${BILLING.id}`);
  });

  it('do not ask the server about days that make no sense', async () => {
    const { asked, open } = openReports(
      `${REPORTS}/overview?period=custom&from=2026-12-10&to=2026-12-01`,
    );
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent('Must not be before the start.');
    expect(asked).toHaveLength(0);
  });

  it('show the numbers of a chart as a table too', async () => {
    void openReports(REPORTS).open().router.navigate(`${REPORTS}/tickets`);
    await screen.findByRole('heading', { name: 'Tickets report' });
    const table = within(
      await screen.findByRole('region', {
        name: 'Tickets created and solved over time',
        hidden: true,
      }),
    );
    const rows = table.getAllByRole('row', { hidden: true }).map((row) => row.textContent);
    expect(rows).toEqual(['DayCreatedSolved', '23 Dec52', '24 Dec74']);
    expect(screen.getByRole('row', { name: 'No category 12 6' })).toBeVisible();
  });

  it('say so when nothing happened, and when loading failed', async () => {
    const { open } = openReports(`${REPORTS}/overview`);
    let answer = () => fail(500, 'INTERNAL_ERROR', 'Something went wrong.');
    apiServer.use(http.get(url('/analytics/overview'), () => answer()));
    const { user } = open();
    const retry = await screen.findByRole('button', { name: 'Try again' });
    answer = () => ok(compared(NOTHING, NOTHING));
    await user.click(retry);
    expect(await screen.findByText('Nothing happened in this period')).toBeVisible();
  });

  it('compare the agents, and name the tickets without one', async () => {
    const { open } = openReports(`${REPORTS}/agents`);
    const rows = [
      { agent: { id: idOf(12), name: 'Ravi Kumar' }, figures: figures() },
      { agent: null, figures: NOTHING },
    ];
    apiServer.use(http.get(url('/analytics/agents'), () => ok({ ...report, rows })));
    open();
    expect(
      await screen.findByRole('row', { name: 'Ravi Kumar 12 6 50m 10h 80% 75% 75% 4' }),
    ).toBeVisible();
    // Nothing to divide by is not the same as 0%.
    expect(screen.getByRole('row', { name: 'Nobody assigned 0 0 – – – – – 0' })).toBeVisible();
  });
});

describe('who sees which report', () => {
  const lead = (leadMembershipId: string | null) =>
    apiServer.use(
      http.get(url('/teams'), () =>
        ok([
          {
            ...BILLING,
            description: null,
            leadMembershipId,
            isDefault: true,
            archivedAt: null,
            memberCount: 1,
          },
        ]),
      ),
      http.get(url('/analytics/teams'), () =>
        ok({ ...report, rows: [{ team: BILLING, archived: false, figures: figures() }] }),
      ),
    );

  it('shows a team lead only the one about their teams', async () => {
    const { open } = openReports(REPORTS, 'agent');
    lead(MY_MEMBERSHIP);
    open();
    expect(await screen.findByRole('heading', { name: 'Teams report' })).toBeVisible();
    expect(await screen.findByRole('row', { name: /^Billing 12 6/ })).toBeVisible();
    const nav = screen.getByRole('navigation', { name: 'Reports' });
    expect(within(nav).getAllByRole('link')).toHaveLength(1);
  });

  it('shows none to other agents, and no link to them', async () => {
    const { asked, open } = openReports(`${REPORTS}/overview`, 'agent');
    lead(null);
    open();
    expect(await screen.findByText('Your role cannot open this page')).toBeVisible();
    const main = screen.getByRole('navigation', { name: 'Main' });
    expect(within(main).queryByRole('link', { name: 'Reports' })).not.toBeInTheDocument();
    expect(asked).toHaveLength(0);
  });
});

describe('the dashboard', () => {
  const withTickets = () =>
    apiServer.use(
      http.get(url('/tickets/counts'), () =>
        ok({
          mine: 1,
          unassigned: 0,
          overdue: 0,
          byStatus: { open: 1, in_progress: 0, pending: 0, resolved: 0, closed: 0 },
        }),
      ),
    );

  it('sums up the last 30 days of the workspace', async () => {
    const { open } = openReports('/app/acme/dashboard');
    withTickets();
    open();
    const section = await screen.findByRole('region', { name: 'Last 30 days' });
    expect(await within(section).findByText('75%')).toBeVisible();
    expect(within(section).getByRole('link', { name: 'See the reports' })).toBeVisible();
  });

  it('shows an agent their own numbers', async () => {
    const { asked, open } = openReports('/app/acme/dashboard', 'agent');
    withTickets();
    apiServer.use(http.get(url('/analytics/me'), () => ok(compared())));
    open();
    const section = await screen.findByRole('region', { name: 'Your last 30 days' });
    expect(await within(section).findByText('75%')).toBeVisible();
    expect(asked).toHaveLength(0);
  });
});
