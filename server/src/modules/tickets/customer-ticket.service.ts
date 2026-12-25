/** What a customer does with their own tickets. Staff use ticket.service.ts. */
import type {
  ApiPage,
  Category,
  CreatePortalTicketInput,
  ListPortalTicketsQuery,
  PortalTicket,
  PortalTicketSummary,
  RateTicketInput,
  TicketRating,
} from '@deskora/shared';
import { runInTransaction } from '../../config/database';
import type { CustomerContext } from '../../tenancy/customer-context';
import { customerActor } from '../../tenancy/history-fields';
import { AppError } from '../../utils/app-error';
import { isDuplicateKey } from '../../utils/mongo-errors';
import * as taxonomy from '../taxonomy/taxonomy-records.service';
import * as records from './ticket-records.service';
import * as repository from './ticket.repository';
import * as tickets from './ticket.service';
import * as writer from './ticket-writer';
import { isRateable, toPortalSummaries, toPortalTicket, toRating } from './portal-ticket.view';

export const listCategories = async (
  customer: CustomerContext,
): Promise<Pick<Category, 'id' | 'name'>[]> =>
  (await taxonomy.listPortalCategories(customer)).map(({ id, name }) => ({ id, name }));

export async function list(
  customer: CustomerContext,
  query: ListPortalTicketsQuery,
): Promise<ApiPage<PortalTicketSummary>> {
  const { found, total } = await repository.listOwnPage(customer, customer.customerId, query);
  const { page, limit } = query;
  return {
    data: await toPortalSummaries(customer, found),
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export const get = async (customer: CustomerContext, id: string): Promise<PortalTicket> =>
  toPortalTicket(customer, await tickets.requireOwn(customer, id));

/** The priority starts at Medium, and the category decides the team. */
export async function create(
  customer: CustomerContext,
  { subject, description, categoryId, attachmentIds }: CreatePortalTicketInput,
): Promise<PortalTicket> {
  const number = await repository.nextNumber(customer);
  const ticket = await runInTransaction(async () => {
    const category = categoryId ? await tickets.requireCategory(customer, categoryId) : null;
    // A hidden category gets the same answer as one that does not exist.
    if (category && !category.visibleInPortal) throw tickets.unknownCategory();
    return tickets.open(customer, customerActor(customer), {
      number,
      subject,
      description,
      customerId: customer.customerId,
      teamId: category?.defaultTeamId?.toString() ?? customer.defaultTeamId,
      agentId: null,
      category,
      tagIds: [],
      priority: 'medium',
      attachmentIds,
    });
  });
  return toPortalTicket(customer, ticket);
}

export async function rate(
  customer: CustomerContext,
  id: string,
  { score, comment }: RateTicketInput,
): Promise<TicketRating> {
  try {
    return await runInTransaction(async () => {
      const ticket = await tickets.requireOwn(customer, id);
      if (!isRateable(ticket.status)) {
        throw new AppError('NOT_RESOLVED', 'You can rate a ticket when it is resolved.');
      }
      const rating = await repository.addRating(customer, {
        ticketId: ticket._id,
        customerId: ticket.customerId,
        agentId: ticket.assignedAgentId,
        teamId: ticket.assignedTeamId,
        score,
        ...(comment && { comment }),
      });
      await writer.addActivity(customer, customerActor(customer), ticket, 'rated', [
        { field: 'score', to: score },
      ]);
      // The ticket itself is the same, but open screens show the rating.
      records.publishChange(customer, ticket, ticket);
      return toRating(rating);
    });
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    throw new AppError('ALREADY_RATED', 'You have already rated this ticket.');
  }
}
