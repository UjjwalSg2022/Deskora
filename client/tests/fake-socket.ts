import type { PortalServerEvents, SocketReply, StaffServerEvents } from '@deskora/shared';
import { act } from '@testing-library/react';

type Listener = (...input: never[]) => void;
type Answers = Record<string, (input: unknown) => SocketReply<object> | undefined>;

/** Stands in for a connection of Socket.io. A test decides what the server does. */
class FakeSocket {
  connected = false;
  /** True while Socket.io would try again by itself. */
  active = false;
  attempts = 0;
  sent: { event: string; input: unknown }[] = [];
  answers: Answers = {
    'ticket.open': () => ({
      ok: true,
      version: 1,
      latestMessageId: null,
      customerPresence: 'offline',
    }),
    'auth.refresh': () => ({ ok: true }),
  };
  private listeners = new Map<string, Set<Listener>>();

  constructor(private options: { auth: (send: (data: { token: string }) => void) => void }) {}

  on(event: string, listener: Listener) {
    this.listeners.set(event, (this.listeners.get(event) ?? new Set()).add(listener));
  }
  off(event: string, listener: Listener) {
    this.listeners.get(event)?.delete(listener);
  }
  connect() {
    this.active = true;
    this.attempts += 1;
  }
  disconnect() {
    this.active = false;
    this.connected = false;
  }
  emit(event: string, input: unknown, reply?: (answer: SocketReply<object>) => void) {
    this.sent.push({ event, input });
    const answer = this.answers[event]?.(input);
    if (answer) reply?.(answer);
  }

  private tell(event: string, ...input: unknown[]) {
    act(() => {
      for (const listener of [...(this.listeners.get(event) ?? [])]) {
        listener(...(input as never[]));
      }
    });
  }

  /** The token that the next attempt would send. */
  token(): string {
    let token = '';
    this.options.auth((data) => (token = data.token));
    return token;
  }
  accept() {
    this.connected = true;
    this.tell('connect');
  }
  refuse(code: string) {
    this.active = false;
    this.tell('connect_error', Object.assign(new Error(code), { data: { code } }));
  }
  /** The server ends it, or the network fails and Socket.io tries again. */
  drop(reason: 'io server disconnect' | 'transport close') {
    this.connected = false;
    this.active = reason === 'transport close';
    this.tell('disconnect', reason);
  }
  receive<E extends keyof StaffServerEvents>(event: E, ...input: Parameters<StaffServerEvents[E]>) {
    this.tell(event, ...input);
  }
  /** The same for a connection of a customer. */
  receiveInPortal<E extends keyof PortalServerEvents>(
    event: E,
    ...input: Parameters<PortalServerEvents[E]>
  ) {
    this.tell(event, ...input);
  }
  sentOf(event: string): unknown[] {
    return this.sent.filter((item) => item.event === event).map(({ input }) => input);
  }
}

let sockets: FakeSocket[] = [];

export function openFakeSocket(
  _address: string,
  options: ConstructorParameters<typeof FakeSocket>[0],
) {
  const socket = new FakeSocket(options);
  sockets.push(socket);
  return socket;
}

/** The connection of the workspace that was opened last. */
export function socketNow(): FakeSocket {
  const socket = sockets.at(-1);
  if (!socket) throw new Error('No live connection was opened');
  return socket;
}
export const noSocket = () => sockets.length === 0;
export const forgetSockets = () => void (sockets = []);
