import { z } from 'zod';
import type { Attachment } from './attachments';
import {
  attachmentIds,
  commaList,
  cursorLimit,
  email,
  hasChanges,
  NO_CHANGES,
  objectId,
  objectIds,
  pageLimit,
  pageNumber,
  personName,
  ticketDescription as description,
  ticketSubject as subject,
} from './fields';
import type { TicketSla } from './sla';
import type { CategoryRef, Tag } from './taxonomy';
import type { TeamRef } from './teams';

export const TICKET_STATUSES = ['open', 'in_progress', 'pending', 'resolved', 'closed'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

/** Work that is not finished yet. */
export const UNRESOLVED_STATUSES = ['open', 'in_progress', 'pending'] as const;

/** The lifecycle in docs/blueprint/02-features.md. Closed is final. */
export const TICKET_TRANSITIONS: Readonly<Record<TicketStatus, readonly TicketStatus[]>> = {
  open: ['in_progress', 'pending', 'resolved'],
  in_progress: ['open', 'pending', 'resolved'],
  pending: ['open', 'in_progress', 'resolved'],
  resolved: ['open', 'closed'],
  closed: [],
};

export const canTransition = (from: TicketStatus, to: TicketStatus): boolean =>
  TICKET_TRANSITIONS[from].includes(to);

/** What a person can choose now. In Progress means that someone is working on it. */
export const allowedTransitions = (from: TicketStatus, hasAssignee: boolean): TicketStatus[] =>
  TICKET_TRANSITIONS[from].filter((to) => to !== 'in_progress' || hasAssignee);

export const MAX_TAGS = 10;

const tagIds = objectIds(MAX_TAGS);
const priority = z.enum(TICKET_PRIORITIES);
const status = z.enum(TICKET_STATUSES);
/** The version the person was looking at. A newer one means that someone else was faster. */
const version = z.number().int().min(1);

const moment = z.iso.datetime({
  offset: true,
  error: 'Use a time such as 2026-12-24T00:00:00+05:30.',
});

export const listTicketsSchema = z.strictObject({
  q: z.string().trim().min(2, 'Enter at least 2 characters.').max(100).optional(),
  status: commaList(TICKET_STATUSES).optional(),
  priority: commaList(TICKET_PRIORITIES).optional(),
  assignedAgentId: z.union([z.enum(['me', 'unassigned']), objectId]).optional(),
  assignedTeamId: objectId.optional(),
  categoryId: objectId.optional(),
  tagId: objectId.optional(),
  customerId: objectId.optional(),
  createdFrom: moment.optional(),
  createdTo: moment.optional(),
  deleted: z.literal('true').optional(),
  /** `breached` means overdue now. A promise that was kept late no longer counts. */
  sla: z.enum(['due_soon', 'breached']).optional(),
  sort: z
    .enum([
      'updatedAt',
      '-updatedAt',
      'createdAt',
      '-createdAt',
      'priorityRank',
      '-priorityRank',
      // The next deadline first. Tickets without a running clock come last.
      'dueAt',
    ])
    .default('-updatedAt'),
  page: pageNumber,
  limit: pageLimit,
});

export const createTicketSchema = z
  .strictObject({
    subject,
    description,
    customerId: objectId.optional(),
    customer: z.strictObject({ name: personName, email }).optional(),
    categoryId: objectId.optional(),
    tagIds: tagIds.optional(),
    priority: priority.optional(),
    assignedTeamId: objectId.optional(),
    assignedAgentId: objectId.optional(),
    attachmentIds,
  })
  .refine((input) => (input.customerId === undefined) !== (input.customer === undefined), {
    path: ['customerId'],
    message: 'Choose a customer, or enter a name and email.',
  });

export const updateTicketSchema = z
  .strictObject({
    version,
    subject: subject.optional(),
    description: description.optional(),
    categoryId: objectId.nullable().optional(),
    tagIds: tagIds.optional(),
    priority: priority.optional(),
  })
  .refine((input) => hasChanges({ ...input, version: undefined }), NO_CHANGES);

const assignment = {
  assignedTeamId: objectId.optional(),
  /** Null takes the ticket away from its agent. */
  assignedAgentId: objectId.nullable().optional(),
};
const hasAssignment = (input: { assignedTeamId?: string; assignedAgentId?: string | null }) =>
  input.assignedTeamId !== undefined || input.assignedAgentId !== undefined;
const NO_ASSIGNMENT = { message: 'Choose a team or an agent.' };

export const assignTicketSchema = z
  .strictObject({ version, ...assignment })
  .refine(hasAssignment, NO_ASSIGNMENT);
export const changeTicketStatusSchema = z.strictObject({ version, status });

export const bulkTicketsSchema = z.strictObject({
  ticketIds: objectIds(100).refine((ids) => ids.length > 0, 'Choose at least one ticket.'),
  action: z.discriminatedUnion('type', [
    z
      .strictObject({ type: z.literal('assign'), ...assignment })
      .refine(hasAssignment, NO_ASSIGNMENT),
    z.strictObject({ type: z.literal('status'), status }),
    z.strictObject({ type: z.literal('priority'), priority }),
    z.strictObject({
      type: z.literal('add_tags'),
      tagIds: tagIds.refine((ids) => ids.length > 0, 'Choose at least one tag.'),
    }),
    z.strictObject({ type: z.literal('delete') }),
  ]),
});

export const listActivitySchema = z.strictObject({
  cursor: z.string().max(200).optional(),
  limit: cursorLimit,
});

export type ListTicketsQuery = z.infer<typeof listTicketsSchema>;
export type CreateTicketInput = z.infer<typeof createTicketSchema>;
export type UpdateTicketInput = z.infer<typeof updateTicketSchema>;
export type AssignTicketInput = z.infer<typeof assignTicketSchema>;
export type ChangeTicketStatusInput = z.infer<typeof changeTicketStatusSchema>;
export type BulkTicketsInput = z.infer<typeof bulkTicketsSchema>;
export type ListActivityQuery = z.infer<typeof listActivitySchema>;

export interface PersonRef {
  id: string;
  name: string;
}

export interface TicketSummary {
  id: string;
  number: number;
  subject: string;
  status: TicketStatus;
  priority: TicketPriority;
  category: CategoryRef | null;
  tags: Tag[];
  team: TeamRef;
  assignee: PersonRef | null;
  customer: PersonRef;
  createdAt: string;
  updatedAt: string;
  /** The latest public message. Notes do not count. */
  lastMessageAt: string | null;
  /** Messages and notes by other people that the caller has not read. */
  unreadCount: number;
  /** Null for tickets from before SLA policies existed. */
  sla: TicketSla | null;
  deletedAt: string | null;
  version: number;
}

export const RATING_SCORES = [1, 2, 3, 4, 5] as const;
export type RatingScore = (typeof RATING_SCORES)[number];
export interface TicketRating {
  score: RatingScore;
  comment: string | null;
  createdAt: string;
}

export interface TicketDetail extends Omit<TicketSummary, 'customer'> {
  description: string;
  customer: PersonRef & { email: string; company: string | null };
  channel: 'portal' | 'staff';
  /** Those of the description. Messages have their own. */
  attachments: Attachment[];
  rating: TicketRating | null;
  resolvedAt: string | null;
  closedAt: string | null;
  reopenCount: number;
  allowedTransitions: TicketStatus[];
}

export interface TicketCounts {
  /** Unresolved tickets assigned to the caller. */
  mine: number;
  /** Unresolved tickets that nobody has claimed. */
  unassigned: number;
  /** Unresolved tickets with a broken promise that is still open. */
  overdue: number;
  byStatus: Record<TicketStatus, number>;
}

export const TICKET_ACTIVITY_TYPES = [
  'created',
  'status_changed',
  'reopened',
  'assigned',
  'transferred',
  'priority_changed',
  'category_changed',
  'tags_changed',
  'details_edited',
  'deleted',
  'restored',
  'sla_warned',
  'sla_breached',
  'escalated',
  'rated',
] as const;
export type TicketActivityType = (typeof TICKET_ACTIVITY_TYPES)[number];

export interface TicketActivity {
  id: string;
  type: TicketActivityType;
  actor: { kind: 'staff' | 'customer' | 'system'; id: string | null; name: string | null };
  /** IDs and short values only. */
  changes: { field: string; from: unknown; to: unknown }[];
  createdAt: string;
}

export interface BulkTicketResult {
  id: string;
  ok: boolean;
  error?: { code: string; message: string };
}
