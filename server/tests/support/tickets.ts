import type {
  Category,
  CreateSlaPolicyInput,
  Customer,
  Message,
  MessageType,
  SlaPolicy,
  Tag,
  TicketActivity,
  TicketDetail,
} from '@deskora/shared';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { createPortalTokens } from '../../src/modules/auth/access-token';
import * as sessions from '../../src/modules/auth/session.service';
import { postAsCustomer } from '../../src/modules/conversations/conversation.service';
import { dataOf, env, type Person, type useHarness } from './harness';

const target = { firstResponseMinutes: 60, resolutionMinutes: 600 };
/** Counts day and night, so that a test does not depend on the day it runs. */
export const SLA_TERMS = {
  hoursMode: 'calendar',
  targets: { low: target, medium: target, high: target, urgent: target },
  escalation: { notifyTeamLead: true, notifyAdmins: true, raisePriority: false },
} satisfies Omit<CreateSlaPolicyInput, 'name'>;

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

  const post = async (person: Person, id: string, body: string, type: MessageType = 'public') =>
    dataOf<Message>(
      await t
        .as(person)
        .post(`/tickets/${id}/messages`, { type, body, clientMessageId: randomUUID() })
        .expect(201),
    );

  /** Makes a policy the default one, so it counts for tickets created from now on. */
  const usePolicy = async (person: Person, terms: Partial<CreateSlaPolicyInput> = {}) => {
    const body = { name: 'Test policy', ...SLA_TERMS, ...terms };
    const policy = dataOf<SlaPolicy>(await t.as(person).post('/sla-policies', body).expect(201));
    await t.as(person).post(`/sla-policies/${policy.id}/make-default`).expect(200);
    return policy;
  };

  /** A message by the customer of this ticket. */
  const answerAsCustomer = async (organizationId: string, ticketId: string, body: string) => {
    const ticket = await stored(ticketId);
    const organization = await mongoose.models.Organization!.collection.findOne({
      _id: new mongoose.Types.ObjectId(organizationId),
    });
    const customer = {
      organizationId,
      customerId: String(ticket.customerId),
      name: 'Ravi Kumar',
      defaultTeamId: String(organization?.defaultTeamId),
    };
    await postAsCustomer(customer, ticketId, { body, clientMessageId: randomUUID() });
  };

  /** What the login of Phase 8 will do. No route gives out a customer token yet. */
  async function signInCustomer(organizationId: string, customerId: string) {
    const customer = { organizationId, customerId };
    const client = { userAgent: undefined, ip: undefined };
    const { sessionId, refreshToken } = await sessions.createForCustomer(customer, client);
    const tokens = createPortalTokens(env.JWT_PORTAL_SECRET);
    return {
      accessToken: await tokens.sign({ ...customer, sessionId }),
      refreshToken: refreshToken.value,
    };
  }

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
    post,
    usePolicy,
    answerAsCustomer,
    signInCustomer,
    stored,
  };
}
