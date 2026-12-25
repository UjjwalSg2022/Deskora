import type {
  Customer,
  PortalMessage,
  PortalNotification,
  PortalTicket,
  PortalTicketSummary,
  TicketRating,
  TicketSummary,
} from '@deskora/shared';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EmailMessage } from '../src/config/mailer';
import { subscribe, type WantedNotification } from '../src/events/domain-events';
import {
  deliver,
  sendEmail,
  type EmailRequest,
} from '../src/modules/notifications/notification-delivery.service';
import { closeResolved } from '../src/modules/tickets/ticket-jobs.service';
import {
  codeOf,
  dataOf,
  DAY,
  errorOf,
  NO_ID,
  travel,
  useHarness,
  type Person,
  type World,
} from './support/harness';
import { ticketHelpers } from './support/tickets';

const t = useHarness();
const h = ticketHelpers(t);

let world: World;
let owner: Person;
let agent: Person;
let customer: Customer;
let ravi: { accessToken: string };

let wanted: WantedNotification[] = [];
let requests: EmailRequest[] = [];
let stop: () => void;

beforeEach(async () => {
  world = await t.createWorld();
  owner = world.owner;
  agent = await t.join(world, 'agent', { name: 'Meera Nair' });
  customer = await h.createCustomer(owner);
  ravi = await h.signInCustomer(world.org, customer.id);
  wanted = [];
  requests = [];
  stop = subscribe(
    'notification.wanted',
    (event) => wanted.push(event),
    (error) => {
      throw error;
    },
  );
});
afterEach(() => stop());

async function runJobs() {
  for (const event of wanted.splice(0)) {
    await deliver(event, (request) => Promise.resolve(void requests.push(request)));
  }
}
async function sentEmails(): Promise<EmailMessage[]> {
  const sent: EmailMessage[] = [];
  const send = (message: EmailMessage) => Promise.resolve(void sent.push(message));
  for (const request of requests.splice(0)) {
    await sendEmail(request, { appUrl: 'https://app.test', send });
  }
  return sent;
}

const at = (path: string) => `/portal/acme${path}`;
const ask = async (fields: object = {}, person = ravi) => {
  const body = { subject: 'Cannot sign in', description: 'The page stays empty.', ...fields };
  return dataOf<PortalTicket>(await t.as(person).post(at('/tickets'), body).expect(201));
};
const read = async (id: string) =>
  dataOf<PortalTicket>(
    await t
      .as(ravi)
      .get(at(`/tickets/${id}`))
      .expect(200),
  );
const notifications = async (person = ravi) =>
  dataOf<PortalNotification[]>(await t.as(person).get(at('/notifications')).expect(200));

describe('a ticket by a customer', () => {
  it('reaches the team of its category with a number and running clocks', async () => {
    const team = await t.createTeam(world, 'Billing', [agent.id]);
    const category = await h.createCategory(owner, 'Invoices', team.id);
    const ticket = await ask({ categoryId: category.id });
    expect(ticket).toMatchObject({
      number: 1001,
      status: 'open',
      category: { id: category.id, name: 'Invoices' },
      agentName: null,
      canReply: true,
      canRate: false,
    });
    const seen = await h.getTicket(agent, ticket.id);
    expect(seen).toMatchObject({
      priority: 'medium',
      channel: 'portal',
      team: { id: team.id },
    });
    expect(seen.sla?.firstResponse?.dueAt).toEqual(expect.any(String));
    expect((await h.activityOf(owner, ticket.id))[0]).toMatchObject({
      type: 'created',
      actor: { kind: 'customer' },
    });
    expect(wanted.map(({ type }) => type)).toEqual(['ticket_created']);
  });

  it('goes to the default team without a category', async () => {
    const { id } = await ask();
    expect((await h.getTicket(owner, id)).team.id).toBe(world.workspace.defaultTeamId);
  });

  it('cannot use a hidden category or choose what only staff decide', async () => {
    const hidden = await h.createCategory(owner, 'Fraud');
    await t.as(owner).patch(`/categories/${hidden.id}`, { visibleInPortal: false }).expect(200);
    const list = await t.as(ravi).get(at('/categories')).expect(200);
    expect(list.text).not.toContain('Fraud');
    const body = { subject: 'Hello there', description: 'Hello' };
    const answers = [];
    for (const categoryId of [hidden.id, NO_ID]) {
      const response = await t
        .as(ravi)
        .post(at('/tickets'), { ...body, categoryId })
        .expect(422);
      answers.push(errorOf(response).message);
    }
    expect(new Set(answers).size).toBe(1);
    for (const extra of [{ priority: 'urgent' }, { customerId: customer.id }, { tagIds: [] }]) {
      await t
        .as(ravi)
        .post(at('/tickets'), { ...body, ...extra })
        .expect(422);
    }
  });
});

describe('what a customer sees', () => {
  it('is exactly this, and nothing that is internal', async () => {
    const hidden = await h.createCategory(owner, 'Secret fraud team');
    await t.as(owner).patch(`/categories/${hidden.id}`, { visibleInPortal: false }).expect(200);
    const { id } = await ask();
    const tag = await h.createTag(owner, 'Secret tag');
    await h.change(owner, id, '', {
      categoryId: hidden.id,
      tagIds: [tag.id],
      priority: 'urgent',
    });
    await h.change(owner, id, '/assign', { assignedAgentId: agent.id });
    await h.post(agent, id, 'Hello Ravi');
    await h.post(agent, id, 'Secret note', 'internal_note');

    const ticket = await read(id);
    expect(Object.keys(ticket).sort()).toEqual([
      'agentName',
      'attachments',
      'canRate',
      'canReply',
      'category',
      'createdAt',
      'description',
      'id',
      'lastMessageAt',
      'number',
      'rating',
      'status',
      'subject',
      'unreadCount',
    ]);
    // The note counts neither as unread nor as the last message.
    expect(ticket).toMatchObject({ agentName: 'Meera Nair', category: null, unreadCount: 1 });
    const messages = await t
      .as(ravi)
      .get(at(`/tickets/${id}/messages`))
      .expect(200);
    expect(dataOf<PortalMessage[]>(messages).map(({ body }) => body)).toEqual(['Hello Ravi']);
    const list = await t.as(ravi).get(at('/tickets')).expect(200);
    const all = JSON.stringify([ticket, messages.body, list.body, await notifications()]);
    expect(all).not.toMatch(/secret|urgent|sla|membership|priority|team/i);
    expect(all).not.toContain(agent.email);
    expect(all).not.toContain(agent.id);
  });

  it('is only their own tickets, also with the ID of another one', async () => {
    const other = await h.createCustomer(owner, 'Mira');
    const mira = await h.signInCustomer(world.org, other.id);
    const theirs = await ask({ subject: 'Of Mira' }, mira);
    const mine = await ask();
    const list = await t.as(ravi).get(at('/tickets')).expect(200);
    expect(dataOf<PortalTicketSummary[]>(list).map(({ id }) => id)).toEqual([mine.id]);
    const message = { body: 'Hi', clientMessageId: randomUUID() };
    await t
      .as(ravi)
      .get(at(`/tickets/${theirs.id}`))
      .expect(404);
    await t
      .as(ravi)
      .post(at(`/tickets/${theirs.id}/messages`), message)
      .expect(404);
    await t
      .as(ravi)
      .post(at(`/tickets/${theirs.id}/rating`), { score: 1 })
      .expect(404);
    await t.as(owner).delete(`/tickets/${mine.id}`).expect(204);
    await t
      .as(ravi)
      .get(at(`/tickets/${mine.id}`))
      .expect(404);
  });

  it('can be limited to some states, in parts', async () => {
    const first = await ask({ subject: 'First' });
    await ask({ subject: 'Second' });
    await h.change(owner, first.id, '/status', { status: 'resolved' });
    const list = await t.as(ravi).get(at('/tickets?status=resolved,closed&limit=1')).expect(200);
    expect(list.body).toMatchObject({
      data: [{ subject: 'First' }],
      meta: { total: 1, totalPages: 1 },
    });
    const page = await t.as(ravi).get(at('/tickets?limit=1&page=2')).expect(200);
    expect(page.body).toMatchObject({ data: [{ subject: 'First' }], meta: { total: 2 } });
  });
});

describe('a rating', () => {
  const rate = (id: string, body: object) => t.as(ravi).post(at(`/tickets/${id}/rating`), body);

  it('is possible once, after the ticket is resolved', async () => {
    const { id } = await ask();
    expect(codeOf(await rate(id, { score: 5 }).expect(409))).toBe('NOT_RESOLVED');
    await h.change(owner, id, '/assign', { assignedAgentId: agent.id });
    await h.change(agent, id, '/status', { status: 'resolved' });
    expect(await read(id)).toMatchObject({ canRate: true, canReply: true, rating: null });
    for (const score of [0, 6, 2.5, '5']) await rate(id, { score }).expect(422);

    const { version } = await h.getTicket(agent, id);
    const saved = await rate(id, { score: 4, comment: 'Quick help' }).expect(201);
    const rating = { score: 4, comment: 'Quick help', createdAt: expect.any(String) as string };
    expect(dataOf<TicketRating>(saved)).toEqual(rating);
    expect(codeOf(await rate(id, { score: 1 }).expect(409))).toBe('ALREADY_RATED');
    expect(await read(id)).toMatchObject({ canRate: false, rating });
    // The new version makes the pages that are open load it.
    expect(await h.getTicket(agent, id)).toMatchObject({ rating, version: version + 1 });
    expect((await h.activityOf(agent, id))[0]).toMatchObject({
      type: 'rated',
      actor: { kind: 'customer' },
      changes: [{ field: 'score', to: 4 }],
    });
  });

  it('is saved once when it is sent twice at the same moment', async () => {
    const { id } = await ask();
    await h.change(owner, id, '/status', { status: 'resolved' });
    const answers = await Promise.all([rate(id, { score: 5 }), rate(id, { score: 1 })]);
    expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
  });
});

describe('a conversation', () => {
  it('opens a resolved ticket again, but not a closed one', async () => {
    const { id } = await ask();
    await h.change(owner, id, '/status', { status: 'resolved' });
    const send = () =>
      t.as(ravi).post(at(`/tickets/${id}/messages`), {
        body: 'Still broken',
        clientMessageId: randomUUID(),
      });
    await send().expect(201);
    expect(await read(id)).toMatchObject({ status: 'open' });
    await h.change(owner, id, '/status', { status: 'resolved' });
    await h.change(owner, id, '/status', { status: 'closed' });
    expect(codeOf(await send().expect(409))).toBe('TICKET_CLOSED');
    expect(await read(id)).toMatchObject({ canReply: false, canRate: true });
  });

  it('shows staff the ticket as unread, like any other', async () => {
    const { id } = await ask();
    await t
      .as(ravi)
      .post(at(`/tickets/${id}/messages`), { body: 'Hello?', clientMessageId: randomUUID() })
      .expect(201);
    const list = await t.as(owner).get('/tickets').expect(200);
    expect(dataOf<TicketSummary[]>(list)[0]).toMatchObject({ id, unreadCount: 1 });
  });
});

describe('notifications for a customer', () => {
  it('tell about a reply, with an email that does not repeat it', async () => {
    const { id } = await ask();
    wanted = [];
    await h.post(owner, id, 'Your code is 1234');
    await h.post(owner, id, 'He is annoying', 'internal_note');
    await runJobs();
    expect(await notifications()).toEqual([
      expect.objectContaining({
        type: 'agent_replied',
        ticket: { id, number: 1001, subject: 'Cannot sign in' },
      }),
    ]);
    expect(requests).toEqual([expect.objectContaining({ delayMs: 60_000 })]);
    const [email] = await sentEmails();
    expect(email).toMatchObject({ to: customer.email, subject: '[#1001] You have a new reply' });
    expect(email?.text).toContain(`https://app.test/portal/acme/tickets/${id}`);
    expect(email?.text).not.toMatch(/1234|annoying/);
  });

  it('send no email to someone who has read it, or who wants none', async () => {
    const { id } = await ask();
    wanted = [];
    await h.post(owner, id, 'Hello');
    await runJobs();
    await t
      .as(ravi)
      .post(at(`/tickets/${id}/read`))
      .expect(204);
    expect(await sentEmails()).toEqual([]);
    expect((await notifications())[0]?.readAt).toEqual(expect.any(String));

    await t.as(ravi).patch(at('/me'), { emailNotifications: false }).expect(200);
    await h.post(owner, id, 'Hello again');
    await runJobs();
    expect(requests).toEqual([]);
    expect(await notifications()).toHaveLength(2);
  });

  it('tell about waiting, resolved and closed, and send an email only when resolved', async () => {
    const { id } = await ask();
    wanted = [];
    for (const status of ['in_progress', 'pending', 'resolved']) {
      await h.change(owner, id, '/status', { status });
    }
    await runJobs();
    expect((await notifications()).map(({ status }) => status)).toEqual(['resolved', 'pending']);
    expect(requests).toHaveLength(1);
    const [email] = await sentEmails();
    expect(email?.subject).toBe('[#1001] Your request is resolved');

    travel(8 * DAY);
    await closeResolved((error) => {
      throw error;
    });
    await runJobs();
    ravi = await h.signInCustomer(world.org, customer.id);
    expect((await notifications())[0]).toMatchObject({ type: 'status_changed', status: 'closed' });
    expect(requests).toEqual([]);
  });

  it('send no email about a ticket that was opened again, or to a blocked customer', async () => {
    const { id } = await ask();
    wanted = [];
    await h.change(owner, id, '/status', { status: 'resolved' });
    await runJobs();
    await h.change(owner, id, '/status', { status: 'open' });
    expect(await sentEmails()).toEqual([]);

    await h.post(owner, id, 'Hello');
    await runJobs();
    await t.as(owner).post(`/customers/${customer.id}/block`).expect(200);
    expect(await sentEmails()).toEqual([]);
    wanted = [];
    await h.post(owner, id, 'Goodbye');
    await runJobs();
    expect(requests).toEqual([]);
  });

  it('are read one by one or all together, and are nobody else’s', async () => {
    const { id } = await ask();
    wanted = [];
    for (const body of ['One', 'Two', 'Three']) await h.post(owner, id, body);
    await runJobs();
    const [first] = await notifications();
    const mira = await h.signInCustomer(world.org, (await h.createCustomer(owner, 'Mira')).id);
    const path = at(`/notifications/${first!.id}/read`);
    await t.as(mira).patch(path).expect(404);
    expect(await notifications(mira)).toEqual([]);
    await t.as(ravi).patch(path).expect(200);
    const count = async () =>
      dataOf<{ count: number }>(await t.as(ravi).get(at('/notifications/unread-count'))).count;
    expect(await count()).toBe(2);
    await t.as(ravi).post(at('/notifications/read-all')).expect(204);
    expect(await count()).toBe(0);
  });
});
