import type {
  ApiCursorPage,
  ApiPage,
  Message,
  PortalMessage,
  TicketDetail,
  TicketSummary,
} from '@deskora/shared';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { beforeEach, describe, expect, it } from 'vitest';
import { toPortalMessage } from '../src/modules/conversations/message.view';
import {
  codeOf,
  cookieOf,
  dataOf,
  MINUTE,
  ORIGIN,
  travel,
  useHarness,
  type Person,
  type World,
} from './support/harness';
import { ticketHelpers } from './support/tickets';
import request from 'supertest';

const t = useHarness();
const h = ticketHelpers(t);

const SECRET = 'They are lying about the invoice';

let world: World;
let owner: Person;
let agent: Person;
let ticket: TicketDetail;
let customer: { accessToken: string; refreshToken: string };

beforeEach(async () => {
  world = await t.createWorld();
  owner = world.owner;
  agent = await t.join(world, 'agent', { name: 'Ravi Kumar' });
  ticket = await h.createTicket(owner, {
    customer: { name: 'Meera Shah', email: 'meera@example.com' },
  });
  customer = await h.signInCustomer(world.org, ticket.customer.id);
});

const messages = (person: Person, query = '') =>
  t.as(person).get(`/tickets/${ticket.id}/messages${query}`);
const portal = (path = 'messages') => `/portal/acme/tickets/${ticket.id}/${path}`;
const reply = (body: string, clientMessageId: string = randomUUID()) =>
  t.as(customer).post(portal(), { body, clientMessageId });
const unreadOf = async (person: Person) => {
  const list = (await t.as(person).get('/tickets').expect(200)).body as ApiPage<TicketSummary>;
  return list.data.find(({ id }) => id === ticket.id)?.unreadCount;
};

describe('a conversation', () => {
  it('holds replies, notes and customer messages, newest first', async () => {
    await h.post(agent, ticket.id, 'Hello Meera');
    await reply('Hello, thank you').expect(201);
    await h.post(owner, ticket.id, SECRET, 'internal_note');

    const { data, meta } = (await messages(agent).expect(200)).body as ApiCursorPage<Message>;
    expect(data.map(({ type, author, body }) => [type, author.kind, author.name, body])).toEqual([
      ['internal_note', 'staff', 'Acme Owner', SECRET],
      ['public', 'customer', 'Meera Shah', 'Hello, thank you'],
      ['public', 'staff', 'Ravi Kumar', 'Hello Meera'],
    ]);
    expect(meta).toEqual({ nextCursor: null, hasMore: false });
  });

  it('is read in parts without gaps, also when a message arrives in between', async () => {
    for (const body of ['1', '2', '3', '4', '5']) await h.post(agent, ticket.id, body);
    const first = (await messages(agent, '?limit=2').expect(200)).body as ApiCursorPage<Message>;
    await h.post(agent, ticket.id, '6');
    const second = (await messages(agent, `?limit=2&cursor=${first.meta.nextCursor}`))
      .body as ApiCursorPage<Message>;
    const third = (await messages(agent, `?limit=2&cursor=${second.meta.nextCursor}`))
      .body as ApiCursorPage<Message>;
    expect([first, second, third].map(({ data }) => data.map(({ body }) => body))).toEqual([
      ['5', '4'],
      ['3', '2'],
      ['1'],
    ]);
    expect(third.meta.hasMore).toBe(false);
  });

  it('refuses wrong input', async () => {
    const good = { type: 'public', body: 'Hi', clientMessageId: randomUUID() };
    for (const bad of [
      { ...good, body: '   ' },
      { ...good, body: 'x'.repeat(10_001) },
      { ...good, type: 'secret' },
      { ...good, clientMessageId: { $ne: null } },
      { ...good, author: 'someone' },
    ]) {
      const response = await t.as(agent).post(`/tickets/${ticket.id}/messages`, bad).expect(422);
      expect(codeOf(response)).toBe('VALIDATION_ERROR');
    }
    await messages(agent, '?cursor=nonsense').expect(422);
    await t
      .as(customer)
      .post(portal(), { ...good, type: undefined, extra: 1 })
      .expect(422);
  });

  it('is limited to 30 messages a minute for each person', async () => {
    for (let count = 0; count < 30; count += 1) await h.post(agent, ticket.id, `${count}`);
    const body = { type: 'public', body: 'One more', clientMessageId: randomUUID() };
    await t.as(agent).post(`/tickets/${ticket.id}/messages`, body).expect(429);
    await h.post(owner, ticket.id, 'Others can go on');
  });

  it('is only for agents who can see the ticket', async () => {
    const billing = await t.createTeam(world, 'Billing');
    const outsider = await t.join(world, 'agent', { teamIds: [billing.id] });
    const path = `/tickets/${ticket.id}`;
    const body = { type: 'public', body: 'Hi', clientMessageId: randomUUID() };
    await t.as(outsider).get(`${path}/messages`).expect(404);
    await t.as(outsider).post(`${path}/messages`, body).expect(404);
    await t.as(outsider).post(`${path}/read`).expect(404);

    await t.as(owner).delete(path).expect(204);
    await t.as(owner).get(`${path}/messages`).expect(404);
    await t.as(owner).post(`${path}/messages`, body).expect(404);
    await t.as(customer).get(portal()).expect(404);
    await reply('Hello?').expect(404);
  });
});

describe('sending again', () => {
  it('returns the first message instead of saving a second one', async () => {
    const body = { type: 'public', body: 'Only once', clientMessageId: randomUUID() };
    const send = () => t.as(agent).post(`/tickets/${ticket.id}/messages`, body);
    const first = await send().expect(201);
    const second = await send().expect(200);
    expect(dataOf<Message>(second)).toEqual(dataOf<Message>(first));

    // Another person may choose the same ID.
    await t.as(owner).post(`/tickets/${ticket.id}/messages`, body).expect(201);
    expect((await messages(agent)).body).toMatchObject({ data: { length: 2 } });
  });

  it('saves one message when the attempts arrive together', async () => {
    const id = randomUUID();
    const answers = await Promise.all(Array.from({ length: 6 }, () => reply('Together', id)));
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 200, 200, 200, 200, 201]);
    expect(new Set(answers.map((answer) => dataOf<PortalMessage>(answer).id)).size).toBe(1);
  });

  it('works after the ticket was closed, but a new message does not', async () => {
    const id = randomUUID();
    await reply('Before', id).expect(201);
    await h.change(owner, ticket.id, '/status', { status: 'resolved' });
    await h.change(owner, ticket.id, '/status', { status: 'closed' });
    await reply('Before', id).expect(200);
    expect(codeOf(await reply('After').expect(409))).toBe('TICKET_CLOSED');
    for (const type of ['public', 'internal_note']) {
      const body = { type, body: 'After', clientMessageId: randomUUID() };
      const response = await t.as(owner).post(`/tickets/${ticket.id}/messages`, body).expect(409);
      expect(codeOf(response)).toBe('TICKET_CLOSED');
    }
  });
});

describe('internal notes', () => {
  it('never reach the customer, in any answer', async () => {
    await h.post(agent, ticket.id, 'We are looking into it');
    await h.post(agent, ticket.id, SECRET, 'internal_note');
    const response = await t.as(customer).get(portal()).expect(200);
    expect(response.text).not.toContain(SECRET);
    expect(response.text).not.toContain(agent.id);
    const [message, ...others] = dataOf<PortalMessage[]>(response);
    expect(others).toEqual([]);
    expect(Object.keys(message!).sort()).toEqual(
      ['attachments', 'author', 'body', 'clientMessageId', 'createdAt', 'id', 'ticketId'].sort(),
    );
    expect(message!.author).toEqual({ kind: 'staff', name: 'Ravi Kumar' });
  });

  it('do not show through the paging', async () => {
    await h.post(agent, ticket.id, 'First');
    for (const body of [SECRET, SECRET]) await h.post(agent, ticket.id, body, 'internal_note');
    const { data, meta } = (await t.as(customer).get(`${portal()}?limit=1`).expect(200))
      .body as ApiCursorPage<PortalMessage>;
    expect(data.map(({ body }) => body)).toEqual(['First']);
    expect(meta).toEqual({ nextCursor: null, hasMore: false });
  });

  it('cannot be written by a customer', async () => {
    const body = { type: 'internal_note', body: 'Hi', clientMessageId: randomUUID() };
    await t.as(customer).post(portal(), body).expect(422);
  });

  it('are refused by the last check, even if every earlier one failed', async () => {
    const note = await h.post(agent, ticket.id, SECRET, 'internal_note');
    expect(() => toPortalMessage(note)).toThrow(/never/);
  });

  it('do not count as an answer to the customer', async () => {
    await h.post(agent, ticket.id, SECRET, 'internal_note');
    expect(await h.stored(ticket.id)).toMatchObject({
      lastMessageAt: null,
      lastMessageBy: null,
      firstRespondedAt: null,
    });
  });
});

describe('what a message does to its ticket', () => {
  it('stores the first answer of staff once', async () => {
    await reply('Is anybody there?').expect(201);
    expect((await h.stored(ticket.id)).firstRespondedAt).toBeNull();
    travel(5 * MINUTE);
    const first = await h.post(agent, ticket.id, 'Yes');
    travel(5 * MINUTE);
    const second = await h.post(agent, ticket.id, 'Still here');
    const saved = await h.stored(ticket.id);
    expect((saved.firstRespondedAt as Date).toISOString()).toBe(first.createdAt);
    expect(saved.metrics).toMatchObject({ firstResponseMinutes: 5 });
    expect((saved.lastMessageAt as Date).toISOString()).toBe(second.createdAt);
    expect(saved.lastMessageBy).toBe('staff');
  });

  it('keeps the version, so a reply does not disturb someone who edits the ticket', async () => {
    await h.post(agent, ticket.id, 'Hello');
    await reply('Hello').expect(201);
    const change = { version: ticket.version, priority: 'high' };
    await t.as(owner).patch(`/tickets/${ticket.id}`, change).expect(200);
  });

  it.each(['pending', 'resolved'] as const)(
    'opens a %s ticket when the customer answers, but not when staff write',
    async (status) => {
      await h.change(owner, ticket.id, '/status', { status });
      await h.post(agent, ticket.id, 'Any news?');
      expect((await h.getTicket(owner, ticket.id)).status).toBe(status);

      await reply('Yes, it still fails').expect(201);
      const after = await h.getTicket(owner, ticket.id);
      expect(after.status).toBe('open');
      expect(after.reopenCount).toBe(status === 'resolved' ? 1 : 0);
      expect(after.resolvedAt).toBeNull();
      const [latest] = await h.activityOf(owner, ticket.id);
      expect(latest).toMatchObject({
        type: status === 'resolved' ? 'reopened' : 'status_changed',
        actor: { kind: 'customer', id: ticket.customer.id },
        changes: [{ field: 'status', from: status, to: 'open' }],
      });
    },
  );

  it('leaves a ticket in progress as it is', async () => {
    await h.change(owner, ticket.id, '/assign', { assignedAgentId: agent.id });
    await h.change(owner, ticket.id, '/status', { status: 'in_progress' });
    await reply('More details').expect(201);
    expect((await h.getTicket(owner, ticket.id)).status).toBe('in_progress');
  });

  it('never saves a message into a ticket that is closed at the same moment', async () => {
    await h.change(owner, ticket.id, '/status', { status: 'resolved' });
    const { version } = await h.getTicket(owner, ticket.id);
    const [closed, sent] = await Promise.all([
      t.as(owner).patch(`/tickets/${ticket.id}/status`, { version, status: 'closed' }),
      reply('Wait!'),
    ]);
    const { status } = await h.getTicket(owner, ticket.id);
    const count = dataOf<Message[]>(await messages(owner)).length;
    // One of the two wins completely.
    expect([closed.status, sent.status, status, count]).toEqual(
      closed.status === 200 ? [200, 409, 'closed', 0] : [409, 201, 'open', 1],
    );
  });
});

describe('unread counts', () => {
  it('are kept for each person, and include notes but not their own messages', async () => {
    await h.post(agent, ticket.id, 'Hello');
    await h.post(agent, ticket.id, SECRET, 'internal_note');
    await reply('Hi').expect(201);
    expect([await unreadOf(owner), await unreadOf(agent)]).toEqual([3, 1]);

    await t.as(owner).post(`/tickets/${ticket.id}/read`).expect(204);
    expect([await unreadOf(owner), await unreadOf(agent)]).toEqual([0, 1]);
    expect((await h.getTicket(owner, ticket.id)).unreadCount).toBe(0);

    await reply('One more').expect(201);
    expect([await unreadOf(owner), await unreadOf(agent)]).toEqual([1, 2]);
  });

  it('never move back, and tabs that report together do not collide', async () => {
    await reply('Hi').expect(201);
    const read = () => t.as(owner).post(`/tickets/${ticket.id}/read`);
    const answers = await Promise.all([read(), read(), read(), read()]);
    expect(answers.map(({ status }) => status)).toEqual([204, 204, 204, 204]);
    expect(await mongoose.models.TicketRead!.collection.countDocuments()).toBe(1);
  });

  it('reading a ticket without messages is fine', async () => {
    await t.as(owner).post(`/tickets/${ticket.id}/read`).expect(204);
    await t.as(customer).post(portal('read')).expect(204);
    await reply('First').expect(201);
    expect(await unreadOf(owner)).toBe(1);
  });
});

describe('customer access', () => {
  it('is limited to their own tickets', async () => {
    const other = await h.createTicket(owner);
    for (const [method, path] of [
      ['get', 'messages'],
      ['post', 'read'],
    ] as const) {
      await t.as(customer)[method](`/portal/acme/tickets/${other.id}/${path}`).expect(404);
    }
    const body = { body: 'Hi', clientMessageId: randomUUID() };
    await t.as(customer).post(`/portal/acme/tickets/${other.id}/messages`, body).expect(404);
  });

  it('ends when they are blocked, and when the portal or the workspace is closed', async () => {
    const answer = async () => (await t.as(customer).get(portal())).status;
    expect(await answer()).toBe(200);
    await t.as(owner).post(`/customers/${ticket.customer.id}/block`).expect(200);
    expect(await answer()).toBe(401);
    await t.as(owner).post(`/customers/${ticket.customer.id}/unblock`).expect(200);
    // The old session is gone for good.
    expect(await answer()).toBe(401);
    customer = await h.signInCustomer(world.org, ticket.customer.id);
    expect(await answer()).toBe(200);

    const setPortal = (portalEnabled: boolean) =>
      t.as(owner).patch(`/workspaces/${world.org}`, { settings: { portalEnabled } }).expect(200);
    await setPortal(false);
    expect(await answer()).toBe(404);
    await setPortal(true);
    await mongoose.models.Organization!.collection.updateOne(
      { slug: 'acme' },
      { $set: { status: 'suspended' } },
    );
    expect(await answer()).toBe(404);
  });

  it('cannot be turned into staff access with the refresh token', async () => {
    const response = await request(t.app())
      .post('/api/v1/auth/refresh')
      .set('Origin', ORIGIN)
      .set('X-Deskora-Client', 'web')
      .set('Cookie', `deskora_refresh=${customer.refreshToken}`)
      .send({});
    expect(response.status).toBe(401);
    expect(codeOf(response)).toBe('REFRESH_INVALID');
    expect(cookieOf(response)?.value ?? '').toBe('');
  });
});

it('a suspended workspace can be read, but nobody can write or mark as read', async () => {
  await h.post(agent, ticket.id, 'Hello');
  await mongoose.models.Organization!.collection.updateOne(
    { slug: 'acme' },
    { $set: { status: 'suspended' } },
  );
  await messages(owner).expect(200);
  const body = { type: 'public', body: 'Hi', clientMessageId: randomUUID() };
  await t.as(owner).post(`/tickets/${ticket.id}/messages`, body).expect(403);
  await t.as(owner).post(`/tickets/${ticket.id}/read`).expect(403);
});
