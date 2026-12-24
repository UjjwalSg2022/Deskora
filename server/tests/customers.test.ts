import type { ApiPage, Category, Customer, CustomerDetail, Tag } from '@deskora/shared';
import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { addMissingStarterCategories } from '../src/modules/taxonomy/taxonomy-records.service';
import { codeOf, dataOf, NO_ID, useHarness, type Person } from './support/harness';
import { ticketHelpers } from './support/tickets';

const t = useHarness();
const h = ticketHelpers(t);

const listCustomers = async (person: Person, query = '') =>
  (await t.as(person).get(`/customers${query}`).expect(200)).body as ApiPage<Customer>;
const names = (page: ApiPage<Customer>) => page.data.map((customer) => customer.name);

describe('customers', () => {
  it('are created, shown and edited', async () => {
    const { owner } = await t.createWorld();
    const body = {
      name: ' Meera Shah ',
      email: 'Meera@Example.com',
      phone: '+91 98765 43210',
      company: 'Shah & Co',
    };
    const created = dataOf<Customer>(await t.as(owner).post('/customers', body).expect(201));
    expect(created).toMatchObject({
      name: 'Meera Shah',
      email: 'meera@example.com',
      phone: '+91 98765 43210',
      status: 'active',
    });

    const path = `/customers/${created.id}`;
    const changes = { name: 'Meera S', phone: null };
    await t.as(owner).patch(path, changes).expect(200);
    expect(dataOf<CustomerDetail>(await t.as(owner).get(path))).toMatchObject({
      name: 'Meera S',
      phone: null,
      company: 'Shah & Co',
      ticketCounts: { open: 0, in_progress: 0, pending: 0, resolved: 0, closed: 0 },
    });
  });

  it('refuse a repeated email, a new email, and invalid input', async () => {
    const { owner } = await t.createWorld();
    const customer = await h.createCustomer(owner, 'Ravi', 'ravi@example.com');
    const again = { name: 'Other', email: 'RAVI@example.com' };
    expect(codeOf(await t.as(owner).post('/customers', again).expect(409))).toBe('EMAIL_TAKEN');
    const path = `/customers/${customer.id}`;
    await t.as(owner).patch(path, { email: 'new@example.com' }).expect(422);
    await t.as(owner).patch(path, {}).expect(422);
    await t.as(owner).patch(path, { phone: 'call me' }).expect(422);
    await t.as(owner).get('/customers/abc').expect(404);
    await t.as(owner).get(`/customers/${NO_ID}`).expect(404);
  });

  it('are searched by the start of name or email, sorted and paged', async () => {
    const { owner } = await t.createWorld();
    await h.createCustomer(owner, 'banu', 'x1@example.com');
    await h.createCustomer(owner, 'Asha', 'x2@example.com');
    await h.createCustomer(owner, 'Chirag', 'asha.fan@example.com');
    expect(names(await listCustomers(owner, '?sort=name'))).toEqual(['Asha', 'banu', 'Chirag']);
    expect(names(await listCustomers(owner, '?search=ASHA&sort=name'))).toEqual(['Asha', 'Chirag']);
    // Special characters are plain text, not a pattern.
    expect(names(await listCustomers(owner, '?search=.*'))).toEqual([]);
    const second = await listCustomers(owner, '?sort=name&limit=2&page=2');
    expect(names(second)).toEqual(['Chirag']);
    expect(second.meta).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2 });
  });

  it('are visible to an agent only through their tickets', async () => {
    const world = await t.createWorld();
    const agent = await t.join(world, 'agent');
    const other = await t.createTeam(world, 'Billing');
    const mine = await h.createCustomer(world.owner, 'Mine');
    const hidden = await h.createCustomer(world.owner, 'Hidden');
    const unknown = await h.createCustomer(world.owner, 'No Tickets');
    await h.createTicket(world.owner, { customerId: mine.id });
    await h.createTicket(world.owner, { customerId: mine.id, assignedTeamId: other.id });
    await h.createTicket(world.owner, { customerId: hidden.id, assignedTeamId: other.id });

    expect(names(await listCustomers(agent))).toEqual(['Mine']);
    const detail = await t.as(agent).get(`/customers/${mine.id}`).expect(200);
    // The ticket in the other team is not counted, because its number would reveal it.
    expect(dataOf<CustomerDetail>(detail).ticketCounts.open).toBe(1);
    for (const { id } of [hidden, unknown]) {
      await t.as(agent).get(`/customers/${id}`).expect(404);
      await t.as(agent).patch(`/customers/${id}`, { name: 'Changed' }).expect(404);
      const ticket = { subject: 'Test', description: 'Test', customerId: id };
      await t.as(agent).post('/tickets', ticket).expect(422);
    }
    await t.as(agent).post(`/customers/${mine.id}/block`).expect(403);
    await t.as(agent).delete(`/customers/${mine.id}`).expect(403);
  });

  it('get no new tickets while they are blocked', async () => {
    const { owner } = await t.createWorld();
    const customer = await h.createCustomer(owner);
    const path = `/customers/${customer.id}`;
    const blocked = await t.as(owner).post(`${path}/block`, { reason: 'Abuse' }).expect(200);
    expect(dataOf<Customer>(blocked).status).toBe('blocked');
    await t.as(owner).post(`${path}/block`).expect(200);

    const text = { subject: 'Test', description: 'Test' };
    const byId = { ...text, customerId: customer.id };
    const byEmail = { ...text, customer: { name: 'Someone', email: customer.email } };
    for (const body of [byId, byEmail]) {
      const refused = await t.as(owner).post('/tickets', body).expect(409);
      expect(codeOf(refused)).toBe('CUSTOMER_BLOCKED');
    }
    await t.as(owner).post(`${path}/unblock`).expect(200);
    await t.as(owner).post('/tickets', byId).expect(201);

    const entries = await mongoose.models
      .AuditLog!.collection.find({
        action: /^customer\./,
      })
      .toArray();
    expect(entries.map((entry) => entry.action as string)).toEqual([
      'customer.blocked',
      'customer.unblocked',
    ]);
  });

  it('are anonymised, and their tickets stay', async () => {
    const { owner } = await t.createWorld();
    const customer = await h.createCustomer(owner, 'Secret Name', 'secret@example.com');
    const ticket = await h.createTicket(owner, { customerId: customer.id });
    const path = `/customers/${customer.id}`;
    await t.as(owner).delete(path).expect(204);
    await t.as(owner).delete(path).expect(404);
    await t.as(owner).get(path).expect(404);
    expect((await listCustomers(owner)).data).toEqual([]);
    expect((await listCustomers(owner, '?status=anonymised')).data).toHaveLength(1);
    expect((await h.getTicket(owner, ticket.id)).customer).toMatchObject({
      name: 'Deleted customer',
      email: `deleted-${customer.id}@deskora.invalid`,
    });

    const text = { subject: 'Test', description: 'Test' };
    await t
      .as(owner)
      .post('/tickets', { ...text, customerId: customer.id })
      .expect(422);
    const everything = await Promise.all(
      Object.values(mongoose.models).map((model) => model.collection.find().toArray()),
    );
    expect(JSON.stringify(everything)).not.toMatch(/secret/i);
    // The address is free again, for a new start.
    expect((await h.createCustomer(owner, 'New', 'secret@example.com')).id).not.toBe(customer.id);
  });
});

describe('categories', () => {
  const list = async (person: Person, query = '') =>
    dataOf<Category[]>(await t.as(person).get(`/categories${query}`).expect(200));

  it('start with four, also in a workspace from before they existed', async () => {
    const world = await t.createWorld();
    const starters = ['Billing', 'Feature request', 'General question', 'Technical problem'];
    expect((await list(world.owner)).map((category) => category.name)).toEqual(starters);

    const tenant = { organizationId: world.org };
    expect(await addMissingStarterCategories(tenant)).toBe(false);
    await mongoose.models.Category!.collection.deleteMany({});
    expect(await addMissingStarterCategories(tenant)).toBe(true);
    expect(await list(world.owner)).toHaveLength(4);
  });

  it('are created, renamed, archived and brought back', async () => {
    const world = await t.createWorld();
    const owner = t.as(world.owner);
    const agent = await t.join(world, 'agent');
    const team = await t.createTeam(world, 'Payments');
    const category = await h.createCategory(world.owner, 'Refunds', team.id);
    expect(category).toMatchObject({ defaultTeamId: team.id, visibleInPortal: true });
    const again = await owner.post('/categories', { name: 'REFUNDS' }).expect(409);
    expect(codeOf(again)).toBe('NAME_TAKEN');
    await owner.post('/categories', { name: 'Other', defaultTeamId: NO_ID }).expect(422);
    await t.as(agent).post('/categories', { name: 'Mine' }).expect(403);

    const path = `/categories/${category.id}`;
    await owner.patch(path, { defaultTeamId: null, archived: true }).expect(200);
    expect(await list(agent)).toHaveLength(4);
    expect(await list(agent, '?includeArchived=true')).toHaveLength(5);
    // Archiving frees the name, so it cannot come back while another one uses it.
    await h.createCategory(world.owner, 'Refunds');
    expect(codeOf(await owner.patch(path, { archived: false }).expect(409))).toBe('NAME_TAKEN');
    const back = await owner.patch(path, { name: 'Old refunds', archived: false }).expect(200);
    expect(dataOf<Category>(back)).toMatchObject({ archivedAt: null, defaultTeamId: null });
    await owner.patch(`/categories/${NO_ID}`, { name: 'None' }).expect(404);
  });

  it('cannot be chosen once archived, but old tickets keep them', async () => {
    const { owner } = await t.createWorld();
    const category = await h.createCategory(owner, 'Refunds');
    const ticket = await h.createTicket(owner, { categoryId: category.id });
    await t.as(owner).patch(`/categories/${category.id}`, { archived: true }).expect(200);
    const customer = { name: 'Ravi', email: 'r@example.com' };
    const body = { subject: 'Test', description: 'Test', customer, categoryId: category.id };
    await t.as(owner).post('/tickets', body).expect(422);
    expect((await h.getTicket(owner, ticket.id)).category?.name).toBe('Refunds');
    // Sending the same category along with another change is fine.
    const edit = { subject: 'New subject', categoryId: category.id };
    expect((await h.change(owner, ticket.id, '', edit)).status).toBe(200);
  });
});

describe('tags', () => {
  it('are created, searched and renamed', async () => {
    const world = await t.createWorld();
    const owner = t.as(world.owner);
    const agent = await t.join(world, 'agent');
    const vip = await h.createTag(world.owner, 'VIP');
    await h.createTag(world.owner, 'bug');
    const again = await owner.post('/tags', { name: 'vip', color: 'red' }).expect(409);
    expect(codeOf(again)).toBe('NAME_TAKEN');
    await owner.post('/tags', { name: 'x', color: '#ff0000' }).expect(422);
    await t.as(agent).post('/tags', { name: 'Mine', color: 'red' }).expect(403);
    const found = await t.as(agent).get('/tags?search=v').expect(200);
    expect(dataOf<Tag[]>(found)).toEqual([{ id: vip.id, name: 'VIP', color: 'blue' }]);

    const changes = { name: 'Important', color: 'red' };
    const changed = await owner.patch(`/tags/${vip.id}`, changes).expect(200);
    expect(dataOf<Tag>(changed)).toEqual({ id: vip.id, ...changes });
    await owner.patch(`/tags/${NO_ID}`, changes).expect(404);
  });

  it('leave every ticket when deleted, without looking like an edit', async () => {
    const { owner } = await t.createWorld();
    const [vip, bug] = [await h.createTag(owner, 'VIP'), await h.createTag(owner, 'Bug')];
    const ticket = await h.createTicket(owner, { tagIds: [vip.id, bug.id] });
    await t.as(owner).delete(`/tags/${vip.id}`).expect(204);
    await t.background.idle();
    const after = await h.getTicket(owner, ticket.id);
    expect(after.tags.map((tag) => tag.name)).toEqual(['Bug']);
    expect(after).toMatchObject({ version: ticket.version, updatedAt: ticket.updatedAt });
    expect((await h.stored(ticket.id)).tagIds).toHaveLength(1);
    await t.as(owner).delete(`/tags/${vip.id}`).expect(404);
  });
});
