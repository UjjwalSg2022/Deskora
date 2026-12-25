import {
  API_PREFIX,
  PORTAL_NAMESPACE,
  SOCKET_PATH,
  STAFF_NAMESPACE,
  type Message,
  type MessageType,
  type TeamDetail,
  type TicketDetail,
} from '@deskora/shared';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runInTransaction } from '../src/config/database';
import { publish } from '../src/events/domain-events';
import { createPortalTokens } from '../src/modules/auth/access-token';
import { customerPrincipal, customersOf } from '../src/modules/auth/principal';
import * as sessions from '../src/modules/auth/session.service';
import { deliver } from '../src/modules/notifications/notification-delivery.service';
import { createRealtime, type Realtime } from '../src/sockets/realtime';
import {
  dataOf,
  env,
  MINUTE,
  NO_ID,
  ORIGIN,
  travel,
  useHarness,
  type Person,
  type World,
} from './support/harness';
import { ticketHelpers } from './support/tickets';

const t = useHarness();
const h = ticketHelpers(t);

const SECRET = 'Zebra-7 is lying about the invoice';
const OFFLINE_AFTER_MS = 150;

let realtime: Realtime;
let url: string;
let clients: Client[] = [];

beforeEach(async () => {
  const { redis, logger } = t.dependencies();
  const httpServer = createServer();
  realtime = createRealtime({
    httpServer,
    env,
    logger,
    redis,
    offlineAfterMs: OFFLINE_AFTER_MS,
  });
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
});

afterEach(async () => {
  for (const { socket } of clients) socket.disconnect();
  clients = [];
  await realtime.close();
});

interface Client {
  socket: Socket;
  /** Everything that arrived, in order. */
  events: { name: string; data: unknown }[];
  send: (event: string, input: unknown) => Promise<{ ok: boolean; code?: string }>;
  open: (ticketId: string) => Promise<{ ok: boolean; code?: string }>;
  /** All events with this name. */
  of: (name: string) => unknown[];
}

function start(namespace: string, token: unknown, origin?: string): Client {
  const socket = io(`${url}${namespace}`, {
    path: SOCKET_PATH,
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    auth: { token },
    ...(origin && { extraHeaders: { origin } }),
  });
  const events: Client['events'] = [];
  socket.onAny((name: string, data: unknown) => events.push({ name, data }));
  const send: Client['send'] = (event, input) =>
    socket.timeout(3_000).emitWithAck(event, input) as ReturnType<Client['send']>;
  const client: Client = {
    socket,
    events,
    send,
    open: (ticketId) => send('ticket.open', { ticketId }),
    of: (name) => events.filter((event) => event.name === name).map(({ data }) => data),
  };
  clients.push(client);
  return client;
}

/** Resolves with 'connected', or with the reason why not. */
const outcome = ({ socket }: Client) =>
  new Promise<string>((resolve) => {
    socket.once('connect', () => resolve('connected'));
    socket.once('connect_error', (error: Error & { data?: { code: string } }) =>
      resolve(error.data?.code ?? error.message),
    );
  });

/** The server answers in order, so whatever it sent before has arrived after this. */
const settle = async (client: Client) => {
  await client.send('ticket.leave', { ticketId: NO_ID });
};

async function connect(namespace: string, token: string): Promise<Client> {
  const client = start(namespace, token);
  expect(await outcome(client)).toBe('connected');
  await settle(client);
  return client;
}
const connectStaff = ({ accessToken }: Person) => connect(STAFF_NAMESPACE, accessToken);
const connectCustomer = ({ accessToken }: { accessToken: string }) =>
  connect(PORTAL_NAMESPACE, accessToken);

/** Without who came online, which all staff of the workspace see. */
const newsOf = ({ events }: Client) => events.filter(({ name }) => name !== 'presence.changed');

const logOut = async ({ refreshToken }: Person) => {
  const response = await request(t.app())
    .post(`${API_PREFIX}/auth/logout`)
    .set({ Origin: ORIGIN, 'X-Deskora-Client': 'web', Cookie: `deskora_refresh=${refreshToken}` });
  expect(response.status).toBe(204);
};

const isClosed = (client: Client) =>
  expect.poll(() => client.socket.connected, { timeout: 2_000 }).toBe(false);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function setUp() {
  const world = await t.createWorld();
  const support = await t.createTeam(world, 'First line');
  const billing = await t.createTeam(world, 'Billing');
  const sales = await t.createTeam(world, 'Sales');
  const agent = await t.join(world, 'agent', {
    name: 'Ravi Kumar',
    teamIds: [support.id, sales.id],
  });
  const outsider = await t.join(world, 'agent', { name: 'Omar Ali', teamIds: [billing.id] });
  const ticket = await h.createTicket(world.owner, {
    assignedTeamId: support.id,
    customer: { name: 'Meera Shah', email: 'meera@example.com' },
  });
  const customer = await h.signInCustomer(world.org, ticket.customer.id);
  return { world, owner: world.owner, support, billing, agent, outsider, ticket, customer };
}

describe('connecting', () => {
  let world: World;
  let ticket: TicketDetail;
  let customer: { accessToken: string };
  beforeEach(async () => {
    ({ world, ticket, customer } = await setUp());
  });

  it('needs a valid token for exactly this channel', async () => {
    const staffToken = world.owner.accessToken;
    const cases: [string, unknown, string][] = [
      [STAFF_NAMESPACE, staffToken, 'connected'],
      [PORTAL_NAMESPACE, customer.accessToken, 'connected'],
      [STAFF_NAMESPACE, undefined, 'UNAUTHENTICATED'],
      [STAFF_NAMESPACE, { $ne: '' }, 'UNAUTHENTICATED'],
      [STAFF_NAMESPACE, `${staffToken}x`, 'UNAUTHENTICATED'],
      [STAFF_NAMESPACE, customer.accessToken, 'UNAUTHENTICATED'],
      [PORTAL_NAMESPACE, staffToken, 'UNAUTHENTICATED'],
      ['/', staffToken, 'Choose a channel'],
      ['/admin', staffToken, 'Invalid namespace'],
    ];
    const results = await Promise.all(
      cases.map(([namespace, token]) => outcome(start(namespace, token))),
    );
    expect(results).toEqual(cases.map(([, , expected]) => expected));
  });

  it('refuses pages of other websites', async () => {
    const { accessToken } = world.owner;
    expect(await outcome(start(STAFF_NAMESPACE, accessToken, ORIGIN))).toBe('connected');
    expect(await outcome(start(STAFF_NAMESPACE, accessToken, 'https://evil.example'))).toBe(
      'websocket error',
    );
  });

  it('refuses a token that has expired, and one of a session that was ended', async () => {
    const { accessToken } = world.owner;
    await logOut(world.owner);
    expect(await outcome(start(STAFF_NAMESPACE, accessToken))).toBe('UNAUTHENTICATED');
    travel(16 * MINUTE);
    expect(await outcome(start(PORTAL_NAMESPACE, customer.accessToken))).toBe('UNAUTHENTICATED');
  });

  it('refuses staff without a workspace, and customers of a closed portal', async () => {
    const stranger = await t.createPerson('Stranger');
    expect(await outcome(start(STAFF_NAMESPACE, stranger.accessToken))).toBe(
      'WORKSPACE_ACCESS_DENIED',
    );
    const settings = { settings: { portalEnabled: false } };
    await t.as(world.owner).patch(`/workspaces/${world.org}`, settings).expect(200);
    expect(await outcome(start(PORTAL_NAMESPACE, customer.accessToken))).toBe('NOT_FOUND');
  });

  it('answers wrong or too many events with an error, and stays connected', async () => {
    const client = await connectStaff(world.owner);
    expect(await client.send('ticket.open', { ticketId: { $ne: null } })).toEqual({
      ok: false,
      code: 'VALIDATION_ERROR',
    });
    expect(await client.send('typing.start', 'text')).toMatchObject({ code: 'VALIDATION_ERROR' });
    client.socket.emit('ticket.open', { ticketId: ticket.id }, 'not a function');
    const replies = await Promise.all(Array.from({ length: 70 }, () => client.open(NO_ID)));
    expect(new Set(replies.map(({ code }) => code))).toEqual(
      new Set(['NOT_FOUND', 'RATE_LIMITED']),
    );
    expect(client.socket.connected).toBe(true);
  });
});

describe('messages', () => {
  it('reach everyone who has the ticket open, and the customer', async () => {
    const { owner, agent, ticket, customer } = await setUp();
    const [mine, theirs, elsewhere, portal] = await Promise.all([
      connectStaff(owner),
      connectStaff(agent),
      connectStaff(agent),
      connectCustomer(customer),
    ]);
    expect(await mine.open(ticket.id)).toEqual({
      ok: true,
      version: ticket.version,
      latestMessageId: null,
      customerPresence: 'offline',
    });
    await theirs.open(ticket.id);

    const answer = await h.post(agent, ticket.id, 'Hello Meera');
    await Promise.all([mine, theirs, elsewhere, portal].map(settle));
    expect(mine.of('message.created')).toEqual([answer]);
    expect(theirs.of('message.created')).toEqual([answer]);
    // Not the text, only the news that the ticket changed.
    expect(elsewhere.of('message.created')).toEqual([]);
    expect(elsewhere.of('ticket.updated')).toHaveLength(1);
    expect(portal.of('message.created')).toEqual([
      {
        id: answer.id,
        ticketId: ticket.id,
        body: 'Hello Meera',
        attachments: [],
        author: { kind: 'staff', name: 'Ravi Kumar' },
        clientMessageId: answer.clientMessageId,
        createdAt: answer.createdAt,
      },
    ]);
    expect(await mine.open(ticket.id)).toMatchObject({ latestMessageId: answer.id });

    const body = { body: 'Hi Ravi', clientMessageId: randomUUID() };
    const path = `/portal/acme/tickets/${ticket.id}/messages`;
    const question = await t.as(customer).post(path, body).expect(201);
    await t.as(customer).post(path, body).expect(200);
    await settle(mine);
    expect(mine.of('message.created')).toHaveLength(2);
    expect(mine.of('message.created')[1]).toMatchObject({
      id: dataOf<Message>(question).id,
      type: 'public',
      author: { kind: 'customer', name: 'Meera Shah' },
    });
  });

  it('stop when someone only passes by, and leaves before the ticket has opened', async () => {
    const { owner, agent, ticket } = await setUp();
    const client = await connectStaff(owner);
    void client.open(ticket.id);
    await client.send('ticket.leave', { ticketId: ticket.id });
    await h.post(agent, ticket.id, 'Hello');
    await settle(client);
    expect(client.of('message.created')).toEqual([]);
  });

  it('stop after leaving the ticket', async () => {
    const { owner, agent, ticket } = await setUp();
    const client = await connectStaff(owner);
    await client.open(ticket.id);
    await client.send('ticket.leave', { ticketId: ticket.id });
    await h.post(agent, ticket.id, 'Hello');
    await settle(client);
    expect(client.of('message.created')).toEqual([]);
  });

  it('are not announced when the transaction fails', async () => {
    const { world, ticket, owner } = await setUp();
    const client = await connectStaff(owner);
    const state = {
      teamId: ticket.team.id,
      agentId: null,
      status: 'open',
      deleted: false,
    } as const;
    const event = {
      organizationId: world.org,
      ticketId: ticket.id,
      number: ticket.number,
      version: 9,
      customerId: ticket.customer.id,
      before: state,
      after: state,
    };
    const failing = runInTransaction(() => {
      publish('ticket.changed', event);
      return Promise.reject(new Error('Stop'));
    });
    await expect(failing).rejects.toThrow('Stop');
    await settle(client);
    expect(newsOf(client)).toEqual([]);
    publish('ticket.changed', event);
    await settle(client);
    expect(client.of('ticket.updated')).toHaveLength(1);
  });
});

describe('internal notes', () => {
  it('leave no trace on the connection of the customer', async () => {
    const { owner, agent, ticket, customer } = await setUp();
    const [colleague, writer, portal] = await Promise.all([
      connectStaff(owner),
      connectStaff(agent),
      connectCustomer(customer),
    ]);
    await Promise.all([colleague, writer, portal].map((client) => client.open(ticket.id)));

    const typing = { ticketId: ticket.id, note: true };
    await writer.send('typing.start', typing);
    const note = await h.post(agent, ticket.id, SECRET, 'internal_note');
    await writer.send('typing.stop', typing);
    // Also when the writer disappears while typing.
    await writer.send('typing.start', typing);
    writer.socket.disconnect();
    await expect.poll(() => colleague.of('typing.changed')).toHaveLength(4);
    await settle(portal);

    expect(colleague.of('message.created')).toEqual([note]);
    expect(portal.events).toEqual([]);
    // Opening the ticket again does not show that there is something newer.
    expect(await portal.open(ticket.id)).toEqual({ ok: true, latestMessageId: null });
  });

  it('do not reach the customer even from a customer connection in the same ticket', async () => {
    const { agent, ticket, customer } = await setUp();
    const tabs = await Promise.all([connectCustomer(customer), connectCustomer(customer)]);
    await tabs[0].open(ticket.id);
    const types: MessageType[] = ['internal_note', 'public', 'internal_note'];
    for (const type of types) await h.post(agent, ticket.id, `${type} ${SECRET}`, type);
    for (const tab of tabs) {
      await settle(tab);
      expect(tab.of('message.created')).toMatchObject([{ body: `public ${SECRET}` }]);
      expect(JSON.stringify(tab.events)).not.toContain('internal_note');
    }
  });
});

describe('isolation', () => {
  it('nothing of one workspace reaches another', async () => {
    const { owner, agent, ticket, customer } = await setUp();
    const other = await t.createWorld('Beta', 'beta');
    const theirTicket = await h.createTicket(other.owner);
    const theirCustomer = await h.signInCustomer(other.org, theirTicket.customer.id);
    const [spy, portalSpy] = await Promise.all([
      connectStaff(other.owner),
      connectCustomer(theirCustomer),
    ]);
    for (const client of [spy, portalSpy]) {
      expect(await client.open(ticket.id)).toEqual({ ok: false, code: 'NOT_FOUND' });
      expect((await client.open(theirTicket.id)).ok).toBe(true);
    }
    spy.events.length = 0;

    const [writer, portal] = await Promise.all([connectStaff(agent), connectCustomer(customer)]);
    await writer.open(ticket.id);
    await portal.open(ticket.id);
    for (const note of [true, false]) {
      await writer.send('typing.start', { ticketId: ticket.id, note });
      // A ticket that was not opened: ignored without saying so.
      await spy.send('typing.start', { ticketId: ticket.id, note });
    }
    await h.post(agent, ticket.id, 'Hello');
    await h.post(agent, ticket.id, SECRET, 'internal_note');
    await h.change(owner, ticket.id, '/status', { status: 'resolved' });
    await h.createTicket(owner);
    await t.as(agent).post(`/tickets/${ticket.id}/read`).expect(204);
    writer.socket.disconnect();
    portal.socket.disconnect();
    await wait(OFFLINE_AFTER_MS + 100);
    await Promise.all([spy, portalSpy].map(settle));
    expect([spy.events, portalSpy.events]).toEqual([[], []]);
    expect(writer.of('typing.changed')).toEqual([]);
  });

  it('customers do not see each other, and agents only what they may see', async () => {
    const { owner, agent, outsider, ticket } = await setUp();
    const other = await h.createTicket(owner);
    const neighbour = await connectCustomer(await h.signInCustomer(owner.org, other.customer.id));
    const colleague = await connectStaff(outsider);
    for (const client of [neighbour, colleague]) {
      expect(await client.open(ticket.id)).toEqual({ ok: false, code: 'NOT_FOUND' });
    }
    await h.post(agent, ticket.id, 'Hello');
    await h.change(owner, ticket.id, '/status', { status: 'pending' });
    await Promise.all([neighbour, colleague].map(settle));
    expect(neighbour.events).toEqual([]);
    expect(newsOf(colleague)).toEqual([]);
  });
});

describe('ticket news', () => {
  it('says created, updated or removed, depending on what each person could see', async () => {
    const { owner, agent, outsider, ticket, billing } = await setUp();
    const [admin, before, after] = await Promise.all([
      connectStaff(owner),
      connectStaff(agent),
      connectStaff(outsider),
    ]);
    await before.open(ticket.id);
    await h.change(owner, ticket.id, '/assign', { assignedTeamId: billing.id });
    await Promise.all([admin, before, after].map(settle));
    const news = { ticketId: ticket.id, number: ticket.number, version: ticket.version + 1 };
    expect(admin.of('ticket.updated')).toEqual([news]);
    expect(before.of('ticket.removed')).toEqual([news]);
    expect(after.of('ticket.updated')).toEqual([news]);

    // Open or not, the agent who lost the ticket hears nothing more.
    before.events.length = 0;
    await h.post(owner, ticket.id, SECRET, 'internal_note');
    await settle(before);
    expect(newsOf(before)).toEqual([]);

    const created = await h.createTicket(owner, { assignedTeamId: billing.id });
    await Promise.all([admin, after].map(settle));
    for (const client of [admin, after]) {
      expect(client.of('ticket.created')).toMatchObject([{ ticketId: created.id }]);
    }
  });

  it('tells the customer about the status, and takes a deleted ticket away', async () => {
    const { owner, ticket, customer } = await setUp();
    const [staff, portal] = await Promise.all([connectStaff(owner), connectCustomer(customer)]);
    await Promise.all([staff.open(ticket.id), portal.open(ticket.id)]);
    await h.change(owner, ticket.id, '/status', { status: 'pending' });
    await t
      .as(owner)
      .patch(`/tickets/${ticket.id}`, {
        version: (await h.getTicket(owner, ticket.id)).version,
        priority: 'urgent',
      })
      .expect(200);
    await settle(portal);
    expect(portal.events).toEqual([
      { name: 'ticket.status_changed', data: { ticketId: ticket.id, status: 'pending' } },
    ]);

    await t.as(owner).delete(`/tickets/${ticket.id}`).expect(204);
    await settle(staff);
    expect(staff.of('ticket.removed')).toHaveLength(1);
    expect((await portal.open(ticket.id)).code).toBe('NOT_FOUND');
  });

  it('sends a notification to the tabs of its recipient only', async () => {
    const { world, owner, agent, outsider, ticket, customer } = await setUp();
    const clients = await Promise.all([agent, agent, owner, outsider].map(connectStaff));
    const portal = await connectCustomer(customer);
    const [tab, secondTab, ...others] = clients as [Client, Client, Client, Client];
    await h.change(owner, ticket.id, '/assign', { assignedAgentId: agent.id });
    const event = {
      organizationId: world.org,
      ticketId: ticket.id,
      type: 'ticket_assigned',
      key: 'x',
      assigneeId: agent.id,
    } as const;
    await deliver(event, () => Promise.resolve());
    await Promise.all([...clients, portal].map(settle));
    for (const client of [tab, secondTab]) {
      expect(client.of('notification.created')).toMatchObject([
        { type: 'ticket_assigned', ticket: { number: ticket.number }, readAt: null },
      ]);
    }
    await t.as(agent).post('/notifications/read-all').expect(204);
    await Promise.all([...clients, portal].map(settle));
    expect(secondTab.events.map(({ name }) => name)).toContain('notifications.read');
    for (const client of [...others, portal]) {
      const names = client.events.map(({ name }) => name);
      expect(names).not.toContain('notification.created');
      expect(names).not.toContain('notifications.read');
    }
  });

  it('sends the notification of a customer to nobody else', async () => {
    const { world, owner, ticket, customer } = await setUp();
    const another = await h.createCustomer(owner, 'Mira');
    const mira = await connectCustomer(await h.signInCustomer(world.org, another.id));
    const [portal, secondTab] = [await connectCustomer(customer), await connectCustomer(customer)];
    const staff = await connectStaff(owner);
    const event = { type: 'agent_replied', ticketId: ticket.id, key: 'x' } as const;
    await deliver({ ...event, organizationId: world.org }, () => Promise.resolve());
    const everybody = [mira, portal, secondTab, staff];
    await Promise.all(everybody.map(settle));
    for (const client of [portal, secondTab]) {
      expect(client.of('notification.created')).toMatchObject([
        { type: 'agent_replied', ticket: { id: ticket.id }, readAt: null },
      ]);
    }
    await t.as(customer).post('/portal/acme/notifications/read-all').expect(204);
    await Promise.all(everybody.map(settle));
    expect(secondTab.events.map(({ name }) => name)).toContain('notifications.read');
    for (const client of [mira, staff]) {
      expect(client.events.map(({ name }) => name).join()).not.toContain('notification');
    }
  });

  it('ends the unread mark in the other tabs of the same person only', async () => {
    const { owner, agent, ticket } = await setUp();
    const [tab, other] = await Promise.all([connectStaff(agent), connectStaff(owner)]);
    await h.post(owner, ticket.id, 'Hello');
    await t.as(agent).post(`/tickets/${ticket.id}/read`).expect(204);
    await Promise.all([tab, other].map(settle));
    expect(tab.of('ticket.read')).toEqual([{ ticketId: ticket.id }]);
    expect(other.of('ticket.read')).toEqual([]);
  });
});

describe('typing', () => {
  it('is shown to the others in the ticket, and ends with the connection', async () => {
    const { owner, agent, ticket, customer } = await setUp();
    const [writer, secondTab, colleague, portal] = await Promise.all([
      connectStaff(agent),
      connectStaff(agent),
      connectStaff(owner),
      connectCustomer(customer),
    ]);
    await Promise.all([writer, secondTab, colleague, portal].map((c) => c.open(ticket.id)));
    await writer.send('typing.start', { ticketId: ticket.id, note: false });
    await Promise.all([secondTab, colleague, portal].map(settle));
    const person = { kind: 'staff', id: agent.id, name: 'Ravi Kumar' };
    expect(colleague.of('typing.changed')).toEqual([
      { ticketId: ticket.id, person, note: false, typing: true },
    ]);
    // The customer sees a name, but no ID of a member.
    expect(portal.of('typing.changed')).toEqual([
      { ticketId: ticket.id, name: 'Ravi Kumar', typing: true },
    ]);
    expect(secondTab.of('typing.changed')).toEqual([]);

    writer.socket.disconnect();
    await expect.poll(() => portal.of('typing.changed')[1]).toMatchObject({ typing: false });

    await portal.send('typing.start', { ticketId: ticket.id });
    await settle(colleague);
    expect(colleague.of('typing.changed').at(-1)).toMatchObject({
      person: { kind: 'customer', id: ticket.customer.id, name: 'Meera Shah' },
      typing: true,
    });
  });
});

describe('presence', () => {
  it('starts with the first tab and ends a little after the last one', async () => {
    const { owner, agent } = await setUp();
    const watcher = await connectStaff(owner);
    const seen = () =>
      watcher
        .of('presence.changed')
        .map((event) => event as { person: { id: string }; presence: string })
        .filter(({ person }) => person.id === agent.id)
        .map(({ presence }) => presence);
    const presenceOf = async () => {
      const members = dataOf<{ id: string; presence: string }[]>(
        await t.as(owner).get(`/workspaces/${owner.org}/members`).expect(200),
      );
      return members.find(({ id }) => id === agent.id)?.presence;
    };

    expect(await presenceOf()).toBe('offline');
    const first = await connectStaff(agent);
    const second = await connectStaff(agent);
    await settle(watcher);
    expect(seen()).toEqual(['online']);
    expect(await presenceOf()).toBe('online');

    // A reload: gone for a moment.
    first.socket.disconnect();
    second.socket.disconnect();
    const third = await connectStaff(agent);
    await wait(OFFLINE_AFTER_MS + 100);
    expect(seen()).toEqual(['online']);

    third.socket.disconnect();
    await expect.poll(seen).toEqual(['online', 'offline']);
    expect(await presenceOf()).toBe('offline');
  });

  it('of a customer is known only where their ticket is open', async () => {
    const { owner, agent, ticket, customer } = await setUp();
    const [inTicket, elsewhere, portal] = await Promise.all([
      connectStaff(agent),
      connectStaff(owner),
      connectCustomer(customer),
    ]);
    expect(await inTicket.open(ticket.id)).toMatchObject({ customerPresence: 'offline' });
    await portal.open(ticket.id);
    portal.socket.disconnect();
    const ofCustomer = (client: Client) =>
      client
        .of('presence.changed')
        .filter((event) => (event as { person: { kind: string } }).person.kind === 'customer');
    await expect.poll(() => ofCustomer(inTicket)).toHaveLength(2);
    expect(ofCustomer(inTicket)).toMatchObject([
      { ticketId: ticket.id, presence: 'online' },
      { ticketId: ticket.id, presence: 'offline' },
    ]);
    expect(ofCustomer(elsewhere)).toEqual([]);
    // And customers learn nothing about who of the staff is there.
    expect(portal.of('presence.changed')).toEqual([]);
  });
});

describe('losing access ends the connection', () => {
  let scene: Awaited<ReturnType<typeof setUp>>;
  beforeEach(async () => {
    scene = await setUp();
  });

  it.each<[string, () => Promise<unknown>]>([
    ['log out', () => logOut(scene.agent)],
    [
      'a new role',
      () =>
        t
          .as(scene.owner)
          .patch(`/workspaces/${scene.world.org}/members/${scene.agent.id}`, { role: 'admin' })
          .expect(200),
    ],
    [
      'a team that they leave',
      () =>
        t
          .as(scene.owner)
          .put(`/teams/${scene.support.id}/members`, { membershipIds: [] })
          .expect(200),
    ],
    [
      'removal',
      () =>
        t
          .as(scene.owner)
          .delete(`/workspaces/${scene.world.org}/members/${scene.agent.id}`)
          .expect(204),
    ],
  ])('%s', async (_name, act) => {
    const [client, other] = await Promise.all([
      connectStaff(scene.agent),
      connectStaff(scene.outsider),
    ]);
    await client.open(scene.ticket.id);
    await act();
    await isClosed(client);
    expect(other.socket.connected).toBe(true);
  });

  it('a blocked customer, but nobody else', async () => {
    const [portal, staff] = await Promise.all([
      connectCustomer(scene.customer),
      connectStaff(scene.owner),
    ]);
    await t.as(scene.owner).post(`/customers/${scene.ticket.customer.id}/block`).expect(200);
    await isClosed(portal);
    expect(staff.socket.connected).toBe(true);
  });

  it('a customer who logs out, or changes the password elsewhere', async () => {
    const { world, ticket } = scene;
    const customer = { organizationId: world.org, customerId: ticket.customer.id };
    const second = await h.signInCustomer(world.org, ticket.customer.id);
    const third = await h.signInCustomer(world.org, ticket.customer.id);
    const [one, two, three] = await Promise.all(
      [scene.customer, second, third].map(connectCustomer),
    );
    await sessions.endByToken(customersOf(world.org), scene.customer.refreshToken);
    await isClosed(one!);
    expect([two!.socket.connected, three!.socket.connected]).toEqual([true, true]);
    const principal = customerPrincipal(customer.organizationId, customer.customerId);
    const keep = sessions.sessionIdOf(third.refreshToken)!;
    await sessions.endOthers(principal, keep, 'password_changed');
    await isClosed(two!);
    expect(three!.socket.connected).toBe(true);
  });

  it('a workspace that is closed', async () => {
    const other = await t.createWorld('Beta', 'beta');
    const [staff, portal, elsewhere] = await Promise.all([
      connectStaff(scene.agent),
      connectCustomer(scene.customer),
      connectStaff(other.owner),
    ]);
    publish('workspace.access_changed', { organizationId: scene.world.org });
    await Promise.all([isClosed(staff), isClosed(portal)]);
    expect(elsewhere.socket.connected).toBe(true);
  });

  it('a token that ends, unless a new one arrives in time', async () => {
    const claims = {
      organizationId: scene.world.org,
      customerId: scene.ticket.customer.id,
    };
    const [stays, ends] = await Promise.all([
      connectCustomer(scene.customer),
      connectCustomer(scene.customer),
    ]);
    // Renewing with a token that has two seconds left shows that the end is the token's.
    const { sessionId } = (await createPortalTokens(env.JWT_PORTAL_SECRET).verify(
      scene.customer.accessToken,
    ))!;
    travel(-15 * MINUTE + 2_000);
    const short = await createPortalTokens(env.JWT_PORTAL_SECRET).sign({ ...claims, sessionId });
    travel(15 * MINUTE - 2_000);
    for (const client of [stays, ends]) {
      expect(await client.send('auth.refresh', { token: short })).toEqual({ ok: true });
    }
    expect(await stays.send('auth.refresh', { token: scene.customer.accessToken })).toEqual({
      ok: true,
    });
    expect(ends.socket.connected).toBe(true);
    await expect.poll(() => ends.socket.connected, { timeout: 4_000 }).toBe(false);
    expect(stays.socket.connected).toBe(true);
  });

  it('a new token of somebody else', async () => {
    const client = await connectStaff(scene.agent);
    await client.send('auth.refresh', { token: scene.owner.accessToken }).catch(() => undefined);
    await isClosed(client);
  });
});

describe('several teams', () => {
  it('one change reaches each connection once', async () => {
    const { world, owner, ticket, support } = await setUp();
    const team = dataOf<TeamDetail>(await t.as(owner).get(`/teams/${support.id}`).expect(200));
    const lead = await t.join(world, 'admin');
    await t
      .as(owner)
      .put(`/teams/${support.id}/members`, {
        membershipIds: [...team.members.map(({ id }) => id), lead.id],
      })
      .expect(200);
    const client = await connectStaff(lead);
    await h.change(owner, ticket.id, '/assign', { assignedAgentId: lead.id });
    await settle(client);
    expect(client.of('ticket.updated')).toHaveLength(1);
    expect(await mongoose.models.Ticket!.collection.countDocuments()).toBe(1);
  });
});
