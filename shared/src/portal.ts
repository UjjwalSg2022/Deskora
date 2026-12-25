import { z } from 'zod';
import type { Attachment } from './attachments';
import {
  attachmentIds,
  commaList,
  company,
  email,
  hasChanges,
  NO_CHANGES,
  objectId,
  pageLimit,
  pageNumber,
  personName,
  phone,
  ticketDescription,
  ticketSubject,
} from './fields';
import type { CategoryRef } from './taxonomy';
import { TICKET_STATUSES, type RatingScore, type TicketRating, type TicketStatus } from './tickets';

export const portalRegisterSchema = z.strictObject({ name: personName, email });
/** Null clears a field. The email is missing on purpose, as it is for staff. */
export const updatePortalProfileSchema = z
  .strictObject({
    name: personName.optional(),
    phone: phone.nullable().optional(),
    company: company.nullable().optional(),
    emailNotifications: z.boolean().optional(),
  })
  .refine(hasChanges, NO_CHANGES);

export const listPortalTicketsSchema = z.strictObject({
  status: commaList(TICKET_STATUSES).optional(),
  page: pageNumber,
  limit: pageLimit,
});
/** A customer cannot choose a priority, a team or an agent. */
export const createPortalTicketSchema = z.strictObject({
  subject: ticketSubject,
  description: ticketDescription,
  categoryId: objectId.optional(),
  attachmentIds,
});
export const rateTicketSchema = z.strictObject({
  score: z
    .number('Choose from 1 to 5.')
    .int()
    .min(1, 'Choose from 1 to 5.')
    .max(5, 'Choose from 1 to 5.')
    .transform((score) => score as RatingScore),
  comment: z.string().trim().max(1_000, 'Enter at most 1,000 characters.').optional(),
});

export type PortalRegisterInput = z.infer<typeof portalRegisterSchema>;
export type UpdatePortalProfileInput = z.infer<typeof updatePortalProfileSchema>;
export type ListPortalTicketsQuery = z.infer<typeof listPortalTicketsSchema>;
export type CreatePortalTicketInput = z.infer<typeof createPortalTicketSchema>;
export type RateTicketInput = z.infer<typeof rateTicketSchema>;

/** What anybody may know about a workspace. */
export interface PortalInfo {
  name: string;
  slug: string;
}

export interface PortalProfile {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  company: string | null;
  emailNotifications: boolean;
}

export interface PortalSignInResult {
  accessToken: string;
  customer: PortalProfile;
}
export interface PortalRefreshResult {
  accessToken: string;
}

export interface PortalTicketSummary {
  id: string;
  number: number;
  subject: string;
  status: TicketStatus;
  category: CategoryRef | null;
  unreadCount: number;
  createdAt: string;
  /** Not the time of the last change, because internal notes move that too. */
  lastMessageAt: string | null;
}
export interface PortalTicket extends PortalTicketSummary {
  description: string;
  agentName: string | null;
  attachments: Attachment[];
  rating: TicketRating | null;
  canReply: boolean;
  canRate: boolean;
}
