import type { Category, Customer, Tag, TicketActivity, TicketDetail } from '@deskora/shared';
import mongoose from 'mongoose';
import { dataOf, type Person, type useHarness } from './harness';

/** Shortcuts for customers, categories, tags and tickets. They all go through the API. */
export function ticketHelpers(t: ReturnType<typeof useHarness>) {
  let counter = 0;

  const createCustomer = async (person: Person, name = 'Ravi Kumar', email?: string) => {
    const body = { name, email: email ?? `customer${(counter += 1)}@example.com` };
    return dataOf<Customer>(await t.as(person).post('/customers', body).expect(201));
  };

  const createCategory = async (person: Person, name: string, defaultTeamId?: string) =>
    dataOf<Category>(await t.as(person).post('/categories', { name, defaultTeamId }).expect(201));

  const createTag = async (person: Person, name: string) =>
    dataOf<Tag>(await t.as(person).post('/tags', { name, color: 'blue' }).expect(201));

  const createTicket = async (person: Person, fields: object = {}) => {
    const body = {
      subject: 'Cannot sign in',
      description: 'The page stays empty.',
      ...('customerId' in fields
        ? {}
        : { customer: { name: 'Ravi Kumar', email: `customer${(counter += 1)}@example.com` } }),
      ...fields,
    };
    return dataOf<TicketDetail>(await t.as(person).post('/tickets', body).expect(201));
  };

  const getTicket = async (person: Person, id: string) =>
    dataOf<TicketDetail>(await t.as(person).get(`/tickets/${id}`).expect(200));

  /** Reads the current version first, so a test needs to name only what it changes. */
  async function change(
    person: Person,
    id: string,
    action: '' | '/assign' | '/status',
    body: object,
  ) {
    const { version } = await getTicket(person, id);
    return t.as(person).patch(`/tickets/${id}${action}`, { version, ...body });
  }

  const activityOf = async (person: Person, id: string) =>
    dataOf<TicketActivity[]>(
      await t.as(person).get(`/tickets/${id}/activity?limit=50`).expect(200),
    );

  /** The stored document, for fields that the API does not show. */
  const stored = async (id: string) =>
    (await mongoose.models.Ticket!.collection.findOne({ _id: new mongoose.Types.ObjectId(id) }))!;

  return {
    createCustomer,
    createCategory,
    createTag,
    createTicket,
    getTicket,
    change,
    activityOf,
    stored,
  };
}
