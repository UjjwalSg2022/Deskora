import type {
  PortalTicket,
  PortalTicketSummary,
  TicketRating,
  TicketStatus,
} from '@deskora/shared';
import type { CustomerContext } from '../../tenancy/customer-context';
import { customerActor } from '../../tenancy/history-fields';
import type { TenantScope } from '../../tenancy/tenant-context';
import * as attachments from '../attachments/attachment-records.service';
import * as messages from '../conversations/message-records.service';
import * as taxonomy from '../taxonomy/taxonomy-records.service';
import type { TicketRatingDocument } from './ticket-rating.model';
import type { TicketDocument } from './ticket.model';
import * as repository from './ticket.repository';
import { findStaffNames } from './staff-names';

export const isRateable = (status: TicketStatus) => status === 'resolved' || status === 'closed';

export const toRating = ({ score, comment, createdAt }: TicketRatingDocument): TicketRating => ({
  score,
  comment: comment ?? null,
  createdAt: createdAt.toISOString(),
});

export async function findRating(
  tenant: TenantScope,
  ticketId: string,
): Promise<TicketRating | null> {
  const rating = await repository.findRating(tenant, ticketId);
  return rating && toRating(rating);
}

/**
 * For customers. The fields are listed one by one, so a new internal field cannot reach them
 * by accident. The SLA, the priority, the team and the tags are left out on purpose.
 */
export async function toPortalSummaries(
  customer: CustomerContext,
  tickets: TicketDocument[],
): Promise<PortalTicketSummary[]> {
  const categoryIds = tickets.flatMap(({ categoryId }) => categoryId?.toString() ?? []);
  const [categories, unread] = await Promise.all([
    taxonomy.findCategories(customer, [...new Set(categoryIds)]),
    messages.countUnread(
      customer,
      customerActor(customer),
      tickets.map(({ id }) => id),
    ),
  ]);
  // Staff can choose a category that customers cannot. Its name stays inside the company.
  const names = new Map(
    categories.filter((item) => item.visibleInPortal).map(({ id, name }) => [id, name]),
  );
  return tickets.map((ticket) => {
    const categoryId = ticket.categoryId?.toString() ?? '';
    const name = names.get(categoryId);
    return {
      id: ticket.id,
      number: ticket.number,
      subject: ticket.subject,
      status: ticket.status,
      category: name ? { id: categoryId, name } : null,
      unreadCount: unread.get(ticket.id) ?? 0,
      createdAt: ticket.createdAt.toISOString(),
      lastMessageAt: ticket.lastMessageAt?.toISOString() ?? null,
    };
  });
}

export async function toPortalTicket(
  customer: CustomerContext,
  ticket: TicketDocument,
): Promise<PortalTicket> {
  const agentId = ticket.assignedAgentId?.toString();
  const [[summary], agents, files, rating] = await Promise.all([
    toPortalSummaries(customer, [ticket]),
    findStaffNames(customer, agentId ? [agentId] : []),
    attachments.findOfDescription(customer, ticket.id),
    findRating(customer, ticket.id),
  ]);
  return {
    ...summary!,
    description: ticket.description,
    agentName: agents.get(agentId ?? '')?.name ?? null,
    attachments: files,
    rating,
    canReply: ticket.status !== 'closed',
    canRate: isRateable(ticket.status) && !rating,
  };
}
