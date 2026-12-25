import {
  allowedTransitions,
  TICKET_STATUSES,
  TICKET_TRANSITIONS,
  type ApiCursorPage,
  type ApiPage,
  type BulkTicketResult,
  type TicketActivity,
  type TicketCounts,
  type TicketDetail,
  type TicketStatus,
  type TicketSummary,
} from '@deskora/shared';
import mongoose from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import {
  codeOf,
  dataOf,
  DAY,
  NO_ID,
  travel,
  useHarness,
  type Person,
  type World,
} from './support/harness';
import { ticketHelpers } from './support/tickets';

const t = useHarness();
const h = ticketHelpers(t);

const text = { subject: 'Cannot sign in', description: 'The page stays empty.' };
const someone = { name: 'Ravi Kumar', email: 'ravi@example.com' };
const statuses = (responses: { status: number }[]) => responses.map(({ status }) => status).sort();
const list = async (person: Person, query = '') =>
  (await t.as(person).get(`/tickets${query}`).expect(200)).body as ApiPage<TicketSummary>;
const subjects = async (person: Person, query = '') =>
  (await list(person, query)).data.map((ticket) => ticket.subject);
const removeMember = ({ org, owner }: World, { id }: Person) =>
  t.as(owner).delete(`/workspaces/${org}/members/${id}`).expect(204);

/** A workspace with a team, its agent, and an agent who is only in the default team. */
async function createDesk() {
  const world = await t.createWorld();
  const agent = await t.join(world, 'agent', { name: 'Billing Agent' });
  const outsider = await t.join(world, 'agent', { name: 'General Agent' });
  const team = await t.createTeam(world, 'Billing', [agent.id]);
  // Take the agent out of the default team, so they are in Billing only.
  await t
    .as(world.owner)
    .patch(`/workspaces/${world.org}/members/${agent.id}`, { teamIds: [team.id] })
    .expect(200);
  return {
    world,
    owner: world.owner,
    agent,
    outsider,
    team,
    general: world.workspace.defaultTeamId,
  };
}

describe('creating a ticket', () => {
  it('fills in number, team, priority and history', async () => {
    const { owner, general } = await createDesk();
    const ticket = await h.createTicket(owner, { customer: someone });
    expect(ticket).toMatchObject({
      number: 1001,
      status: 'open',
      priority: 'medium',
      team: { id: general, name: 'General' },
      assignee: null,
      category: null,
      tags: [],
      customer: { ...someone, company: null },
      channel: 'staff',
      version: 1,
      allowedTransitions: ['pending', 'resolved'],
    });
    expect((await h.createTicket(owner)).number).toBe(1002);
    expect(await h.activityOf(owner, ticket.id)).toMatchObject([
      { type: 'created', actor: { kind: 'staff', id: owner.id, name: 'Acme Owner' }, changes: [] },
    ]);
  });

  it('takes the team from the ticket, then the category, then the workspace', async () => {
    const { owner, agent, team, general } = await createDesk();
    const category = await h.createCategory(owner, 'Refunds', team.id);
    const byCategory = await h.createTicket(owner, { categoryId: category.id });
    expect(byCategory.team.id).toBe(team.id);
    const byHand = { categoryId: category.id, assignedTeamId: general };
    expect((await h.createTicket(owner, byHand)).team.id).toBe(general);
    const assigned = { categoryId: category.id, assignedAgentId: agent.id };
    expect((await h.createTicket(owner, assigned)).assignee).toEqual({
      id: agent.id,
      name: 'Billing Agent',
    });
  });

  it('links a known email without changing that customer', async () => {
    const { owner } = await t.createWorld();
    const customer = await h.createCustomer(owner, 'Real Name', someone.email);
    const typed = { name: 'Typo', email: 'RAVI@example.com' };
    const ticket = await h.createTicket(owner, { customer: typed });
    expect(ticket.customer).toMatchObject({ id: customer.id, name: 'Real Name' });
  });

  it('gives every ticket its own number, and a new customer one record, at the same time', async () => {
    const { owner } = await t.createWorld();
    const created = await Promise.all(
      Array.from({ length: 8 }, () => h.createTicket(owner, { customer: someone })),
    );
    const numbers = created.map((ticket) => ticket.number).sort();
    expect(numbers).toEqual([1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008]);
    expect(new Set(created.map((ticket) => ticket.customer.id)).size).toBe(1);
  });

  it('refuses wrong input and references', async () => {
    const { owner, agent, outsider, team } = await createDesk();
    const valid = { ...text, customer: someone };
    const wrong: object[] = [
      { ...valid, subject: 'ab' },
      { ...valid, description: ' ' },
      { ...valid, priority: 'huge' },
      { ...valid, status: 'closed' },
      { ...valid, number: 1 },
      { ...valid, customerId: NO_ID },
      text,
      { ...text, customerId: NO_ID },
      { ...valid, categoryId: NO_ID },
      { ...valid, tagIds: [NO_ID] },
      { ...valid, assignedTeamId: NO_ID },
      { ...valid, tagIds: Array.from({ length: 11 }, (_, i) => `${i}`.padStart(24, 'a')) },
    ];
    for (const body of wrong) await t.as(owner).post('/tickets', body).expect(422);
    // The default team is used here, and the agent is not in it.
    for (const assignedAgentId of [agent.id, NO_ID]) {
      const refused = await t
        .as(owner)
        .post('/tickets', { ...valid, assignedAgentId })
        .expect(409);
      expect(codeOf(refused)).toBe('INVALID_ASSIGNEE');
    }
    const other = { ...valid, assignedTeamId: team.id, assignedAgentId: outsider.id };
    await t.as(owner).post('/tickets', other).expect(409);
    // Nothing stays behind, not even the new customer.
    expect((await list(owner)).meta.total).toBe(0);
    expect(await mongoose.models.Customer!.collection.countDocuments()).toBe(0);
  });
});

describe('agents', () => {
  it('see tickets of their teams and their own, and get 404 for others', async () => {
    const { owner, agent, outsider, team } = await createDesk();
    const billing = await h.createTicket(owner, { subject: 'Billing', assignedTeamId: team.id });
    const general = await h.createTicket(owner, { subject: 'General' });
    expect(await subjects(agent)).toEqual(['Billing']);
    expect(await subjects(outsider)).toEqual(['General']);
    expect(await subjects(owner)).toHaveLength(2);

    const path = `/tickets/${general.id}`;
    const requests = [
      t.as(agent).get(path),
      t.as(agent).get(`${path}/activity`),
      t.as(agent).patch(path, { version: 1, subject: 'Changed' }),
      t.as(agent).patch(`${path}/assign`, { version: 1, assignedAgentId: agent.id }),
      t.as(agent).patch(`${path}/status`, { version: 1, status: 'resolved' }),
    ];
    for (const response of await Promise.all(requests)) expect(response.status).toBe(404);
    // A filter cannot widen the scope, and neither can a search.
    expect(await subjects(agent, `?assignedTeamId=${general.team.id}`)).toEqual([]);
    expect(await subjects(agent, '?q=General')).toEqual([]);
    expect(await subjects(agent, `?q=%23${general.number}`)).toEqual([]);
    expect((await h.getTicket(agent, billing.id)).id).toBe(billing.id);
  });

  it('may pass a ticket to another team, and then no longer see it', async () => {
    const { owner, agent, team, general } = await createDesk();
    const ticket = await h.createTicket(owner, { assignedTeamId: team.id });
    const moved = await h.change(agent, ticket.id, '/assign', { assignedTeamId: general });
    expect(moved.status).toBe(200);
    expect(dataOf<TicketDetail>(moved).team.id).toBe(general);
    await t.as(agent).get(`/tickets/${ticket.id}`).expect(404);
  });

  it('cannot delete, restore or list deleted tickets, also not in bulk', async () => {
    const { owner, agent, team } = await createDesk();
    const { id } = await h.createTicket(owner, { assignedTeamId: team.id });
    await t.as(agent).delete(`/tickets/${id}`).expect(403);
    await t.as(agent).post(`/tickets/${id}/restore`).expect(403);
    await t.as(agent).get('/tickets?deleted=true').expect(403);
    const body = { ticketIds: [id], action: { type: 'delete' } };
    await t.as(agent).post('/tickets/bulk', body).expect(403);
    await h.getTicket(owner, id);
  });
});

describe('assigning', () => {
  it('lets exactly one of two agents claim a ticket', async () => {
    const world = await t.createWorld();
    const agents = [await t.join(world, 'agent'), await t.join(world, 'agent')];
    const ticket = await h.createTicket(world.owner);
    const path = `/tickets/${ticket.id}/assign`;
    const responses = await Promise.all(
      agents.map((agent) => t.as(agent).patch(path, { version: 1, assignedAgentId: agent.id })),
    );
    expect(statuses(responses)).toEqual([200, 409]);
    expect(codeOf(responses.find(({ status }) => status === 409)!)).toBe('VERSION_CONFLICT');
    expect(await h.activityOf(world.owner, ticket.id)).toHaveLength(2);
  });

  it('accepts active members of the team, owners and admins, and nobody else', async () => {
    const { world, owner, agent, outsider, team } = await createDesk();
    const admin = await t.join(world, 'admin');
    const ticket = await h.createTicket(owner, { assignedTeamId: team.id });
    for (const { id } of [agent, admin, owner]) {
      const response = await h.change(owner, ticket.id, '/assign', { assignedAgentId: id });
      expect(dataOf<TicketDetail>(response).assignee?.id).toBe(id);
    }
    await t
      .as(owner)
      .patch(`/workspaces/${world.org}/members/${admin.id}`, { status: 'suspended' })
      .expect(200);
    for (const id of [outsider.id, admin.id, NO_ID]) {
      const response = await h.change(owner, ticket.id, '/assign', { assignedAgentId: id });
      expect(codeOf(response)).toBe('INVALID_ASSIGNEE');
    }
    expect((await h.getTicket(owner, ticket.id)).assignee?.id).toBe(owner.id);
  });

  it('keeps the agent on a transfer only if they work in the new team', async () => {
    const { owner, agent, team, general } = await createDesk();
    const fields = { assignedTeamId: team.id, assignedAgentId: agent.id };
    const ticket = await h.createTicket(owner, fields);
    await h.change(owner, ticket.id, '/status', { status: 'in_progress' });
    const moved = await h.change(owner, ticket.id, '/assign', { assignedTeamId: general });
    // Nobody works on it now, so it cannot stay In Progress.
    expect(dataOf<TicketDetail>(moved)).toMatchObject({ assignee: null, status: 'open' });
    const [latest] = await h.activityOf(owner, ticket.id);
    expect(latest).toMatchObject({
      type: 'transferred',
      changes: [
        { field: 'assignedTeamId', from: team.id, to: general },
        { field: 'assignedAgentId', from: agent.id, to: null },
        { field: 'status', from: 'in_progress', to: 'open' },
      ],
    });

    await h.change(owner, ticket.id, '/assign', { assignedAgentId: owner.id });
    const back = await h.change(owner, ticket.id, '/assign', { assignedTeamId: team.id });
    expect(dataOf<TicketDetail>(back).assignee?.id).toBe(owner.id);
  });

  it('changes nothing if the assignment is the same', async () => {
    const { owner, team } = await createDesk();
    const ticket = await h.createTicket(owner, { assignedTeamId: team.id });
    const same = await h.change(owner, ticket.id, '/assign', { assignedTeamId: team.id });
    expect(dataOf<TicketDetail>(same).version).toBe(1);
    expect(await h.activityOf(owner, ticket.id)).toHaveLength(1);
    expect((await h.change(owner, ticket.id, '/assign', {})).status).toBe(422);
  });
});

describe('the lifecycle', () => {
  /** The shortest way to each status. */
  const PATHS: Record<TicketStatus, TicketStatus[]> = {
    open: [],
    in_progress: ['in_progress'],
    pending: ['pending'],
    resolved: ['resolved'],
    closed: ['resolved', 'closed'],
  };

  it.each(TICKET_STATUSES)('from %s allows exactly the documented steps', async (from) => {
    const { owner } = await t.createWorld();
    for (const to of TICKET_STATUSES) {
      const ticket = await h.createTicket(owner, { assignedAgentId: owner.id });
      for (const status of PATHS[from]) {
        expect((await h.change(owner, ticket.id, '/status', { status })).status).toBe(200);
      }
      const response = await h.change(owner, ticket.id, '/status', { status: to });
      if (TICKET_TRANSITIONS[from].includes(to)) {
        expect(dataOf<TicketDetail>(response)).toMatchObject({
          status: to,
          allowedTransitions: allowedTransitions(to, true),
        });
      } else {
        expect(`${from} to ${to}: ${codeOf(response)}`).toBe(
          `${from} to ${to}: INVALID_TRANSITION`,
        );
      }
    }
  });

  it('needs an agent before work starts', async () => {
    const { owner } = await t.createWorld();
    const ticket = await h.createTicket(owner);
    const refused = await h.change(owner, ticket.id, '/status', { status: 'in_progress' });
    expect(refused.status).toBe(409);
    expect(codeOf(refused)).toBe('ASSIGNEE_REQUIRED');
  });

  it('records who resolved a ticket and when it will close, and clears that on reopening', async () => {
    const { world, owner, agent, team } = await createDesk();
    await t
      .as(owner)
      .patch(`/workspaces/${world.org}`, { settings: { autoCloseDays: 3 } })
      .expect(200);
    const fields = { assignedTeamId: team.id, assignedAgentId: agent.id };
    const { id } = await h.createTicket(owner, fields);
    travel(2 * 60_000);
    const resolved = await h.change(owner, id, '/status', { status: 'resolved' });
    expect(dataOf<TicketDetail>(resolved).resolvedAt).toEqual(expect.any(String));
    const saved = await h.stored(id);
    expect(String(saved.resolvedAgentId)).toBe(agent.id);
    expect(String(saved.resolvedTeamId)).toBe(team.id);
    expect(saved.metrics).toEqual({ firstResponseMinutes: null, resolutionMinutes: 2 });
    const closes = (saved.autoCloseAt as Date).getTime() - (saved.resolvedAt as Date).getTime();
    expect(closes).toBe(3 * DAY);

    const reopened = await h.change(owner, id, '/status', { status: 'open' });
    expect(dataOf<TicketDetail>(reopened)).toMatchObject({
      resolvedAt: null,
      reopenCount: 1,
      assignee: { id: agent.id },
    });
    expect(await h.stored(id)).toMatchObject({
      autoCloseAt: null,
      metrics: { resolutionMinutes: null },
    });
    expect((await h.activityOf(owner, id))[0]?.type).toBe('reopened');
  });

  it('makes a closed ticket final', async () => {
    const { owner } = await t.createWorld();
    const { id } = await h.createTicket(owner);
    await h.change(owner, id, '/status', { status: 'resolved' });
    const closed = await h.change(owner, id, '/status', { status: 'closed' });
    expect(dataOf<TicketDetail>(closed)).toMatchObject({
      closedAt: expect.any(String) as string,
      allowedTransitions: [],
    });
    expect(codeOf(await h.change(owner, id, '', { subject: 'New' }))).toBe('TICKET_CLOSED');
    const assign = await h.change(owner, id, '/assign', { assignedAgentId: owner.id });
    expect(codeOf(assign)).toBe('TICKET_CLOSED');
  });

  it('sends a reopened ticket to the default team if its team and agent are gone', async () => {
    const { world, owner, agent, team, general } = await createDesk();
    const fields = { assignedTeamId: team.id, assignedAgentId: agent.id };
    const { id } = await h.createTicket(owner, fields);
    await h.change(owner, id, '/status', { status: 'resolved' });
    await removeMember(world, agent);
    const heir = { moveTicketsToTeamId: general };
    await t.as(owner).post(`/teams/${team.id}/archive`, heir).expect(200);
    // A resolved ticket keeps its history: who solved it, in which team.
    expect(await h.getTicket(owner, id)).toMatchObject({
      team: { name: 'Billing' },
      assignee: { name: 'Billing Agent' },
    });
    const reopened = await h.change(owner, id, '/status', { status: 'open' });
    expect(dataOf<TicketDetail>(reopened)).toMatchObject({ team: { id: general }, assignee: null });
  });
});

describe('editing', () => {
  it('saves changes, raises the version and writes history', async () => {
    const { owner } = await t.createWorld();
    const category = await h.createCategory(owner, 'Refunds');
    const tag = await h.createTag(owner, 'VIP');
    const ticket = await h.createTicket(owner);
    const changes = {
      subject: 'New subject',
      description: 'New secret description',
      priority: 'urgent',
      categoryId: category.id,
      tagIds: [tag.id],
    };
    const edited = dataOf<TicketDetail>(await h.change(owner, ticket.id, '', changes));
    expect(edited).toMatchObject({
      subject: 'New subject',
      description: 'New secret description',
      priority: 'urgent',
      category: { id: category.id },
      tags: [{ name: 'VIP' }],
      version: 2,
    });
    const activity = await h.activityOf(owner, ticket.id);
    expect(activity.map((entry) => entry.type).sort()).toEqual([
      'category_changed',
      'created',
      'details_edited',
      'priority_changed',
      'tags_changed',
    ]);
    expect(JSON.stringify(activity)).not.toContain('secret');

    // The same values again are not a change.
    const again = dataOf<TicketDetail>(await h.change(owner, ticket.id, '', changes));
    expect(again.version).toBe(2);
    const cleared = await h.change(owner, ticket.id, '', { categoryId: null, tagIds: [] });
    expect(dataOf<TicketDetail>(cleared)).toMatchObject({ category: null, tags: [] });
  });

  it('refuses an old version, and saves one of two edits at the same moment', async () => {
    const { owner } = await t.createWorld();
    const { id } = await h.createTicket(owner);
    const edit = (version: number, subject: string) =>
      t.as(owner).patch(`/tickets/${id}`, { version, subject });
    const responses = await Promise.all([edit(1, 'First edit'), edit(1, 'Second edit')]);
    expect(statuses(responses)).toEqual([200, 409]);
    expect(codeOf(await edit(1, 'Too late').expect(409))).toBe('VERSION_CONFLICT');
    await edit(2, 'In time').expect(200);
    await t.as(owner).patch(`/tickets/${id}`, { subject: 'No version' }).expect(422);
    await t.as(owner).patch(`/tickets/${id}`, { version: 3 }).expect(422);
  });
});

describe('the list', () => {
  it('filters', async () => {
    const { owner, agent, team } = await createDesk();
    const tag = await h.createTag(owner, 'VIP');
    const category = await h.createCategory(owner, 'Refunds');
    const customer = await h.createCustomer(owner);
    await h.createTicket(owner, {
      subject: 'One',
      priority: 'high',
      customerId: customer.id,
      tagIds: [tag.id],
      categoryId: category.id,
    });
    await h.createTicket(owner, { subject: 'Two', assignedAgentId: owner.id });
    const three = await h.createTicket(owner, {
      subject: 'Three',
      priority: 'low',
      assignedTeamId: team.id,
      assignedAgentId: agent.id,
    });
    await h.change(owner, three.id, '/status', { status: 'pending' });
    const tomorrow = encodeURIComponent(new Date(Date.now() + DAY).toISOString());
    const expected: Record<string, string[]> = {
      'status=open': ['One', 'Two'],
      'status=pending,resolved': ['Three'],
      'priority=low,high': ['One', 'Three'],
      'assignedAgentId=me': ['Two'],
      'assignedAgentId=unassigned': ['One'],
      [`assignedAgentId=${agent.id}`]: ['Three'],
      [`assignedTeamId=${team.id}`]: ['Three'],
      [`categoryId=${category.id}`]: ['One'],
      [`tagId=${tag.id}`]: ['One'],
      [`customerId=${customer.id}`]: ['One'],
      [`createdFrom=${tomorrow}`]: [],
      [`createdTo=${tomorrow}`]: ['One', 'Two', 'Three'],
      'status=open&priority=high': ['One'],
    };
    for (const [query, found] of Object.entries(expected)) {
      expect(await subjects(owner, `?sort=createdAt&${query}`), query).toEqual(found);
    }
    for (const query of ['status=done', 'sort=subject', 'limit=101', 'q=a', 'status[$ne]=open']) {
      await t.as(owner).get(`/tickets?${query}`).expect(422);
    }
  });

  it('searches subject, description and number', async () => {
    const { owner } = await t.createWorld();
    await h.createTicket(owner, { subject: 'Invoice missing', description: 'Since Monday' });
    const second = await h.createTicket(owner, { subject: 'बिल नहीं मिला', description: 'Invoice' });
    expect(await subjects(owner, '?q=invoice')).toHaveLength(2);
    expect(await subjects(owner, '?q=monday')).toEqual(['Invoice missing']);
    expect(await subjects(owner, `?q=${encodeURIComponent('बिल')}`)).toEqual([second.subject]);
    expect(await subjects(owner, `?q=%23${second.number}`)).toEqual([second.subject]);
    expect(await subjects(owner, '?q=refund')).toEqual([]);
  });

  it('sorts by urgency and pages without repeating a ticket', async () => {
    const { owner } = await t.createWorld();
    for (const priority of ['high', 'low', 'urgent', 'medium']) {
      await h.createTicket(owner, { subject: priority, priority });
    }
    expect(await subjects(owner, '?sort=-priorityRank')).toEqual([
      'urgent',
      'high',
      'medium',
      'low',
    ]);
    const pages = [
      await list(owner, '?sort=priorityRank&limit=3'),
      await list(owner, '?sort=priorityRank&limit=3&page=2'),
    ];
    expect(pages.flatMap((page) => page.data.map((ticket) => ticket.subject))).toEqual([
      'low',
      'medium',
      'high',
      'urgent',
    ]);
    expect(pages[1]?.meta).toEqual({ page: 2, limit: 3, total: 4, totalPages: 2 });
    expect(pages[0]?.data[0]).not.toHaveProperty('description');
  });

  it('counts only what the caller may see', async () => {
    const { owner, agent, team } = await createDesk();
    await h.createTicket(owner, { assignedTeamId: team.id, assignedAgentId: agent.id });
    await h.createTicket(owner, { assignedTeamId: team.id });
    const done = await h.createTicket(owner);
    await h.change(owner, done.id, '/status', { status: 'resolved' });
    const counts = async (person: Person) =>
      dataOf<TicketCounts>(await t.as(person).get('/tickets/counts').expect(200));
    const none = { in_progress: 0, pending: 0, closed: 0 };
    expect(await counts(agent)).toEqual({
      mine: 1,
      unassigned: 1,
      overdue: 0,
      byStatus: { ...none, open: 2, resolved: 0 },
    });
    expect(await counts(owner)).toEqual({
      mine: 0,
      unassigned: 1,
      overdue: 0,
      byStatus: { ...none, open: 2, resolved: 1 },
    });
  });
});

describe('history', () => {
  it('is paged from the newest entry, and nothing repeats', async () => {
    const { owner } = await t.createWorld();
    const { id } = await h.createTicket(owner);
    for (const priority of ['low', 'high', 'urgent', 'low']) {
      await h.change(owner, id, '', { priority });
    }
    const found: string[] = [];
    let cursor: string | null = '';
    while (cursor !== null) {
      const query = `limit=2${cursor && `&cursor=${cursor}`}`;
      const response = await t.as(owner).get(`/tickets/${id}/activity?${query}`).expect(200);
      const page = response.body as ApiCursorPage<TicketActivity>;
      expect(page.meta.hasMore).toBe(page.meta.nextCursor !== null);
      found.push(...page.data.map((entry) => entry.id));
      cursor = page.meta.nextCursor;
    }
    expect(found).toEqual((await h.activityOf(owner, id)).map((entry) => entry.id));
    expect(new Set(found).size).toBe(5);
    await t.as(owner).get(`/tickets/${id}/activity?cursor=nonsense`).expect(422);
  });
});

describe('deleting', () => {
  it('hides a ticket everywhere until it is restored', async () => {
    const { owner } = await t.createWorld();
    const { id } = await h.createTicket(owner);
    const path = `/tickets/${id}`;
    expect(codeOf(await t.as(owner).post(`${path}/restore`).expect(409))).toBe('NOT_DELETED');
    await t.as(owner).delete(path).expect(204);
    await t.as(owner).delete(path).expect(404);
    await t.as(owner).get(path).expect(404);
    await t.as(owner).patch(path, { version: 2, subject: 'New' }).expect(404);
    expect((await list(owner)).data).toEqual([]);
    expect((await list(owner, '?deleted=true')).data).toMatchObject([
      { id, deletedAt: expect.any(String) as string },
    ]);

    const restored = await t.as(owner).post(`${path}/restore`).expect(200);
    expect(dataOf<TicketDetail>(restored)).toMatchObject({ status: 'open', deletedAt: null });
    expect((await h.activityOf(owner, id)).map((entry) => entry.type)).toEqual([
      'restored',
      'deleted',
      'created',
    ]);
    const audit = await mongoose.models.AuditLog!.collection.find({ action: /^ticket/ }).toArray();
    expect(audit.map((entry) => entry.action as string)).toEqual([
      'ticket.deleted',
      'ticket.restored',
    ]);
  });

  it('restores to the default team, open, if the team and agent are gone', async () => {
    const { world, owner, agent, team, general } = await createDesk();
    const fields = { assignedTeamId: team.id, assignedAgentId: agent.id };
    const { id } = await h.createTicket(owner, fields);
    await h.change(owner, id, '/status', { status: 'in_progress' });
    await t.as(owner).delete(`/tickets/${id}`).expect(204);
    await removeMember(world, agent);
    const heir = { moveTicketsToTeamId: general };
    await t.as(owner).post(`/teams/${team.id}/archive`, heir).expect(200);
    const restored = await t.as(owner).post(`/tickets/${id}/restore`).expect(200);
    expect(dataOf<TicketDetail>(restored)).toMatchObject({
      team: { id: general },
      assignee: null,
      status: 'open',
    });
  });
});

describe('bulk actions', () => {
  const bulk = (person: Person, ticketIds: string[], action: object) =>
    t.as(person).post('/tickets/bulk', { ticketIds, action });

  it('answer for each ticket, and one failure does not stop the others', async () => {
    const { owner } = await t.createWorld();
    const [first, closed, last] = [
      await h.createTicket(owner),
      await h.createTicket(owner),
      await h.createTicket(owner),
    ];
    await h.change(owner, closed.id, '/status', { status: 'resolved' });
    await h.change(owner, closed.id, '/status', { status: 'closed' });
    const ids = [first.id, closed.id, NO_ID, last.id];
    const response = await bulk(owner, ids, { type: 'priority', priority: 'urgent' }).expect(200);
    const results = dataOf<BulkTicketResult[]>(response);
    expect(results.map(({ id, error }) => [id, error?.code])).toEqual([
      [first.id, undefined],
      [closed.id, 'TICKET_CLOSED'],
      [NO_ID, 'NOT_FOUND'],
      [last.id, undefined],
    ]);
    expect((await h.getTicket(owner, last.id)).priority).toBe('urgent');
  });

  it('assign, change status, add tags and delete', async () => {
    const { owner, agent, team } = await createDesk();
    const old = await h.createTag(owner, 'Old');
    const extra = await h.createTag(owner, 'New');
    const { id } = await h.createTicket(owner, { tagIds: [old.id] });
    const assign = { type: 'assign', assignedTeamId: team.id, assignedAgentId: agent.id };
    await bulk(owner, [id], assign).expect(200);
    await bulk(owner, [id], { type: 'status', status: 'in_progress' }).expect(200);
    await bulk(owner, [id], { type: 'add_tags', tagIds: [extra.id] }).expect(200);
    const after = await h.getTicket(owner, id);
    expect(after).toMatchObject({ assignee: { id: agent.id }, status: 'in_progress' });
    expect(after.tags.map((tag) => tag.name)).toEqual(['Old', 'New']);
    await bulk(owner, [id], { type: 'delete' }).expect(200);
    await t.as(owner).get(`/tickets/${id}`).expect(404);
  });

  it('keep to the scope of an agent, and to the limits', async () => {
    const { owner, agent, team } = await createDesk();
    const mine = await h.createTicket(owner, { assignedTeamId: team.id });
    const hidden = await h.createTicket(owner);
    const status = { type: 'status', status: 'pending' };
    const response = await bulk(agent, [mine.id, hidden.id], status).expect(200);
    expect(dataOf<BulkTicketResult[]>(response).map(({ ok }) => ok)).toEqual([true, false]);
    expect((await h.getTicket(owner, hidden.id)).status).toBe('open');

    await bulk(owner, [], status).expect(422);
    const tooMany = Array.from({ length: 101 }, (_, i) => `${i}`.padStart(24, 'a'));
    await bulk(owner, tooMany, status).expect(422);
    await bulk(owner, [mine.id], { type: 'assign' }).expect(422);
    await bulk(owner, [mine.id], { type: 'explode' }).expect(422);
  });
});

describe('when people or teams go', () => {
  /** An In Progress ticket of the agent, and one they resolved. */
  async function createWork({ owner, agent, team }: Awaited<ReturnType<typeof createDesk>>) {
    const fields = { assignedTeamId: team.id, assignedAgentId: agent.id };
    const active = await h.createTicket(owner, fields);
    await h.change(owner, active.id, '/status', { status: 'in_progress' });
    const done = await h.createTicket(owner, fields);
    await h.change(owner, done.id, '/status', { status: 'resolved' });
    return { active, done };
  }

  type Desk = Awaited<ReturnType<typeof createDesk>>;
  const ways: Record<string, (desk: Desk) => Promise<unknown>> = {
    'is removed': ({ world, agent }) => removeMember(world, agent),
    leaves: ({ world, agent }) => t.as(agent).post(`/workspaces/${world.org}/leave`).expect(204),
    'is suspended': ({ world, owner, agent }) =>
      t
        .as(owner)
        .patch(`/workspaces/${world.org}/members/${agent.id}`, { status: 'suspended' })
        .expect(200),
    'moves to another team': ({ world, owner, agent, general }) =>
      t
        .as(owner)
        .patch(`/workspaces/${world.org}/members/${agent.id}`, { teamIds: [general] })
        .expect(200),
    'is taken out of the team': async ({ world, owner, agent, team, general }) => {
      const both = { teamIds: [team.id, general] };
      await t.as(owner).patch(`/workspaces/${world.org}/members/${agent.id}`, both).expect(200);
      await t.as(owner).put(`/teams/${team.id}/members`, { membershipIds: [] }).expect(200);
    },
  };

  it.each(Object.entries(ways))(
    'unassigns unresolved tickets when the agent %s',
    async (_name, leave) => {
      const desk = await createDesk();
      const { active, done } = await createWork(desk);
      await leave(desk);
      const after = await h.getTicket(desk.owner, active.id);
      expect(after).toMatchObject({
        assignee: null,
        status: 'open',
        team: { id: desk.team.id },
      });
      expect((await h.activityOf(desk.owner, active.id))[0]).toMatchObject({
        type: 'assigned',
        changes: [
          { field: 'assignedAgentId', from: desk.agent.id, to: null },
          { field: 'status', from: 'in_progress', to: 'open' },
        ],
      });
      expect((await h.getTicket(desk.owner, done.id)).assignee?.name).toBe('Billing Agent');
    },
  );

  it('keeps the tickets of an agent who joins one more team', async () => {
    const desk = await createDesk();
    const { active } = await createWork(desk);
    const { world, owner, agent, team, general } = desk;
    const both = { teamIds: [team.id, general] };
    await t.as(owner).patch(`/workspaces/${world.org}/members/${agent.id}`, both).expect(200);
    expect((await h.getTicket(owner, active.id)).assignee?.id).toBe(agent.id);
  });

  it('never leaves a ticket with someone who is removed at the same moment', async () => {
    const { world, owner, agent, team } = await createDesk();
    const ticket = await h.createTicket(owner, { assignedTeamId: team.id });
    const [assigned] = await Promise.all([
      t.as(owner).patch(`/tickets/${ticket.id}/assign`, { version: 1, assignedAgentId: agent.id }),
      removeMember(world, agent),
    ]);
    expect([200, 409]).toContain(assigned.status);
    expect((await h.getTicket(owner, ticket.id)).assignee).toBeNull();
  });

  it('moves unresolved tickets and categories of an archived team', async () => {
    const desk = await createDesk();
    const { owner, world, agent, team, general } = desk;
    const { active, done } = await createWork(desk);
    const kept = await h.createTicket(owner, {
      assignedTeamId: team.id,
      assignedAgentId: owner.id,
    });
    const category = await h.createCategory(owner, 'Refunds', team.id);
    const path = `/teams/${team.id}/archive`;
    await t.as(owner).post(path).expect(422);
    await t.as(owner).post(path, { moveTicketsToTeamId: team.id }).expect(422);
    await t.as(owner).post(path, { moveTicketsToTeamId: NO_ID }).expect(422);
    const heir = await t.createTeam(world, 'Payments');
    const both = { teamIds: [team.id, general] };
    await t.as(owner).patch(`/workspaces/${world.org}/members/${agent.id}`, both).expect(200);
    await t.as(owner).post(path, { moveTicketsToTeamId: heir.id }).expect(200);

    // The agent does not work in Payments, but the owner works everywhere.
    expect(await h.getTicket(owner, active.id)).toMatchObject({
      team: { name: 'Payments' },
      assignee: null,
      status: 'open',
    });
    expect(await h.getTicket(owner, kept.id)).toMatchObject({
      team: { name: 'Payments' },
      assignee: { id: owner.id },
    });
    expect((await h.getTicket(owner, done.id)).team.name).toBe('Billing');
    expect((await h.createTicket(owner, { categoryId: category.id })).team.id).toBe(heir.id);
  });
});

it('reports an unexpected failure of one ticket without details', async () => {
  const { owner } = await t.createWorld();
  const { id } = await h.createTicket(owner);
  const spy = vi.spyOn(mongoose.models.TicketActivity!, 'insertMany');
  spy.mockRejectedValueOnce(new Error('disk is on fire'));
  const action = { type: 'priority', priority: 'urgent' };
  const response = await t
    .as(owner)
    .post('/tickets/bulk', { ticketIds: [id], action })
    .expect(200);
  expect(dataOf<BulkTicketResult[]>(response)[0]?.error?.code).toBe('INTERNAL_ERROR');
  expect(response.text).not.toContain('fire');
  // The change and its history are one transaction, so neither was saved.
  expect((await h.getTicket(owner, id)).priority).toBe('medium');
  spy.mockRestore();
});
