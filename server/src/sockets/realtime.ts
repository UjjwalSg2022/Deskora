import {
  PORTAL_NAMESPACE,
  SOCKET_PATH,
  STAFF_NAMESPACE,
  ticketTargetSchema,
  typingSchema,
  type OpenedStaffTicket,
  type OpenedTicket,
  type PortalClientEvents,
  type PortalServerEvents,
  type StaffClientEvents,
  type StaffServerEvents,
} from '@deskora/shared';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { Server, type Namespace } from 'socket.io';
import type { Env } from '../config/env';
import { subscribe, type DomainEvents, type TicketChanged } from '../events/domain-events';
import { createAccessTokens, createPortalTokens } from '../modules/auth/access-token';
import * as sessions from '../modules/auth/session.service';
import * as conversations from '../modules/conversations/conversation.service';
import { toPortalMessage } from '../modules/conversations/message.view';
import * as access from '../modules/organizations/workspace-access.service';
import * as portalAccess from '../modules/portal/portal-access.service';
import { canSee } from '../modules/tickets/ticket-access';
import * as users from '../modules/users/user.service';
import type { CustomerContext } from '../tenancy/customer-context';
import type { TenantContext } from '../tenancy/tenant-context';
import { AppError } from '../utils/app-error';
import { openChannel, type ChannelNamespace, type ChannelSocket, type Listen } from './channel';
import { createLimiter } from './limiter';
import { createPresenceStore, RENEW_EVERY_MS } from './presence';
import { audienceOf, rooms } from './rooms';

interface StaffIdentity {
  tenant: TenantContext;
  sessionId: string;
  name: string;
}
interface CustomerIdentity {
  customer: CustomerContext;
  sessionId: string;
}

export interface RealtimeDependencies {
  httpServer: HttpServer;
  env: Pick<Env, 'ALLOWED_ORIGINS' | 'JWT_STAFF_SECRET' | 'JWT_PORTAL_SECRET'>;
  logger: Logger;
  redis: Redis;
  /** Reloading a page should not make a person look offline for a moment. */
  offlineAfterMs?: number;
}

export interface Realtime {
  /** Ends all connections and closes the HTTP server too. */
  close: () => Promise<void>;
}

const unauthenticated = () => new AppError('UNAUTHENTICATED', 'Please log in to continue.');

/**
 * Live updates. Nothing is written here: changes are saved through the API, and this only
 * announces them. So a lost connection never loses data.
 */
export function createRealtime(dependencies: RealtimeDependencies): Realtime {
  const { httpServer, env, logger, redis, offlineAfterMs = 5_000 } = dependencies;
  const accessTokens = createAccessTokens(env.JWT_STAFF_SECRET);
  const portalTokens = createPortalTokens(env.JWT_PORTAL_SECRET);
  const presence = createPresenceStore({ redis, logger });

  const allowAddress = createLimiter({ windowMs: 60_000, limit: 600 });
  /** Browsers do not apply CORS to WebSockets, so the origin is checked here. */
  const mayConnect = ({ headers, socket }: IncomingMessage) =>
    (headers.origin === undefined || env.ALLOWED_ORIGINS.includes(headers.origin)) &&
    allowAddress(socket.remoteAddress);

  const io = new Server(httpServer, {
    path: SOCKET_PATH,
    serveClient: false,
    transports: ['websocket'],
    allowRequest: (request, decide) => decide(null, mayConnect(request)),
    // Clients send IDs and tokens only. Messages go through the API.
    maxHttpBufferSize: 20_000,
    // For connections that never say which channel they want.
    connectTimeout: 10_000,
  });
  io.use((_socket, next) => next(new Error('Choose a channel')));

  const staff: Namespace<StaffClientEvents, StaffServerEvents> = io.of(STAFF_NAMESPACE);
  const portal: Namespace<PortalClientEvents, PortalServerEvents> = io.of(PORTAL_NAMESPACE);

  // --- Staff ---

  const memberOf = ({ tenant }: StaffIdentity) => ({
    organizationId: tenant.organizationId,
    membershipId: tenant.membershipId,
  });
  const memberRoomOf = ({ tenant }: StaffIdentity) =>
    rooms.member(tenant.organizationId, tenant.membershipId);
  const isConnected = (identity: StaffIdentity) => staff.adapter.rooms.has(memberRoomOf(identity));

  const goingOffline = new Map<string, NodeJS.Timeout>();
  function announcePresence(identity: StaffIdentity, now: 'online' | 'offline'): void {
    const { organizationId, membershipId } = memberOf(identity);
    staff
      .to(rooms.staff(organizationId))
      .emit('presence.changed', { person: { kind: 'staff', id: membershipId }, presence: now });
  }

  function startPresence(identity: StaffIdentity): void {
    const room = memberRoomOf(identity);
    const wasLeaving = goingOffline.get(room);
    clearTimeout(wasLeaving);
    goingOffline.delete(room);
    void presence.setOnline([memberOf(identity)]);
    const isFirst = staff.adapter.rooms.get(room)?.size === 1;
    if (isFirst && !wasLeaving) announcePresence(identity, 'online');
  }

  function endPresence(identity: StaffIdentity): void {
    if (isConnected(identity)) return;
    const room = memberRoomOf(identity);
    clearTimeout(goingOffline.get(room));
    const timer = setTimeout(() => {
      goingOffline.delete(room);
      if (isConnected(identity)) return;
      void presence.setOffline(memberOf(identity));
      announcePresence(identity, 'offline');
    }, offlineAfterMs);
    goingOffline.set(room, timer.unref());
  }

  const renewal = setInterval(() => {
    const online = new Map(
      [...staffChannel.sockets.values()].map(({ data }) => [
        memberRoomOf(data.identity),
        memberOf(data.identity),
      ]),
    );
    if (online.size > 0) void presence.setOnline([...online.values()]);
  }, RENEW_EVERY_MS).unref();

  function announceStaffTyping(
    { tenant, name }: StaffIdentity,
    { ticketId, note }: { ticketId: string; note: boolean },
    typing: boolean,
  ): void {
    const { organizationId, membershipId } = tenant;
    const room = rooms.ticket(organizationId, ticketId);
    const person = { kind: 'staff' as const, id: membershipId, name };
    staff
      .to(room)
      .except(rooms.member(organizationId, membershipId))
      .emit('typing.changed', { ticketId, person, note, typing });
    // The customer must not even learn that a note is being written.
    if (!note) portal.to(room).emit('typing.changed', { ticketId, name, typing });
  }

  const staffChannel = staff as unknown as ChannelNamespace<StaffIdentity>;
  const staffTyping = trackTyping<StaffIdentity, { ticketId: string; note: boolean }>(
    announceStaffTyping,
  );
  const { leaveTicket: leaveAsStaff } = openChannel<StaffIdentity, OpenedStaffTicket>(
    staffChannel,
    {
      logger,
      async authenticate(token) {
        const claims = await accessTokens.verify(token);
        if (!claims || !(await sessions.isActive(claims.sessionId, claims.userId))) {
          throw unauthenticated();
        }
        const origin = { ip: undefined, userAgent: undefined, requestId: '' };
        const [opened, user] = await Promise.all([
          access.open(claims.userId, claims.organizationId, origin),
          users.findById(claims.userId),
        ]);
        if (!opened || !user) {
          throw new AppError('WORKSPACE_ACCESS_DENIED', 'You cannot open this workspace.');
        }
        const { sessionId, expiresAt } = claims;
        return { identity: { tenant: opened.tenant, sessionId, name: user.name }, expiresAt };
      },
      organizationOf: ({ tenant }) => tenant.organizationId,
      personalRoomOf: memberRoomOf,
      roomsOf: ({ tenant, sessionId, ...rest }) => [
        rooms.staff(tenant.organizationId),
        memberRoomOf({ tenant, sessionId, ...rest }),
        ...(tenant.role === 'agent' ? [] : [rooms.admins(tenant.organizationId)]),
        ...tenant.teamIds.map((teamId) => rooms.team(tenant.organizationId, teamId)),
        rooms.session(sessionId),
        rooms.user(tenant.userId),
      ],
      fingerprint: ({ tenant, sessionId }) =>
        JSON.stringify([
          tenant.organizationId,
          tenant.membershipId,
          tenant.role,
          tenant.teamIds.toSorted(),
          sessionId,
        ]),
      async openTicket({ tenant }, ticketId) {
        const { version, latestMessageId } = await conversations.openForStaff(tenant, ticketId);
        const room = rooms.ticket(tenant.organizationId, ticketId);
        const customerPresence = portal.adapter.rooms.has(room) ? 'online' : 'offline';
        return { version, latestMessageId, customerPresence };
      },
      onConnected(socket, on) {
        startPresence(socket.data.identity);
        staffTyping.listen(socket, on, typingSchema);
      },
      onTicketLeft: staffTyping.stop,
      onDisconnected: ({ data }) => endPresence(data.identity),
    },
  );

  // --- Customers ---

  const announceCustomerPresence = ({ customer }: CustomerIdentity, ticketId: string) => {
    const { organizationId, customerId } = customer;
    const room = rooms.ticket(organizationId, ticketId);
    staff.to(room).emit('presence.changed', {
      person: { kind: 'customer', id: customerId },
      ticketId,
      presence: portal.adapter.rooms.has(room) ? 'online' : 'offline',
    });
  };

  const portalChannel = portal as unknown as ChannelNamespace<CustomerIdentity>;
  const portalTyping = trackTyping<CustomerIdentity, { ticketId: string }>(
    ({ customer }, { ticketId }, typing) => {
      const { organizationId, customerId, name } = customer;
      const person = { kind: 'customer' as const, id: customerId, name };
      staff
        .to(rooms.ticket(organizationId, ticketId))
        .emit('typing.changed', { ticketId, person, note: false, typing });
    },
  );
  const { leaveTicket: leaveAsCustomer } = openChannel<CustomerIdentity, OpenedTicket>(
    portalChannel,
    {
      logger,
      async authenticate(token) {
        const claims = await portalTokens.verify(token);
        if (!claims || !(await sessions.isActiveForCustomer(claims.sessionId, claims))) {
          throw unauthenticated();
        }
        const customer = await portalAccess.open(claims);
        if (!customer) throw new AppError('NOT_FOUND', 'This page does not exist.');
        const { sessionId, expiresAt } = claims;
        return { identity: { customer, sessionId }, expiresAt };
      },
      organizationOf: ({ customer }) => customer.organizationId,
      personalRoomOf: ({ customer }) =>
        rooms.customer(customer.organizationId, customer.customerId),
      roomsOf: ({ customer, sessionId }) => [
        rooms.customers(customer.organizationId),
        rooms.customer(customer.organizationId, customer.customerId),
        rooms.session(sessionId),
      ],
      fingerprint: ({ customer, sessionId }) =>
        JSON.stringify([customer.organizationId, customer.customerId, sessionId]),
      async openTicket({ customer }, ticketId) {
        const { latestMessageId } = await conversations.openForCustomer(customer, ticketId);
        return { latestMessageId };
      },
      onConnected: (socket, on) => portalTyping.listen(socket, on, ticketTargetSchema),
      onTicketOpened: ({ data }, ticketId) => announceCustomerPresence(data.identity, ticketId),
      onTicketLeft(socket, ticketId) {
        portalTyping.stop(socket, ticketId);
        announceCustomerPresence(socket.data.identity, ticketId);
      },
    },
  );

  // --- What happened elsewhere ---

  function onTicketChanged(event: TicketChanged): void {
    const { organizationId: org, ticketId, number, version, customerId, before, after } = event;
    const saw = audienceOf(org, before);
    const sees = audienceOf(org, after);
    const news = { ticketId, number, version };
    if (sees.length > 0) {
      staff.to(sees).emit(saw.length > 0 ? 'ticket.updated' : 'ticket.created', news);
    }
    const lost = saw.filter((room) => !sees.includes(room));
    if (lost.length > 0) staff.to(lost).except(sees).emit('ticket.removed', news);

    // Whoever has it open and may no longer see it must not receive its next message.
    const room = rooms.ticket(org, ticketId);
    for (const id of [...(staff.adapter.rooms.get(room) ?? [])]) {
      const socket = staffChannel.sockets.get(id);
      if (socket && !canSee(socket.data.identity.tenant, after)) leaveAsStaff(socket, ticketId);
    }
    if (after.deleted) {
      for (const id of [...(portal.adapter.rooms.get(room) ?? [])]) {
        const socket = portalChannel.sockets.get(id);
        if (socket) leaveAsCustomer(socket, ticketId);
      }
    } else if (before && before.status !== after.status) {
      portal
        .to(rooms.customer(org, customerId))
        .emit('ticket.status_changed', { ticketId, status: after.status });
    }
  }

  const listen = <N extends keyof DomainEvents>(
    name: N,
    listener: (event: DomainEvents[N]) => void,
  ) =>
    subscribe(name, listener, (error) =>
      logger.error({ err: error, event: name }, 'A live update failed'),
    );

  const subscriptions = [
    listen('ticket.changed', onTicketChanged),
    listen('message.created', ({ organizationId, customerId, message }) => {
      staff.to(rooms.ticket(organizationId, message.ticketId)).emit('message.created', message);
      if (message.type !== 'public') return;
      portal
        .to(rooms.customer(organizationId, customerId))
        .emit('message.created', toPortalMessage(message));
    }),
    listen('ticket.read', ({ organizationId, ticketId, reader }) => {
      if (reader.kind === 'staff') {
        staff.to(rooms.member(organizationId, reader.id)).emit('ticket.read', { ticketId });
      } else {
        portal.to(rooms.customer(organizationId, reader.id)).emit('ticket.read', { ticketId });
      }
    }),
    listen('notification.created', (event) => {
      const { organizationId, recipient } = event;
      if (isForStaff(event)) {
        const room = rooms.member(organizationId, recipient.id);
        staff.to(room).emit('notification.created', event.notification);
      } else {
        const room = rooms.customer(organizationId, recipient.id);
        portal.to(room).emit('notification.created', event.notification);
      }
    }),
    listen('notifications.read', ({ organizationId, recipient: { kind, id } }) => {
      if (kind === 'staff') staff.to(rooms.member(organizationId, id)).emit('notifications.read');
      else portal.to(rooms.customer(organizationId, id)).emit('notifications.read');
    }),
    // Closed connections open again by themselves, with the rights that the person has now.
    listen('members.access_changed', ({ organizationId, membershipIds }) => {
      // One by one: an empty list of rooms would mean everybody.
      for (const id of membershipIds)
        staff.in(rooms.member(organizationId, id)).disconnectSockets();
    }),
    listen('customer.access_ended', ({ organizationId, customerId }) =>
      portal.in(rooms.customer(organizationId, customerId)).disconnectSockets(),
    ),
    listen('workspace.access_changed', ({ organizationId }) => {
      staff.in(rooms.staff(organizationId)).disconnectSockets();
      portal.in(rooms.customers(organizationId)).disconnectSockets();
    }),
    listen('sessions.ended', (ended) => {
      if ('sessionId' in ended) {
        // The ID does not say whose session it was, and only one of these has anybody in it.
        staff.in(rooms.session(ended.sessionId)).disconnectSockets();
        portal.in(rooms.session(ended.sessionId)).disconnectSockets();
        return;
      }
      const { principal, exceptSessionId } = ended;
      const all =
        principal.principalType === 'user'
          ? staff.in(rooms.user(principal.principalId))
          : portal.in(rooms.customer(principal.organizationId, principal.principalId));
      (exceptSessionId ? all.except(rooms.session(exceptSessionId)) : all).disconnectSockets();
    }),
  ];

  return {
    async close() {
      for (const unsubscribe of subscriptions) unsubscribe();
      clearInterval(renewal);
      // The keys of people who are online now end by themselves, or they connect again.
      await io.close();
      for (const timer of goingOffline.values()) clearTimeout(timer);
    },
  };
}

type NotificationCreated = DomainEvents['notification.created'];
const isForStaff = (
  event: NotificationCreated,
): event is Extract<NotificationCreated, { recipient: { kind: 'staff' } }> =>
  event.recipient.kind === 'staff';

/** Remembers who is typing, so that leaving a ticket or closing the tab also stops it. */
function trackTyping<I, Target extends { ticketId: string }>(
  announce: (identity: I, target: Target, typing: boolean) => void,
) {
  const typing = new WeakMap<ChannelSocket<I>, Map<string, Target>>();

  function stop(socket: ChannelSocket<I>, ticketId: string): void {
    const targets = typing.get(socket);
    const target = targets?.get(ticketId);
    if (!target) return;
    targets?.delete(ticketId);
    announce(socket.data.identity, target, false);
  }

  return {
    stop,
    listen(socket: ChannelSocket<I>, on: Listen, schema: Parameters<typeof on<Target>>[1]): void {
      const targets = new Map<string, Target>();
      typing.set(socket, targets);
      on('typing.start', schema, (target) => {
        // Only in a ticket that was opened, because opening it checked the access.
        if (!socket.data.openTickets.has(target.ticketId)) return;
        targets.set(target.ticketId, target);
        announce(socket.data.identity, target, true);
      });
      on('typing.stop', schema, ({ ticketId }) => stop(socket, ticketId));
    },
  };
}
