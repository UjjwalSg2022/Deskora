import {
  allowedTransitions,
  permissionsOf,
  type ApiErrorDetail,
  type CurrentUser,
  type ErrorCode,
  type Message,
  type Role,
  type SlaClock,
  type SlaPolicy,
  type TicketDetail,
  type WorkspaceSummary,
} from '@deskora/shared';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, type RouteObject } from 'react-router';
import { App } from '../src/app/App';
import { routes } from '../src/app/routes';
import { createStore } from '../src/app/store';
import { apiServer } from './api-server';

/** A MongoDB ID that ends in the given number. */
export const idOf = (number: number) => number.toString(16).padStart(24, '0');

export const url = (path: string) => `*/api/v1${path}`;
export const ok = (data: unknown, meta?: object) => HttpResponse.json({ data, meta });
export const noContent = () => new HttpResponse(null, { status: 204 });
export const page = (data: unknown[]) =>
  ok(data, { page: 1, limit: 25, total: data.length, totalPages: data.length ? 1 : 0 });
/** Newest first, like the API. */
export const messagePage = (messages: Message[], nextCursor: string | null = null) =>
  ok(messages, { nextCursor, hasMore: nextCursor !== null });
export const fail = (
  status: number,
  code: ErrorCode,
  message: string = code,
  details?: ApiErrorDetail[],
) => HttpResponse.json({ error: { code, message, details, requestId: 'req_1' } }, { status });

/** Only the part in the middle is ever read by the browser. */
export const tokenFor = (userId: string, claims: object = {}) =>
  `h.${btoa(JSON.stringify({ sub: userId, ...claims }))}.s`;

export const ASHA = { id: idOf(1), name: 'Asha Rao', email: 'asha@example.com', timezone: null };
export const MY_MEMBERSHIP = idOf(11);
const TEAM = { id: idOf(21), name: 'Billing' };

export const workspace = (changes: Partial<WorkspaceSummary> = {}): WorkspaceSummary => ({
  id: idOf(31),
  name: 'Acme',
  slug: 'acme',
  status: 'active',
  role: 'owner',
  membershipId: MY_MEMBERSHIP,
  ...changes,
});

export const me = (role: Role = 'owner', changes: Partial<CurrentUser> = {}): CurrentUser => ({
  user: ASHA,
  workspaces: [workspace({ role })],
  activeWorkspaceId: idOf(31),
  permissions: permissionsOf({ role, adminsCanManageSla: false }),
  ...changes,
});

export const ticket = (changes: Partial<TicketDetail> = {}): TicketDetail => {
  const base: TicketDetail = {
    id: idOf(41),
    number: 1001,
    subject: 'Invoice shows the old address',
    description: 'Please correct the address.',
    status: 'open',
    priority: 'high',
    category: null,
    tags: [],
    team: TEAM,
    assignee: null,
    customer: { id: idOf(51), name: 'Tom Becker', email: 'tom@example.com', company: null },
    channel: 'staff',
    createdAt: '2026-12-24T08:00:00.000Z',
    updatedAt: '2026-12-24T08:00:00.000Z',
    lastMessageAt: null,
    unreadCount: 0,
    sla: null,
    attachments: [],
    rating: null,
    deletedAt: null,
    resolvedAt: null,
    closedAt: null,
    reopenCount: 0,
    allowedTransitions: [],
    version: 1,
    ...changes,
  };
  return {
    ...base,
    allowedTransitions: allowedTransitions(base.status, base.assignee !== null),
  };
};

const MINUTE = 60_000;
/** A promise that ends in the given number of minutes. A negative number is in the past. */
export const clock = (dueIn: number, changes: Partial<SlaClock> = {}): SlaClock => ({
  targetMinutes: 60,
  state: 'running',
  warnAt: new Date(Date.now() + (dueIn - 12) * MINUTE).toISOString(),
  dueAt: new Date(Date.now() + dueIn * MINUTE).toISOString(),
  metAt: null,
  breachedAt: null,
  remainingMinutes: null,
  ...changes,
});
export const pausedClock = (changes: Partial<SlaClock> = {}): SlaClock =>
  clock(0, { state: 'paused', warnAt: null, dueAt: null, remainingMinutes: 90, ...changes });

export const policy = (changes: Partial<SlaPolicy> = {}): SlaPolicy => ({
  id: idOf(61),
  name: 'Standard',
  isDefault: true,
  hoursMode: 'business',
  targets: {
    low: { firstResponseMinutes: 480, resolutionMinutes: 2880 },
    medium: { firstResponseMinutes: 240, resolutionMinutes: 1440 },
    high: { firstResponseMinutes: 60, resolutionMinutes: 480 },
    urgent: { firstResponseMinutes: 30, resolutionMinutes: 240 },
  },
  escalation: { notifyTeamLead: true, notifyAdmins: true, raisePriority: false },
  ...changes,
});

let messageCounter = 0;
export const message = (changes: Partial<Message> = {}): Message => {
  messageCounter += 1;
  return {
    id: idOf(10_000 + messageCounter),
    ticketId: idOf(41),
    type: 'public',
    author: { kind: 'customer', id: idOf(51), name: 'Tom Becker' },
    body: `Message ${messageCounter}`,
    attachments: [],
    clientMessageId: `client-${messageCounter}`,
    createdAt: new Date(Date.UTC(2026, 11, 24, 9, messageCounter)).toISOString(),
    ...changes,
  };
};

/** A browser that has a session. Tests add the requests that they are about. */
export function signIn(current: CurrentUser = me()): void {
  apiServer.use(
    http.post(url('/auth/refresh'), () =>
      ok({ accessToken: tokenFor(ASHA.id), activeWorkspaceId: current.activeWorkspaceId }),
    ),
    http.get(url('/auth/me'), () => ok(current)),
    http.get(url('/tickets/counts'), () =>
      ok({
        mine: 0,
        unassigned: 0,
        overdue: 0,
        byStatus: { open: 0, in_progress: 0, pending: 0, resolved: 0, closed: 0 },
      }),
    ),
    http.get(url('/tickets'), () => page([])),
    http.get(url('/teams'), () =>
      ok([
        {
          ...TEAM,
          description: null,
          leadMembershipId: null,
          isDefault: true,
          archivedAt: null,
          memberCount: 1,
        },
      ]),
    ),
    http.get(url('/tags'), () => ok([])),
    http.get(url('/categories'), () => ok([])),
    http.get(url('/sla-policies'), () => ok([policy()])),
    http.get(url('/notifications'), () => ok([], { nextCursor: null, hasMore: false })),
    http.get(url('/notifications/unread-count'), () => ok({ count: 0 })),
    http.get(url('/workspaces/:id/members'), () => page([])),
    http.get(url('/tickets/:id/messages'), () => messagePage([])),
    http.post(url('/tickets/:id/read'), noContent),
    http.get(url('/tickets/:id/activity'), () => ok([], { nextCursor: null, hasMore: false })),
  );
}

export const nobodySignedIn = () =>
  apiServer.use(http.post(url('/auth/refresh'), () => fail(401, 'REFRESH_INVALID')));

/** Serves one ticket, in the list and by its ID. The function lets it change later. */
export const serveTicket = (current: () => TicketDetail) =>
  apiServer.use(
    http.get(url('/tickets'), () => page([current()])),
    http.get(url('/tickets/:id'), ({ params }) =>
      params.id === current().id ? ok(current()) : undefined,
    ),
  );

export function openApp(path: string, routeList: RouteObject[] = routes) {
  const router = createMemoryRouter(routeList, { initialEntries: [path] });
  const store = createStore();
  render(<App store={store} router={router} />);
  return { router, store, user: userEvent.setup(), path: () => router.state.location.pathname };
}
