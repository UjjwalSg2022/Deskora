import {
  refreshAuthSchema,
  ticketTargetSchema,
  type ConnectionRefusal,
  type ErrorCode,
  type SocketReply,
} from '@deskora/shared';
import type { Logger } from 'pino';
import type { DefaultEventsMap, Namespace, Socket } from 'socket.io';
import type { ZodType } from 'zod';
import { AppError } from '../utils/app-error';
import { createLimiter } from './limiter';
import { rooms } from './rooms';

/** A person who keeps dozens of tabs open is fine. Hundreds of connections are a mistake. */
const MAX_CONNECTIONS = 50;
const MAX_OPEN_TICKETS = 20;

interface ChannelData<I> {
  identity: I;
  /** Tickets that this tab wants to follow. */
  openTickets: Set<string>;
}

/** Without event types, because the two channels have different ones. */
export type ChannelSocket<I> = Socket<
  DefaultEventsMap,
  DefaultEventsMap,
  DefaultEventsMap,
  ChannelData<I>
>;
export type ChannelNamespace<I> = Namespace<
  DefaultEventsMap,
  DefaultEventsMap,
  DefaultEventsMap,
  ChannelData<I>
>;

export interface ChannelOptions<I, Opened extends object> {
  logger: Logger;
  /** The same checks as for a request. Throws an AppError if the person may not connect. */
  authenticate: (token: string) => Promise<{ identity: I; expiresAt: Date }>;
  organizationOf: (identity: I) => string;
  /** The room that holds all connections of this person. */
  personalRoomOf: (identity: I) => string;
  /** Everything that a connection may receive without opening a ticket. */
  roomsOf: (identity: I) => string[];
  /** Two connections with the same text have the same rights. */
  fingerprint: (identity: I) => string;
  /** Throws an AppError if the person may not see the ticket. */
  openTicket: (identity: I, ticketId: string) => Promise<Opened>;
  onConnected?: (socket: ChannelSocket<I>, on: Listen) => void;
  onDisconnected?: (socket: ChannelSocket<I>) => void;
  onTicketOpened?: (socket: ChannelSocket<I>, ticketId: string) => void;
  onTicketLeft?: (socket: ChannelSocket<I>, ticketId: string) => void;
}

/** Listens for an event of the client. The input is checked and the answer is sent back. */
export type Listen = <T>(
  event: string,
  schema: ZodType<T>,
  run: (input: T) => object | void | Promise<object | void>,
) => void;

function refusal(code: ErrorCode): Error {
  return Object.assign(new Error(code), { data: { code } satisfies ConnectionRefusal });
}

/**
 * What staff and customer connections have in common: who may connect and for how long,
 * which rooms they are in, and opening a ticket.
 */
export function openChannel<I, Opened extends object>(
  namespace: ChannelNamespace<I>,
  options: ChannelOptions<I, Opened>,
): { leaveTicket: (socket: ChannelSocket<I>, ticketId: string) => void } {
  const { logger, authenticate, fingerprint } = options;

  const codeOf = (error: unknown): ErrorCode => {
    if (error instanceof AppError) return error.code;
    logger.error({ err: error }, 'A live connection failed');
    return 'INTERNAL_ERROR';
  };
  const roomOf = (socket: ChannelSocket<I>, ticketId: string) =>
    rooms.ticket(options.organizationOf(socket.data.identity), ticketId);

  function leaveTicket(socket: ChannelSocket<I>, ticketId: string): void {
    if (!socket.data.openTickets.delete(ticketId)) return;
    void socket.leave(roomOf(socket, ticketId));
    options.onTicketLeft?.(socket, ticketId);
  }

  async function openTicket(socket: ChannelSocket<I>, ticketId: string): Promise<Opened> {
    const { identity, openTickets } = socket.data;
    if (openTickets.size >= MAX_OPEN_TICKETS) {
      throw new AppError('RATE_LIMITED', 'Too many tickets are open.');
    }
    await options.openTicket(identity, ticketId);
    if (!socket.connected) throw new AppError('UNAUTHENTICATED', 'The connection has ended.');
    openTickets.add(ticketId);
    void socket.join(roomOf(socket, ticketId));
    try {
      // Again, because the ticket may have moved away between the check and the join.
      const opened = await options.openTicket(identity, ticketId);
      if (openTickets.has(ticketId)) options.onTicketOpened?.(socket, ticketId);
      return opened;
    } catch (error) {
      leaveTicket(socket, ticketId);
      throw error;
    }
  }

  namespace.use((socket, next) => {
    const { token } = socket.handshake.auth as { token?: unknown };
    if (typeof token !== 'string') return next(refusal('UNAUTHENTICATED'));
    authenticate(token)
      .then(({ identity, expiresAt }) => {
        const connections = namespace.adapter.rooms.get(options.personalRoomOf(identity));
        if ((connections?.size ?? 0) >= MAX_CONNECTIONS) return next(refusal('RATE_LIMITED'));
        socket.data = { identity, openTickets: new Set() };
        // The connection must not outlive the token that opened it.
        endAt(socket, expiresAt);
        next();
      })
      .catch((error: unknown) => next(refusal(codeOf(error))));
  });

  const timers = new WeakMap<ChannelSocket<I>, NodeJS.Timeout>();
  function endAt(socket: ChannelSocket<I>, expiresAt: Date): void {
    clearTimeout(timers.get(socket));
    const remaining = Math.max(0, expiresAt.getTime() - Date.now());
    timers.set(socket, setTimeout(() => socket.disconnect(), remaining).unref());
  }

  /** Checks the token again. The connection ends if the person or their rights are different. */
  async function renew(socket: ChannelSocket<I>, token: string): Promise<void> {
    try {
      const { identity, expiresAt } = await authenticate(token);
      if (fingerprint(identity) !== fingerprint(socket.data.identity)) {
        throw new AppError('UNAUTHENTICATED', 'Your access has changed.');
      }
      socket.data.identity = identity;
      if (socket.connected) endAt(socket, expiresAt);
    } catch (error) {
      socket.disconnect();
      throw error;
    }
  }

  namespace.on('connection', (socket) => {
    const allow = createLimiter({ windowMs: 10_000, limit: 60 });
    const on: Listen = (event, schema, run) => {
      socket.on(event, (input: unknown, reply: unknown) => {
        const answer = (message: SocketReply) => {
          if (typeof reply === 'function') (reply as (value: SocketReply) => void)(message);
        };
        if (!allow()) return answer({ ok: false, code: 'RATE_LIMITED' });
        const parsed = schema.safeParse(input);
        if (!parsed.success) return answer({ ok: false, code: 'VALIDATION_ERROR' });
        Promise.resolve()
          .then(() => run(parsed.data))
          .then((result) => answer({ ok: true, ...result }))
          .catch((error: unknown) => answer({ ok: false, code: codeOf(error) }));
      });
    };

    // One after the other: leaving right after opening must not overtake it.
    let last: Promise<unknown> = Promise.resolve();
    const inOrder = <T>(work: () => T | Promise<T>): Promise<T> => {
      const result = last.then(work);
      last = result.catch(() => undefined);
      return result;
    };

    void socket.join(options.roomsOf(socket.data.identity));
    options.onConnected?.(socket, on);

    on('ticket.open', ticketTargetSchema, ({ ticketId }) =>
      inOrder(() => openTicket(socket, ticketId)),
    );
    on('ticket.leave', ticketTargetSchema, ({ ticketId }) =>
      inOrder(() => leaveTicket(socket, ticketId)),
    );
    on('auth.refresh', refreshAuthSchema, ({ token }) => renew(socket, token));

    socket.on('disconnect', () => {
      clearTimeout(timers.get(socket));
      for (const ticketId of [...socket.data.openTickets]) leaveTicket(socket, ticketId);
      options.onDisconnected?.(socket);
    });

    // Someone may have lost access after the first check and before the rooms were joined.
    const { token } = socket.handshake.auth as { token: string };
    renew(socket, token).catch((error: unknown) => {
      logger.debug({ code: codeOf(error) }, 'Access changed while connecting');
    });
  });

  return { leaveTicket };
}
