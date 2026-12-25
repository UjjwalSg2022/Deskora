import {
  listTicketsSchema,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  UNRESOLVED_STATUSES,
  type TicketPriority,
  type TicketStatus,
} from '@deskora/shared';
import type { TicketListParams } from './ticket-api';

const ACTIVE = UNRESOLVED_STATUSES.join(',');

/** The tabs above the list. Each one is a starting point that the filters narrow down. */
export const VIEWS = {
  active: { label: 'Active', params: { status: ACTIVE } },
  mine: { label: 'Assigned to me', params: { status: ACTIVE, assignedAgentId: 'me' } },
  unassigned: { label: 'Unassigned', params: { status: ACTIVE, assignedAgentId: 'unassigned' } },
  overdue: { label: 'Overdue', params: { sla: 'breached' } },
  all: { label: 'All', params: {} },
  deleted: { label: 'Deleted', params: { deleted: 'true' } },
} satisfies Record<string, { label: string; params: TicketListParams }>;
export type TicketView = keyof typeof VIEWS;

export const SORTS = {
  '-updatedAt': 'Last changed',
  '-createdAt': 'Newest first',
  createdAt: 'Oldest first',
  '-priorityRank': 'Highest priority',
  dueAt: 'Next deadline first',
};

export interface TicketFilters {
  view: TicketView;
  q: string;
  status: TicketStatus[];
  priority: TicketPriority[];
  agent: string;
  team: string;
  category: string;
  tag: string;
  /** Calendar days, such as 2026-12-24. */
  from: string;
  to: string;
  sort: keyof typeof SORTS;
  page: number;
}

const list = <T extends string>(text: string | null, allowed: readonly T[]) =>
  allowed.filter((value) => (text ?? '').split(',').includes(value));
const id = (text: string | null) => (/^[0-9a-f]{24}$/.test(text ?? '') ? (text ?? '') : '');
const day = (text: string | null) =>
  /^\d{4}-\d{2}-\d{2}$/.test(text ?? '') && !Number.isNaN(Date.parse(text ?? ''))
    ? (text ?? '')
    : '';
const key = <T extends object>(text: string | null, options: T, fallback: keyof T) =>
  text && Object.hasOwn(options, text) ? (text as keyof T) : fallback;

/** Reads the address. Anything a person mistyped there is ignored. */
export const readFilters = (params: URLSearchParams): TicketFilters => ({
  view: key(params.get('view'), VIEWS, 'active'),
  q: (params.get('q') ?? '').slice(0, 100),
  status: list(params.get('status'), TICKET_STATUSES),
  priority: list(params.get('priority'), TICKET_PRIORITIES),
  agent: id(params.get('agent')),
  team: id(params.get('team')),
  category: id(params.get('category')),
  tag: id(params.get('tag')),
  from: day(params.get('from')),
  to: day(params.get('to')),
  sort: key(params.get('sort'), SORTS, '-updatedAt'),
  page: Math.max(1, Math.min(10_000, Math.trunc(Number(params.get('page')) || 1))),
});

/** Writes the address, and leaves out everything that has its usual value. */
export function writeFilters(filters: TicketFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(filters)) {
    const text = String(value);
    const usual =
      text === '' ||
      (name === 'view' && text === 'active') ||
      (name === 'sort' && text === '-updatedAt') ||
      (name === 'page' && text === '1');
    if (!usual) params.set(name, text);
  }
  return params;
}

/** A calendar day on this device, as the exact moment that the API expects. */
const startOf = (date: string) => new Date(`${date}T00:00:00`).toISOString();
const endOf = (date: string) => new Date(`${date}T23:59:59.999`).toISOString();

/** The address in the words of the API. */
export function toApiParams(filters: TicketFilters): TicketListParams {
  const { view, q, status, priority, agent, team, category, tag, from, to, sort, page } = filters;
  const search = q.trim();
  return {
    // A single letter would be refused, so the search starts at the second.
    ...(listTicketsSchema.shape.q.safeParse(search).success && { q: search }),
    ...VIEWS[view].params,
    ...(status.length > 0 && { status: status.join(',') }),
    ...(priority.length > 0 && { priority: priority.join(',') }),
    ...(agent && view !== 'mine' && view !== 'unassigned' && { assignedAgentId: agent }),
    ...(team && { assignedTeamId: team }),
    ...(category && { categoryId: category }),
    ...(tag && { tagId: tag }),
    ...(from && { createdFrom: startOf(from) }),
    ...(to && { createdTo: endOf(to) }),
    sort,
    page,
  };
}

/** Filters besides the view, the order and the page. */
export const hasFilters = (filters: TicketFilters) => {
  const { q, status, priority, agent, team, category, tag, from, to } = filters;
  return [q, status, priority, agent, team, category, tag, from, to].some(
    (value) => value.length > 0,
  );
};
