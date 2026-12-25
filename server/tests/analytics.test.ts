import type {
  AgentsReport,
  ComparedReport,
  CsatReport,
  SlaReport,
  TeamDetail,
  TeamsReport,
  TicketPriority,
  TicketsReport,
  TicketStatus,
} from '@deskora/shared';
import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import {
  codeOf,
  dataOf,
  MINUTE,
  NO_ID,
  travelTo,
  useHarness,
  type Person,
  type World,
} from './support/harness';
import { ticketHelpers } from './support/tickets';

const t = useHarness();
const h = ticketHelpers(t);

const id = (text: string) => new mongoose.Types.ObjectId(text);
const read = async <T>(person: Person, path: string) =>
  dataOf<T>(await t.as(person).get(`/analytics/${path}`).expect(200));

/** Noon of a day in December 2026 in Kolkata, where every test workspace is. */
const noon = (day: number) => new Date(Date.UTC(2026, 11, day, 6, 30));

interface Clock {
  metAt?: Date;
  breachedAt?: Date;
  dueAt?: Date;
}
interface Row {
  created: Date;
  team: string;
  agent?: string;
  priority?: TicketPriority;
  status?: TicketStatus;
  category?: string;
  replyMinutes?: number;
  /** Who solved it is the agent and the team, unless the test says something else. */
  solved?: { at: Date; minutes: number; agent?: string; team?: string };
  clocks?: [firstResponse: Clock, resolution: Clock];
  rating?: { at: Date; score: number; comment?: string };
  deleted?: boolean;
}

let number = 5000;
/** Writes tickets with exact times, which the API cannot do. A test below uses the API only. */
async function store(org: string, rows: Row[]): Promise<void> {
  const organizationId = id(org);
  for (const row of rows) {
    const ticketId = new mongoose.Types.ObjectId();
    const { solved, rating, agent, team, clocks } = row;
    await mongoose.models.Ticket!.collection.insertOne({
      _id: ticketId,
      organizationId,
      number: (number += 1),
      subject: `Ticket ${number}`,
      createdAt: row.created,
      priority: row.priority ?? 'medium',
      status: row.status ?? (solved ? 'resolved' : 'open'),
      categoryId: row.category ? id(row.category) : null,
      assignedAgentId: agent ? id(agent) : null,
      assignedTeamId: id(team),
      resolvedAt: solved?.at ?? null,
      resolvedAgentId: solved && (solved.agent ?? agent) ? id((solved.agent ?? agent)!) : null,
      resolvedTeamId: solved ? id(solved.team ?? team) : null,
      metrics: {
        firstResponseMinutes: row.replyMinutes ?? null,
        resolutionMinutes: solved?.minutes ?? null,
      },
      sla: clocks ? { firstResponse: clocks[0], resolution: clocks[1] } : null,
      deletedAt: row.deleted ? noon(20) : null,
    });
    if (!rating) continue;
    await mongoose.models.TicketRating!.collection.insertOne({
      organizationId,
      ticketId,
      agentId: agent ? id(agent) : null,
      teamId: id(team),
      score: rating.score,
      ...(rating.comment && { comment: rating.comment }),
      createdAt: rating.at,
    });
  }
}

interface Office extends World {
  meera: Person;
  ravi: Person;
  billing: TeamDetail;
  general: string;
  categoryId: string;
}

/**
 * The hand-checked data set. Period: 10 to 16 December 2026, seven days.
 *
 *  # | created | team    | agent | priority | reply | solved          | reply SLA | solve SLA | rating
 *  1 | 10      | Billing | Meera | high     | 10    | 10, 100 min     | met       | met       | 5
 *  2 | 11      | Billing | Meera | high     | 20    | 12, 200 min     | met       | breached  | 4
 *  3 | 11      | Billing | Ravi  | medium   | 90    | 13, 600 min     | breached  | met       | 2
 *  4 | 14      | General | none  | urgent   |       |                 | overdue   | running   |
 *  5 | 16      | General | Ravi  | low      | 40    |                 | met       | running   |
 *  6 | 12      | Billing | Meera | high     | 1     | 12, 1 min       | met       | met       | 1, deleted
 *  7 | 5       | Billing | Meera | medium   | 30    | 15, 300 min     | met       | met       | 5 on day 16
 *  8 | 9       | General | Ravi  | medium   | 50    | 9, 60 min       | none, from before SLA policies
 */
async function openOffice(): Promise<Office> {
  const world = await t.createWorld();
  const general = world.workspace.defaultTeamId;
  const meera = await t.join(world, 'agent', { name: 'Meera' });
  const ravi = await t.join(world, 'agent', { name: 'Ravi' });
  const billing = await t.createTeam(world, 'Billing', [meera.id]);
  const category = await h.createCategory(world.owner, 'Refunds');
  const met = { metAt: noon(11) };
  const breached = { metAt: noon(13), breachedAt: noon(12) };
  const running = { dueAt: new Date('2100-01-01') };
  const team = billing.id;

  await store(world.org, [
    {
      ...{ created: noon(10), team, agent: meera.id, priority: 'high', replyMinutes: 10 },
      solved: { at: noon(10), minutes: 100 },
      clocks: [met, met],
      category: category.id,
      rating: { at: noon(10), score: 5, comment: 'Quick!' },
    },
    {
      ...{ created: noon(11), team, agent: meera.id, priority: 'high', replyMinutes: 20 },
      solved: { at: noon(12), minutes: 200 },
      status: 'closed',
      clocks: [met, breached],
      rating: { at: noon(12), score: 4 },
    },
    {
      ...{ created: noon(11), team, agent: ravi.id, replyMinutes: 90 },
      solved: { at: noon(13), minutes: 600 },
      clocks: [breached, met],
      rating: { at: noon(14), score: 2, comment: 'Too slow' },
    },
    // Nobody has replied, and the job has not noted yet that this is too late.
    {
      ...{ created: noon(14), team: general, priority: 'urgent' },
      clocks: [{ dueAt: new Date('2020-01-01') }, running],
    },
    {
      ...{ created: noon(16), team: general, agent: ravi.id, priority: 'low', replyMinutes: 40 },
      status: 'pending',
      clocks: [met, running],
    },
    {
      ...{ created: noon(12), team, agent: meera.id, priority: 'high', replyMinutes: 1 },
      solved: { at: noon(12), minutes: 1 },
      clocks: [met, met],
      rating: { at: noon(12), score: 1, comment: 'Deleted' },
      deleted: true,
    },
    {
      ...{ created: noon(5), team, agent: meera.id, replyMinutes: 30 },
      solved: { at: noon(15), minutes: 300 },
      clocks: [met, met],
      rating: { at: noon(16), score: 5 },
    },
    {
      ...{ created: noon(9), team: general, agent: ravi.id, replyMinutes: 50 },
      solved: { at: noon(9), minutes: 60 },
    },
  ]);
  return { ...world, meera, ravi, billing, general, categoryId: category.id };
}

const WEEK = 'from=2026-12-10&to=2026-12-16';

describe('the hand-checked data set', () => {
  it('gives the overview, and the week before', async () => {
    const { owner } = await openOffice();
    const { current, previous, ...rest } = await read<ComparedReport>(owner, `overview?${WEEK}`);
    expect(rest).toMatchObject({ from: '2026-12-10', to: '2026-12-16', timezone: 'Asia/Kolkata' });
    // Created: 1 to 5. Replies: 10, 20, 90, 40. Solved: 100, 200, 600, 300.
    expect(current).toEqual({
      created: 5,
      byStatus: { open: 1, in_progress: 0, pending: 1, resolved: 2, closed: 1 },
      firstResponse: { count: 4, averageMinutes: 40, medianMinutes: 20 },
      sla: { first_response: { met: 3, breached: 2 }, resolution: { met: 2, breached: 1 } },
      solved: { count: 4, averageMinutes: 300, medianMinutes: 200 },
      ratings: { count: 4, positive: 3, average: 4 },
    });
    // 3 to 9 December: tickets 7 and 8.
    expect(previous).toMatchObject({
      created: 2,
      firstResponse: { count: 2, averageMinutes: 40 },
      sla: { first_response: { met: 1, breached: 0 }, resolution: { met: 1, breached: 0 } },
      solved: { count: 1, averageMinutes: 60, medianMinutes: 60 },
      ratings: { count: 0, positive: 0, average: null },
    });
  });

  it('gives the trend and the splits', async () => {
    const { owner, categoryId } = await openOffice();
    const report = await read<TicketsReport>(owner, `tickets?${WEEK}`);
    expect(report.interval).toBe('day');
    expect(
      report.trend.map(({ date, created, solved }) => [date.slice(8), created, solved]),
    ).toEqual([
      ['10', 1, 1],
      ['11', 2, 0],
      ['12', 0, 1],
      ['13', 0, 1],
      ['14', 1, 0],
      ['15', 0, 1],
      ['16', 1, 0],
    ]);
    expect(report.byPriority).toEqual([
      { priority: 'urgent', created: 1, solved: 0 },
      { priority: 'high', created: 2, solved: 2 },
      { priority: 'medium', created: 1, solved: 2 },
      { priority: 'low', created: 1, solved: 0 },
    ]);
    expect(report.byCategory).toEqual([
      { category: null, created: 4, solved: 3 },
      { category: { id: categoryId, name: 'Refunds' }, created: 1, solved: 1 },
    ]);

    // The 7th and the 14th are Mondays, and the first week starts before the period.
    const weeks = await read<TicketsReport>(owner, `tickets?${WEEK}&interval=week`);
    expect(weeks.trend).toEqual([
      { date: '2026-12-07', created: 3, solved: 3 },
      { date: '2026-12-14', created: 2, solved: 1 },
    ]);
    const months = await read<TicketsReport>(owner, `tickets?${WEEK}&interval=month`);
    expect(months.trend).toEqual([{ date: '2026-12-01', created: 5, solved: 4 }]);
  });

  it('gives each agent their part, and the parts add up', async () => {
    const { owner, meera, ravi, billing } = await openOffice();
    const { rows } = await read<AgentsReport>(owner, `agents?${WEEK}`);
    expect(rows.map(({ agent }) => agent?.name ?? null)).toEqual(['Meera', 'Ravi', null]);
    expect(rows[0]).toMatchObject({
      agent: { id: meera.id },
      figures: {
        created: 2,
        firstResponse: { count: 2, averageMinutes: 15 },
        sla: { first_response: { met: 2, breached: 0 }, resolution: { met: 1, breached: 1 } },
        solved: { count: 3, averageMinutes: 200, medianMinutes: 200 },
        ratings: { count: 3, positive: 3 },
      },
    });
    expect(rows[1]).toMatchObject({
      agent: { id: ravi.id },
      figures: { created: 2, solved: { count: 1 }, ratings: { count: 1, positive: 0, average: 2 } },
    });
    expect(rows[2]?.figures).toMatchObject({ created: 1, solved: { count: 0 } });
    const total = (pick: (row: AgentsReport['rows'][number]) => number) =>
      rows.reduce((sum, row) => sum + pick(row), 0);
    expect(total((row) => row.figures.created)).toBe(5);
    expect(total((row) => row.figures.solved.count)).toBe(4);

    // Ravi is not in Billing, but solved a ticket there.
    const inBilling = await read<AgentsReport>(owner, `agents?${WEEK}&teamId=${billing.id}`);
    expect(inBilling.rows.map(({ agent, figures }) => [agent?.name, figures.created])).toEqual([
      ['Meera', 2],
      ['Ravi', 1],
    ]);
  });

  it('gives each team its part', async () => {
    const { owner, billing, general } = await openOffice();
    const { rows } = await read<TeamsReport>(owner, `teams?${WEEK}`);
    expect(rows).toMatchObject([
      {
        team: { id: billing.id, name: 'Billing' },
        archived: false,
        figures: { created: 3, solved: { count: 4 }, ratings: { count: 4 } },
      },
      { team: { id: general }, figures: { created: 2, solved: { count: 0 } } },
    ]);
  });

  it('gives the promises by priority', async () => {
    const { owner } = await openOffice();
    const report = await read<SlaReport>(owner, `sla?${WEEK}`);
    expect(report.total).toEqual({
      first_response: { met: 3, breached: 2 },
      resolution: { met: 2, breached: 1 },
    });
    expect(
      report.byPriority.map(({ priority, sla }) => [
        priority,
        sla.first_response.met,
        sla.first_response.breached,
        sla.resolution.met,
        sla.resolution.breached,
      ]),
    ).toEqual([
      ['urgent', 0, 1, 0, 0],
      ['high', 2, 0, 1, 1],
      ['medium', 0, 1, 1, 0],
      ['low', 1, 0, 0, 0],
    ]);
  });

  it('gives the ratings and the latest comments, without those of deleted tickets', async () => {
    const { owner, ravi, meera } = await openOffice();
    const report = await read<CsatReport>(owner, `csat?${WEEK}`);
    expect(report.scores).toEqual({ 1: 0, 2: 1, 3: 0, 4: 1, 5: 2 });
    expect(report.total).toEqual({ count: 4, positive: 3, average: 4 });
    expect(report.trend.filter(({ count }) => count > 0)).toEqual([
      { date: '2026-12-10', count: 1, positive: 1 },
      { date: '2026-12-12', count: 1, positive: 1 },
      { date: '2026-12-14', count: 1, positive: 0 },
      { date: '2026-12-16', count: 1, positive: 1 },
    ]);
    expect(report.comments).toMatchObject([
      { score: 2, comment: 'Too slow', agent: { id: ravi.id } },
      { score: 5, comment: 'Quick!', agent: { id: meera.id } },
    ]);
  });

  it('can be limited to one team', async () => {
    const { owner, billing } = await openOffice();
    const { current } = await read<ComparedReport>(owner, `overview?${WEEK}&teamId=${billing.id}`);
    expect(current).toMatchObject({ created: 3, solved: { count: 4 }, ratings: { count: 4 } });
  });

  it('is empty for a workspace without tickets', async () => {
    const { owner } = await t.createWorld();
    const { current } = await read<ComparedReport>(owner, `overview?${WEEK}`);
    expect(current).toMatchObject({
      created: 0,
      firstResponse: { count: 0, averageMinutes: null, medianMinutes: null },
      ratings: { count: 0, average: null },
    });
    expect((await read<AgentsReport>(owner, `agents?${WEEK}`)).rows).toEqual([]);
    expect((await read<CsatReport>(owner, `csat?${WEEK}`)).comments).toEqual([]);
  });
});

describe('credit', () => {
  it('for a solved ticket stays with who solved it, also after they left', async () => {
    const world = await t.createWorld();
    const team = world.workspace.defaultTeamId;
    const old = await t.join(world, 'agent', { name: 'Old Hand' });
    const next = await t.join(world, 'agent', { name: 'Next' });
    const solved = { at: noon(10), minutes: 5, agent: old.id };
    await store(world.org, [{ created: noon(10), team, agent: next.id, solved }]);
    await t.as(world.owner).delete(`/workspaces/${world.org}/members/${old.id}`).expect(204);
    const { rows } = await read<AgentsReport>(world.owner, `agents?${WEEK}`);
    expect(
      rows.map(({ agent, figures }) => [agent?.name, figures.created, figures.solved.count]),
    ).toEqual([
      ['Old Hand', 0, 1],
      ['Next', 1, 0],
    ]);
  });

  it('for a team stays after it was archived', async () => {
    const world = await t.createWorld();
    const team = await t.createTeam(world, 'Night shift');
    await store(world.org, [
      { created: noon(1), team: team.id, solved: { at: noon(10), minutes: 5 } },
    ]);
    const { defaultTeamId } = world.workspace;
    const body = { moveTicketsToTeamId: defaultTeamId };
    await t.as(world.owner).post(`/teams/${team.id}/archive`, body).expect(200);
    const named = async (range: string) =>
      (await read<TeamsReport>(world.owner, `teams?${range}`)).rows.map((row) => [
        row.team.name,
        row.archived,
      ]);
    expect(await named(WEEK)).toEqual([
      ['Night shift', true],
      ['General', false],
    ]);
    // Without any figures it is only in the way.
    expect(await named('from=2026-11-01&to=2026-11-02')).toEqual([['General', false]]);
  });
});

describe('days', () => {
  it('start and end at midnight in the workspace', async () => {
    const { owner, org, workspace } = await t.createWorld();
    const team = workspace.defaultTeamId;
    // Midnight in Kolkata is 18:30 in UTC.
    await store(org, [
      { created: new Date('2026-12-09T18:29:59.999Z'), team },
      { created: new Date('2026-12-09T18:30:00.000Z'), team },
      { created: new Date('2026-12-10T18:29:59.999Z'), team },
      { created: new Date('2026-12-10T18:30:00.000Z'), team },
    ]);
    const { trend } = await read<TicketsReport>(owner, 'tickets?from=2026-12-10&to=2026-12-10');
    expect(trend).toEqual([{ date: '2026-12-10', created: 2, solved: 0 }]);

    // The same moments are other days in New York, and nothing old is shown.
    const settings = { timezone: 'America/New_York' };
    await t.as(owner).patch(`/workspaces/${org}`, settings).expect(200);
    const after = await read<TicketsReport>(owner, 'tickets?from=2026-12-09&to=2026-12-10');
    expect(after.trend.map(({ created }) => created)).toEqual([2, 2]);
  });

  it('are complete when the clocks change', async () => {
    const { owner, org, workspace } = await t.createWorld();
    await t.as(owner).patch(`/workspaces/${org}`, { timezone: 'Europe/Berlin' }).expect(200);
    const team = workspace.defaultTeamId;
    // On 25 October 2026 Berlin has 25 hours: from 22:00 UTC the day before to 23:00 UTC.
    await store(org, [
      { created: new Date('2026-10-24T22:00:00Z'), team },
      { created: new Date('2026-10-25T22:59:00Z'), team },
      { created: new Date('2026-10-25T23:00:00Z'), team },
    ]);
    const { trend } = await read<TicketsReport>(owner, 'tickets?from=2026-10-25&to=2026-10-26');
    expect(trend.map(({ date, created }) => [date, created])).toEqual([
      ['2026-10-25', 2],
      ['2026-10-26', 1],
    ]);
  });

  it.each([
    ['', 'from'],
    ['from=2026-12-10', 'to'],
    ['from=2026-12-10&to=2026-12-09', 'to'],
    ['from=2026-02-30&to=2026-03-01', 'from'],
    ['from=2025-12-10&to=2026-12-11', 'to'],
    ['from=2026-12-10T00:00:00Z&to=2026-12-11', 'from'],
    [`${WEEK}&teamId=all`, 'teamId'],
    [`${WEEK}&organizationId=${NO_ID}`, ''],
    [`${WEEK}&teamId[$ne]=${NO_ID}`, ''],
  ])('"%s" is refused', async (query, path) => {
    const { owner } = await t.createWorld();
    const response = await t.as(owner).get(`/analytics/overview?${query}`).expect(422);
    const { details } = (response.body as { error: { details: { path: string }[] } }).error;
    expect(details.map((detail) => detail.path)).toContain(path);
  });

  it('can be 366, which a chart shows as months', async () => {
    const { owner } = await t.createWorld();
    const report = await read<TicketsReport>(owner, 'tickets?from=2025-12-10&to=2026-12-10');
    expect(report.interval).toBe('month');
    expect(report.trend).toHaveLength(13);
  });
});

describe('who sees which report', () => {
  const ORG_REPORTS = ['overview', 'tickets', 'agents', 'sla', 'csat'];

  it('agents see their own numbers only', async () => {
    const { owner, meera, ravi } = await openOffice();
    for (const name of ORG_REPORTS) {
      const response = await t.as(meera).get(`/analytics/${name}?${WEEK}`).expect(403);
      expect(codeOf(response)).toBe('FORBIDDEN');
    }
    expect((await read<TeamsReport>(meera, `teams?${WEEK}`)).rows).toEqual([]);
    const numbers = async (person: Person) => {
      const { current } = await read<ComparedReport>(person, `me?${WEEK}`);
      return [current.created, current.solved.count, current.ratings.count];
    };
    expect(await numbers(meera)).toEqual([2, 3, 3]);
    expect(await numbers(ravi)).toEqual([2, 1, 1]);
    expect(await numbers(owner)).toEqual([0, 0, 0]);
  });

  it('team leads also see the teams that they lead, until they no longer do', async () => {
    const { owner, meera, billing, general } = await openOffice();
    const lead = (leadMembershipId: string | null) =>
      t.as(owner).patch(`/teams/${billing.id}`, { leadMembershipId }).expect(200);
    await lead(meera.id);
    const { rows } = await read<TeamsReport>(meera, `teams?${WEEK}`);
    expect(rows.map(({ team }) => team.name)).toEqual(['Billing']);
    expect(rows[0]?.figures.solved.count).toBe(4);
    await read(meera, `teams?${WEEK}&teamId=${billing.id}`);
    await t.as(meera).get(`/analytics/teams?${WEEK}&teamId=${general}`).expect(403);
    await t.as(meera).get(`/analytics/teams?${WEEK}&teamId=${NO_ID}`).expect(404);
    await t.as(meera).get(`/analytics/overview?${WEEK}&teamId=${billing.id}`).expect(403);

    await lead(null);
    // At once, although the earlier answer is still in the cache.
    expect((await read<TeamsReport>(meera, `teams?${WEEK}`)).rows).toEqual([]);
  });

  it('admins see everything', async () => {
    const office = await openOffice();
    const admin = await t.join(office, 'admin');
    for (const name of [...ORG_REPORTS, 'teams', 'me']) await read(admin, `${name}?${WEEK}`);
  });

  it('two organizations with the same question get different answers from the cache', async () => {
    const { owner } = await openOffice();
    const other = await t.createWorld('Beta', 'beta');
    expect((await read<ComparedReport>(owner, `overview?${WEEK}`)).current.created).toBe(5);
    expect((await read<ComparedReport>(other.owner, `overview?${WEEK}`)).current.created).toBe(0);
  });
});

describe('the cache', () => {
  it('answers for a minute, and each question on its own', async () => {
    const { owner, org, workspace } = await t.createWorld();
    const row = { created: noon(10), team: workspace.defaultTeamId };
    const count = async (query = WEEK) =>
      (await read<ComparedReport>(owner, `overview?${query}`)).current.created;
    expect(await count()).toBe(0);
    await store(org, [row]);
    expect(await count()).toBe(0);
    expect(await count('from=2026-12-10&to=2026-12-15')).toBe(1);
    const { redis } = t.dependencies();
    const [key] = await redis.keys(`report:${org}:*`);
    expect(await redis.ttl(key!)).toBeLessThanOrEqual(60);
    await redis.flushdb();
    expect(await count()).toBe(1);
  });
});

describe('from the first message to the report', () => {
  it('counts what people really did', async () => {
    const world = await t.createWorld();
    const { owner } = world;
    const agent = await t.join(world, 'agent', { name: 'Meera' });
    await h.usePolicy(owner);
    const start = new Date('2030-03-04T06:30:00Z');
    travelTo(start);
    // The tokens are from today, so this test signs in again in that year.
    const [boss, meera] = [await t.login(owner.email), await t.login(agent.email)];
    const customer = await h.createCustomer(boss);
    const open = () => h.createTicket(boss, { customerId: customer.id, assignedAgentId: agent.id });
    const [first, second] = [await open(), await open()];

    travelTo(new Date(start.getTime() + 10 * MINUTE));
    await h.post(meera, first.id, 'We are on it.');
    await h.post(meera, second.id, 'Only for us', 'internal_note');
    // The first reply was due after 60 minutes.
    travelTo(new Date(start.getTime() + 70 * MINUTE));
    const [bossLater, meeraLater] = [await t.login(owner.email), await t.login(agent.email)];
    await h.post(meeraLater, second.id, 'Sorry for the wait.');
    expect((await h.change(meeraLater, first.id, '/status', { status: 'resolved' })).status).toBe(
      200,
    );
    const portal = t.as(await h.signInCustomer(world.org, customer.id));
    await portal.post(`/portal/acme/tickets/${first.id}/rating`, { score: 5 }).expect(201);

    const range = 'from=2030-03-04&to=2030-03-04';
    const { current } = await read<ComparedReport>(bossLater, `overview?${range}`);
    expect(current).toEqual({
      created: 2,
      byStatus: { open: 1, in_progress: 0, pending: 0, resolved: 1, closed: 0 },
      firstResponse: { count: 2, averageMinutes: 40, medianMinutes: 10 },
      sla: { first_response: { met: 1, breached: 1 }, resolution: { met: 1, breached: 0 } },
      solved: { count: 1, averageMinutes: 70, medianMinutes: 70 },
      ratings: { count: 1, positive: 1, average: 5 },
    });

    // A reopened ticket is no longer solved.
    expect((await h.change(meeraLater, first.id, '/status', { status: 'open' })).status).toBe(200);
    await t.dependencies().redis.flushdb();
    const after = await read<ComparedReport>(meeraLater, `me?${range}`);
    expect(after.current).toMatchObject({
      created: 2,
      solved: { count: 0 },
      sla: { resolution: { met: 0, breached: 0 } },
    });
  });
});
