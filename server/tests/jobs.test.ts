import mongoose from 'mongoose';
import { beforeEach, describe, expect, it } from 'vitest';
import { subscribe } from '../src/events/domain-events';
import { purgeTickets, purgeWorkspaces } from '../src/jobs/purge';
import { tenantModels } from '../src/jobs/tenant-data';
import { deliver } from '../src/modules/notifications/notification-delivery.service';
import { closeResolved, sweepSla } from '../src/modules/tickets/ticket-jobs.service';
import {
  codeOf,
  DAY,
  MINUTE,
  PASSWORD,
  travel,
  useHarness,
  type Person,
  type World,
} from './support/harness';
import { ticketHelpers } from './support/tickets';

const t = useHarness();
const h = ticketHelpers(t);

let world: World;
let owner: Person;
beforeEach(async () => {
  world = await t.createWorld();
  owner = world.owner;
});

const later = async (ms: number) => {
  travel(ms);
  owner = await t.login(owner.email);
};
const failures: unknown[] = [];
const autoClose = () => closeResolved((error) => failures.push(error));
const logger = () => t.dependencies().logger;
const countOf = (model: string, filter: object) =>
  mongoose.models[model]!.collection.countDocuments(filter);

describe('closing resolved tickets', () => {
  it('happens after as many days as the workspace wants', async () => {
    const settings = { settings: { autoCloseDays: 2 } };
    await t.as(owner).patch(`/workspaces/${world.org}`, settings).expect(200);
    const { id } = await h.createTicket(owner);
    await h.change(owner, id, '/status', { status: 'resolved' });
    await later(2 * DAY - MINUTE);
    expect(await autoClose()).toBe(0);
    await later(2 * MINUTE);
    expect(await autoClose()).toBe(1);
    expect(await h.getTicket(owner, id)).toMatchObject({
      status: 'closed',
      closedAt: expect.any(String) as string,
    });
    expect((await h.activityOf(owner, id))[0]).toMatchObject({
      type: 'status_changed',
      actor: { kind: 'system' },
      changes: [{ field: 'status', from: 'resolved', to: 'closed' }],
    });
    expect(await autoClose()).toBe(0);
  });

  it('leaves out tickets that were reopened or deleted', async () => {
    const reopened = await h.createTicket(owner);
    const deleted = await h.createTicket(owner);
    for (const { id } of [reopened, deleted]) {
      await h.change(owner, id, '/status', { status: 'resolved' });
    }
    await h.answerAsCustomer(world.org, reopened.id, 'It is back');
    await t.as(owner).delete(`/tickets/${deleted.id}`).expect(204);
    await later(8 * DAY);
    expect(await autoClose()).toBe(0);
    expect((await h.getTicket(owner, reopened.id)).status).toBe('open');
  });

  it('happens once when two workers look at the same time', async () => {
    const { id } = await h.createTicket(owner);
    await h.change(owner, id, '/status', { status: 'resolved' });
    await later(8 * DAY);
    await Promise.all([autoClose(), autoClose()]);
    const closings = (await h.activityOf(owner, id)).filter(({ actor }) => actor.kind === 'system');
    // The SLA had nothing to say, because the ticket was resolved at once.
    expect(closings).toHaveLength(1);
    expect(failures).toEqual([]);
  });
});

describe('erasing deleted tickets', () => {
  it('takes everything of the ticket after 30 days, and nothing else', async () => {
    const gone = await h.createTicket(owner);
    const kept = await h.createTicket(owner);
    for (const { id } of [gone, kept]) {
      await h.post(owner, id, 'Hello');
      await t.as(owner).post(`/tickets/${id}/read`).expect(204);
      await deliver(
        {
          organizationId: world.org,
          ticketId: id,
          type: 'sla_breached',
          key: id,
          target: 'resolution',
        },
        () => Promise.resolve(),
      );
    }
    await t.as(owner).delete(`/tickets/${gone.id}`).expect(204);
    await later(29 * DAY);
    expect(await purgeTickets(logger())).toBe(0);
    await later(DAY + MINUTE);
    expect(await purgeTickets(logger())).toBe(1);

    const related = async (id: string) => {
      const ticketId = new mongoose.Types.ObjectId(id);
      const models = ['Message', 'TicketRead', 'TicketActivity', 'Notification'];
      return Promise.all(models.map((model) => countOf(model, { ticketId })));
    };
    expect(await related(gone.id)).toEqual([0, 0, 0, 0]);
    expect(await related(kept.id)).toEqual([1, 1, 1, 1]);
    await t.as(owner).post(`/tickets/${gone.id}/restore`).expect(404);
    await h.getTicket(owner, kept.id);
  });
});

describe('erasing a deleted workspace', () => {
  const requestDeletion = async () => {
    const body = { confirmSlug: world.workspace.slug, password: PASSWORD };
    await t.as(owner).delete(`/workspaces/${world.org}`, body).expect(202);
  };

  async function fillWorkspace() {
    const ticket = await h.createTicket(owner);
    await h.post(owner, ticket.id, 'Hello');
    await h.signInCustomer(world.org, ticket.customer.id);
    await t
      .as(owner)
      .post(`/workspaces/${world.org}/invitations`, { email: 'x@example.com', role: 'admin' })
      .expect(201);
  }

  it('leaves nothing of it after 30 days, and does not touch another one', async () => {
    await fillWorkspace();
    const other = await t.createWorld('Beta', 'beta');
    await h.createTicket(other.owner);
    const otherData = async () => {
      const organizationId = new mongoose.Types.ObjectId(other.org);
      return Promise.all(
        tenantModels().map((model) => countOf(model.modelName, { organizationId })),
      );
    };
    const before = await otherData();
    await requestDeletion();
    await later(30 * DAY - MINUTE);
    expect(await purgeWorkspaces(logger(), t.dependencies().storage)).toBe(0);
    await later(2 * MINUTE);

    const closed: string[] = [];
    const stop = subscribe(
      'workspace.access_changed',
      ({ organizationId }) => closed.push(organizationId),
      (error) => failures.push(error),
    );
    expect(await purgeWorkspaces(logger(), t.dependencies().storage)).toBe(1);
    stop();
    expect(closed).toEqual([world.org]);

    const organizationId = new mongoose.Types.ObjectId(world.org);
    for (const model of tenantModels()) {
      expect(`${model.modelName} ${await countOf(model.modelName, { organizationId })}`).toBe(
        `${model.modelName} 0`,
      );
    }
    expect(await countOf('Session', { organizationId })).toBe(0);
    expect(await countOf('Organization', { _id: organizationId })).toBe(0);
    expect(await otherData()).toEqual(before);
    // The person still has an account, without this workspace.
    expect((await t.login(owner.email)).org).toBe('');
  });

  it('cannot be stopped once it has begun, and is finished by the next run', async () => {
    await fillWorkspace();
    await requestDeletion();
    await later(30 * DAY + MINUTE);
    await mongoose.models.Organization!.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(world.org) },
      { $set: { purgeStartedAt: new Date() } },
    );
    const response = await t.as(owner).post(`/workspaces/${world.org}/restore`);
    expect(response.status).toBe(403);
    expect(codeOf(response)).toBe('WORKSPACE_ACCESS_DENIED');
    expect(await purgeWorkspaces(logger(), t.dependencies().storage)).toBe(1);
  });

  it('does not happen to a workspace that was restored', async () => {
    await requestDeletion();
    await t.as(owner).post(`/workspaces/${world.org}/restore`).expect(200);
    await later(31 * DAY);
    expect(await purgeWorkspaces(logger(), t.dependencies().storage)).toBe(0);
  });

  it('records breaches while it waits, but tells nobody', async () => {
    await h.usePolicy(owner);
    const { id } = await h.createTicket(owner);
    await requestDeletion();
    travel(61 * MINUTE);
    expect(await sweepSla((error) => failures.push(error))).toBe(1);
    await deliver({ organizationId: world.org, ticketId: id, type: 'sla_breached', key: 'x' }, () =>
      Promise.resolve(),
    );
    expect(await countOf('Notification', {})).toBe(0);
    expect(failures).toEqual([]);
  });
});
