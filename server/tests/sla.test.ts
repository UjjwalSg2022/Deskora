import type { SlaPolicy, TicketCounts, TicketSummary, Workspace } from '@deskora/shared';
import mongoose from 'mongoose';
import { beforeEach, describe, expect, it } from 'vitest';
import * as sla from '../src/modules/sla/sla-records.service';
import { sweepSla } from '../src/modules/tickets/ticket-jobs.service';
import {
  codeOf,
  dataOf,
  errorOf,
  MINUTE,
  NO_ID,
  travel,
  useHarness,
  type Person,
  type World,
} from './support/harness';
import { SLA_TERMS, ticketHelpers } from './support/tickets';

const t = useHarness();
const h = ticketHelpers(t);

let world: World;
let owner: Person;
beforeEach(async () => {
  world = await t.createWorld();
  owner = world.owner;
});

const listPolicies = async () =>
  dataOf<SlaPolicy[]>(await t.as(owner).get('/sla-policies').expect(200));
const failures: unknown[] = [];
const sweep = () => sweepSla((error) => failures.push(error));
/** Tokens end after 15 minutes, so everyone signs in again after a journey. */
const later = async (minutes: number) => {
  travel(minutes * MINUTE);
  owner = await t.login(owner.email);
};
const typesOf = async (id: string) => (await h.activityOf(owner, id)).map(({ type }) => type);

describe('policies', () => {
  const terms = { ...SLA_TERMS, name: 'Premium' };

  it('start with one default that follows the working hours', async () => {
    expect(await listPolicies()).toEqual([
      {
        id: expect.any(String) as string,
        name: 'Standard',
        isDefault: true,
        hoursMode: 'business',
        targets: {
          urgent: { firstResponseMinutes: 30, resolutionMinutes: 240 },
          high: { firstResponseMinutes: 60, resolutionMinutes: 480 },
          medium: { firstResponseMinutes: 240, resolutionMinutes: 1_440 },
          low: { firstResponseMinutes: 480, resolutionMinutes: 2_880 },
        },
        escalation: { notifyTeamLead: true, notifyAdmins: true, raisePriority: false },
      },
    ]);
  });

  it('can be created, changed, made the default and deleted', async () => {
    const as = t.as(owner);
    const created = dataOf<SlaPolicy>(await as.post('/sla-policies', terms).expect(201));
    expect(created).toEqual({ ...terms, id: created.id, isDefault: false });
    const path = `/sla-policies/${created.id}`;

    const taken = await as.post('/sla-policies', { ...terms, name: 'PREMIUM' }).expect(409);
    expect(codeOf(taken)).toBe('NAME_TAKEN');
    await as.patch(path, { hoursMode: 'business' }).expect(200);
    await as.post(`${path}/make-default`).expect(200);
    expect((await listPolicies()).map(({ name, isDefault }) => [name, isDefault])).toEqual([
      ['Premium', true],
      ['Standard', false],
    ]);
    expect(codeOf(await as.delete(path).expect(409))).toBe('DEFAULT_POLICY');

    const standard = (await listPolicies())[1]!;
    await as.post(`/sla-policies/${standard.id}/make-default`).expect(200);
    await as.delete(path).expect(204);
    await as.get(path).expect(404);
    await as.delete(path).expect(404);
    // The name is free again.
    await as.post('/sla-policies', terms).expect(201);

    const log = await mongoose.models.AuditLog!.collection.distinct('action');
    expect(log).toEqual(
      expect.arrayContaining([
        'sla_policy.created',
        'sla_policy.updated',
        'sla_policy.made_default',
        'sla_policy.deleted',
      ]),
    );
  });

  it('refuse targets that make no sense', async () => {
    const target = { firstResponseMinutes: 60, resolutionMinutes: 30 };
    const wrong = { ...terms, targets: { ...terms.targets, high: target } };
    const response = await t.as(owner).post('/sla-policies', wrong).expect(422);
    expect(errorOf(response).details?.[0]?.path).toBe('targets.high.resolutionMinutes');
    const { low, medium, high } = terms.targets;
    const missing = { ...terms, targets: { low, medium, high } };
    await t.as(owner).post('/sla-policies', missing).expect(422);
  });

  it('are for admins only while the owner allows it, and never for agents', async () => {
    const admin = await t.join(world, 'admin');
    const agent = await t.join(world, 'agent');
    await t.as(agent).get('/sla-policies').expect(200);
    await t.as(agent).post('/sla-policies', terms).expect(403);
    await t.as(admin).post('/sla-policies', terms).expect(201);
    const settings = { settings: { adminsCanManageSla: false } };
    await t.as(owner).patch(`/workspaces/${world.org}`, settings).expect(200);
    await t
      .as(admin)
      .post('/sla-policies', { ...terms, name: 'Other' })
      .expect(403);
  });

  it('are added once to a workspace that has none', async () => {
    const tenant = { organizationId: world.org };
    expect(await sla.addMissingDefaultPolicy(tenant)).toBe(false);
    await mongoose.models.SlaPolicy!.collection.deleteMany({});
    // Until the script has run, tickets have no SLA, and nothing else fails.
    expect((await h.createTicket(owner)).sla).toBeNull();
    expect(await sla.addMissingDefaultPolicy(tenant)).toBe(true);
    expect((await h.createTicket(owner)).sla?.policyName).toBe('Standard');
  });

  it('keep exactly one default when two are chosen at once', async () => {
    const ids: string[] = [];
    for (const name of ['One', 'Two', 'Three']) {
      const response = await t
        .as(owner)
        .post('/sla-policies', { ...terms, name })
        .expect(201);
      ids.push(dataOf<SlaPolicy>(response).id);
    }
    await Promise.all(ids.map((id) => t.as(owner).post(`/sla-policies/${id}/make-default`)));
    expect((await listPolicies()).filter((policy) => policy.isDefault)).toHaveLength(1);
  });
});

describe('a category', () => {
  it('can have its own policy, and goes back to the default when that is deleted', async () => {
    const policy = dataOf<SlaPolicy>(
      await t
        .as(owner)
        .post('/sla-policies', { ...SLA_TERMS, name: 'Fast' })
        .expect(201),
    );
    const category = await h.createCategory(owner, 'Outage');
    const path = `/categories/${category.id}`;
    await t.as(owner).patch(path, { slaPolicyId: NO_ID }).expect(422);
    const changed = await t.as(owner).patch(path, { slaPolicyId: policy.id }).expect(200);
    expect(dataOf<{ slaPolicyId: string }>(changed).slaPolicyId).toBe(policy.id);

    const create = async () => (await h.createTicket(owner, { categoryId: category.id })).sla;
    expect((await create())?.policyName).toBe('Fast');
    await t.as(owner).delete(`/sla-policies/${policy.id}`).expect(204);
    expect((await create())?.policyName).toBe('Standard');
  });
});

describe('the clocks of a ticket', () => {
  it('follow the working hours and the timezone of the workspace', async () => {
    // Friday 16:00 in Kolkata. A medium ticket has 4 hours for the first answer.
    travel(new Date('2027-01-08T16:00:00+05:30').getTime() - Date.now());
    owner = await t.login(owner.email);
    const { sla: ticketSla } = await h.createTicket(owner);
    expect(ticketSla?.firstResponse).toMatchObject({
      targetMinutes: 240,
      state: 'running',
      dueAt: new Date('2027-01-11T11:00:00+05:30').toISOString(),
    });
  });

  it('use the hours that the workspace has chosen', async () => {
    travel(new Date('2027-01-08T16:00:00+05:30').getTime() - Date.now());
    owner = await t.login(owner.email);
    const always = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
      weekday,
      start: '00:00',
      end: '24:00',
    }));
    const response = await t
      .as(owner)
      .put(`/workspaces/${world.org}/business-hours`, { businessHours: always })
      .expect(200);
    expect(dataOf<Workspace>(response).businessHours).toHaveLength(7);
    const { sla: ticketSla } = await h.createTicket(owner);
    expect(ticketSla?.firstResponse.dueAt).toBe(
      new Date('2027-01-08T20:00:00+05:30').toISOString(),
    );
  });

  it('keep the policy of the day the ticket was created', async () => {
    const policy = await h.usePolicy(owner);
    const { id, sla: before } = await h.createTicket(owner);
    const target = { firstResponseMinutes: 5, resolutionMinutes: 5 };
    const targets = { low: target, medium: target, high: target, urgent: target };
    await t.as(owner).patch(`/sla-policies/${policy.id}`, { targets }).expect(200);
    await h.change(owner, id, '', { priority: 'high' });
    expect((await h.getTicket(owner, id)).sla?.firstResponse).toEqual(before?.firstResponse);
  });

  it('are met by a reply but not by a note', async () => {
    await h.usePolicy(owner);
    const { id } = await h.createTicket(owner);
    await h.post(owner, id, 'Only for us', 'internal_note');
    expect((await h.getTicket(owner, id)).sla?.firstResponse.state).toBe('running');
    await h.post(owner, id, 'Hello');
    expect((await h.getTicket(owner, id)).sla).toMatchObject({
      firstResponse: { state: 'met', breachedAt: null, dueAt: null },
      resolution: { state: 'running' },
    });
  });

  it('stop while the ticket waits for the customer', async () => {
    await h.usePolicy(owner);
    const { id } = await h.createTicket(owner);
    await later(20);
    await h.change(owner, id, '/status', { status: 'pending' });
    expect((await h.getTicket(owner, id)).sla?.firstResponse).toMatchObject({
      state: 'paused',
      remainingMinutes: 40,
      dueAt: null,
    });
    await later(5_000);
    expect(await sweep()).toBe(0);
    await h.answerAsCustomer(world.org, id, 'Here it is');
    const { sla: again } = await h.getTicket(owner, id);
    const left = Date.parse(again!.firstResponse.dueAt!) - Date.now();
    expect(Math.round(left / MINUTE)).toBe(40);
  });

  it('end with resolving, and go on after reopening', async () => {
    await h.usePolicy(owner);
    const { id } = await h.createTicket(owner);
    await later(100);
    await h.change(owner, id, '/status', { status: 'resolved' });
    // The first answer was due after 60 minutes, and nobody had looked until now.
    expect((await h.getTicket(owner, id)).sla).toMatchObject({
      firstResponse: { state: 'paused', breachedAt: expect.any(String) as string },
      resolution: { state: 'met' },
    });
    await later(1_000);
    await h.change(owner, id, '/status', { status: 'open' });
    const { sla: again } = await h.getTicket(owner, id);
    const left = Date.parse(again!.resolution.dueAt!) - Date.now();
    expect(Math.round(left / MINUTE)).toBe(500);
    expect(again!.firstResponse.breachedAt).not.toBeNull();
  });
});

describe('the sweeper', () => {
  it('warns at 80% and records the breach within its next run', async () => {
    await h.usePolicy(owner);
    const { id, version } = await h.createTicket(owner);
    expect(await sweep()).toBe(0);
    await later(48);
    expect(await sweep()).toBe(1);
    expect(await sweep()).toBe(0);
    expect(await typesOf(id)).toEqual(['sla_warned', 'created']);
    await later(13);
    expect(await sweep()).toBe(1);
    const history = await h.activityOf(owner, id);
    expect(history[0]).toMatchObject({
      type: 'sla_breached',
      actor: { kind: 'system' },
      changes: [{ field: 'target', to: 'first_response' }],
    });
    // Someone who is editing the ticket now is not disturbed.
    expect((await h.getTicket(owner, id)).version).toBe(version);
  });

  it('records every breach once when two workers look at the same time', async () => {
    await h.usePolicy(owner);
    const tickets = [];
    for (let count = 0; count < 5; count += 1) tickets.push(await h.createTicket(owner));
    await later(61);
    await Promise.all([sweep(), sweep(), sweep()]);
    for (const { id } of tickets) expect(await typesOf(id)).toEqual(['sla_breached', 'created']);
    expect(failures).toEqual([]);
  });

  it('goes on when one ticket fails', async () => {
    await h.usePolicy(owner);
    const broken = await h.createTicket(owner);
    const fine = await h.createTicket(owner);
    // Points to a workspace that does not exist.
    await mongoose.models.Ticket!.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(broken.id) },
      { $set: { organizationId: new mongoose.Types.ObjectId(NO_ID) } },
    );
    await later(61);
    const failed: string[] = [];
    expect(await sweepSla((_error, ticket) => failed.push(ticket.ticketId))).toBe(1);
    expect(failed).toEqual([broken.id]);
    expect(await typesOf(fine.id)).toContain('sla_breached');
  });

  it('works through more tickets than one page', async () => {
    await h.usePolicy(owner);
    const { id } = await h.createTicket(owner);
    const { _id, ...fields } = await h.stored(id);
    await mongoose.models.Ticket!.collection.insertMany(
      Array.from({ length: 120 }, (_value, index) => ({ ...fields, number: 5_000 + index })),
    );
    await later(61);
    expect(await sweep()).toBe(121);
    expect(_id.toString()).toBe(id);
  });

  it('raises the priority once if the policy says so, and leaves the targets', async () => {
    const escalation = { ...SLA_TERMS.escalation, raisePriority: true };
    await h.usePolicy(owner, { escalation });
    const { id, version, sla: before } = await h.createTicket(owner);
    await later(61);
    await sweep();
    const raised = await h.getTicket(owner, id);
    expect(raised).toMatchObject({ priority: 'high', version: version + 1 });
    expect(raised.sla?.resolution.dueAt).toBe(before?.resolution.dueAt);
    await later(600);
    await sweep();
    expect((await h.getTicket(owner, id)).priority).toBe('high');
    expect(await typesOf(id)).toEqual(['sla_breached', 'escalated', 'sla_breached', 'created']);
  });
});

describe('the list', () => {
  const find = async (query: string, person = owner) =>
    dataOf<TicketSummary[]>(await t.as(person).get(`/tickets?${query}`).expect(200)).map(
      ({ subject }) => subject,
    );

  it('finds what is due soon and overdue, and sorts by the next deadline', async () => {
    const slow = { firstResponseMinutes: 1_000, resolutionMinutes: 2_000 };
    await h.usePolicy(owner, { targets: { ...SLA_TERMS.targets, low: slow } });
    const agent = await t.join(world, 'agent');
    const other = await t.createTeam(world, 'Other');
    await h.createTicket(owner, { subject: 'Long time', priority: 'low' });
    const ended = await h.createTicket(owner, { subject: 'Resolved' });
    await h.createTicket(owner, { subject: 'Overdue' });
    await h.createTicket(owner, { subject: 'Not theirs', assignedTeamId: other.id });
    const answered = await h.createTicket(owner, { subject: 'Answered late' });
    await later(20);
    await h.createTicket(owner, { subject: 'Due soon' });
    await later(50);
    await h.post(owner, answered.id, 'Sorry');
    await h.change(owner, ended.id, '/status', { status: 'resolved' });

    // No job has run yet, so this does not depend on one.
    const overdue = ['Not theirs', 'Overdue'];
    expect((await find('sla=breached')).sort()).toEqual(overdue);
    expect(await find('sla=due_soon')).toEqual(['Due soon']);
    await sweep();
    expect((await find('sla=breached')).sort()).toEqual(overdue);
    const colleague = await t.login(agent.email);
    expect(await find('sla=breached', colleague)).toEqual(['Overdue']);
    expect(await find('sla=breached&status=resolved')).toEqual([]);

    const counts = async (person: Person) =>
      dataOf<TicketCounts>(await t.as(person).get('/tickets/counts').expect(200)).overdue;
    expect(await counts(owner)).toBe(2);
    expect(await counts(colleague)).toBe(1);

    expect(await find('sort=dueAt')).toEqual([
      'Overdue',
      'Not theirs',
      'Due soon',
      'Answered late',
      'Long time',
      'Resolved',
    ]);
  });
});
