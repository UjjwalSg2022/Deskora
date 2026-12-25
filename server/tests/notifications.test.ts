import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type Notification,
  type NotificationPreferences,
} from '@deskora/shared';
import mongoose from 'mongoose';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EmailMessage } from '../src/config/mailer';
import { publish, subscribe, type WantedNotification } from '../src/events/domain-events';
import {
  deliver,
  sendEmail,
  type EmailRequest,
} from '../src/modules/notifications/notification-delivery.service';
import { sweepSla } from '../src/modules/tickets/ticket-jobs.service';
import {
  codeOf,
  dataOf,
  MINUTE,
  PASSWORD,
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
let admin: Person;
let agent: Person;
let lead: Person;
let teamId: string;

/** What the services asked for. The tests run the jobs themselves, one after the other. */
let wanted: WantedNotification[] = [];
let emails: EmailRequest[] = [];
let stop: () => void;

beforeEach(async () => {
  world = await t.createWorld();
  owner = world.owner;
  admin = await t.join(world, 'admin');
  agent = await t.join(world, 'agent');
  lead = await t.join(world, 'agent');
  const team = await t.createTeam(world, 'Billing', [agent.id, lead.id]);
  teamId = team.id;
  await t.as(owner).patch(`/teams/${teamId}`, { leadMembershipId: lead.id }).expect(200);
  wanted = [];
  emails = [];
  stop = subscribe(
    'notification.wanted',
    (event) => wanted.push(event),
    (error) => {
      throw error;
    },
  );
});
afterEach(() => stop());

const requestEmail = (request: EmailRequest) => Promise.resolve(void emails.push(request));
/** Runs the jobs for everything that has happened since the last call. */
async function runJobs() {
  for (const event of wanted.splice(0)) await deliver(event, requestEmail);
}
async function runEmails(): Promise<EmailMessage[]> {
  const sent: EmailMessage[] = [];
  const send = (message: EmailMessage) => Promise.resolve(void sent.push(message));
  for (const request of emails.splice(0)) {
    await sendEmail(request, { appUrl: 'https://app.test', send });
  }
  return sent;
}
const notificationsOf = async (person: Person, query = '') =>
  dataOf<Notification[]>(await t.as(person).get(`/notifications${query}`).expect(200));
const typesFor = async (person: Person) =>
  (await notificationsOf(person)).map(({ type, target }) => (target ? `${type} ${target}` : type));
const unreadOf = async (person: Person) =>
  dataOf<{ count: number }>(await t.as(person).get('/notifications/unread-count').expect(200))
    .count;
const everyone = async () => ({
  owner: await typesFor(owner),
  admin: await typesFor(admin),
  agent: await typesFor(agent),
  lead: await typesFor(lead),
});
const later = async (minutes: number) => {
  travel(minutes * MINUTE);
  const people = [owner, admin, agent, lead];
  [owner, admin, agent, lead] = (await Promise.all(people.map(({ email }) => t.login(email)))) as [
    Person,
    Person,
    Person,
    Person,
  ];
};
const sweep = () =>
  sweepSla((error) => {
    throw error;
  });

describe('who hears about it', () => {
  it('a new ticket: its team, but not the person who made it', async () => {
    await h.createTicket(agent, { assignedTeamId: teamId });
    await runJobs();
    expect(await everyone()).toEqual({ owner: [], admin: [], agent: [], lead: ['ticket_created'] });
    // Off by default, because a busy team gets many.
    expect(emails).toEqual([]);
  });

  it('an assignment: the new agent, unless they took it themselves', async () => {
    const { id } = await h.createTicket(owner, { assignedTeamId: teamId });
    wanted = [];
    await h.change(agent, id, '/assign', { assignedAgentId: agent.id });
    await runJobs();
    expect(await unreadOf(agent)).toBe(0);
    await h.change(agent, id, '/assign', { assignedAgentId: lead.id });
    await runJobs();
    expect(await typesFor(lead)).toEqual(['ticket_assigned']);
    expect(emails).toHaveLength(1);
  });

  it('an assignment that is already out of date: only who has the ticket now', async () => {
    const fields = { assignedTeamId: teamId, assignedAgentId: agent.id };
    const { id } = await h.createTicket(owner, fields);
    await h.change(owner, id, '/assign', { assignedAgentId: lead.id });
    await runJobs();
    expect(await unreadOf(agent)).toBe(0);
    expect(await unreadOf(lead)).toBe(1);
  });

  it('a customer reply: the agent, or the whole team without an email', async () => {
    const { id } = await h.createTicket(owner, { assignedTeamId: teamId });
    wanted = [];
    await h.answerAsCustomer(world.org, id, 'Is anyone there?');
    await runJobs();
    expect(await everyone()).toEqual({
      owner: [],
      admin: [],
      agent: ['customer_replied'],
      lead: ['customer_replied'],
    });
    expect(emails).toEqual([]);

    await h.change(owner, id, '/assign', { assignedAgentId: agent.id });
    wanted = [];
    await h.answerAsCustomer(world.org, id, 'Hello?');
    await runJobs();
    expect(await unreadOf(agent)).toBe(2);
    expect(await unreadOf(lead)).toBe(1);
    // It waits a minute, for an agent who is reading the ticket right now.
    expect(emails).toEqual([expect.objectContaining({ delayMs: 60_000 })]);
    // A reply by staff tells the customer and no colleague. A note tells nobody.
    emails = [];
    await h.post(agent, id, 'Yes');
    await h.post(agent, id, 'He is upset', 'internal_note');
    expect(wanted.map(({ type }) => type)).toEqual(['agent_replied']);
    await runJobs();
    expect(await unreadOf(agent)).toBe(2);
    expect(await unreadOf(lead)).toBe(1);
  });

  it('an SLA warning: the agent, or else the lead', async () => {
    await h.usePolicy(owner);
    await h.createTicket(owner, { assignedTeamId: teamId, assignedAgentId: agent.id });
    await h.createTicket(owner, { assignedTeamId: teamId });
    wanted = [];
    await later(50);
    await sweep();
    await runJobs();
    const warning = 'sla_warning first_response';
    expect(await everyone()).toEqual({ owner: [], admin: [], agent: [warning], lead: [warning] });
  });

  it.each([
    [{ notifyTeamLead: true, notifyAdmins: true }, ['owner', 'admin', 'agent', 'lead']],
    [{ notifyTeamLead: false, notifyAdmins: true }, ['owner', 'admin', 'agent']],
    [{ notifyTeamLead: true, notifyAdmins: false }, ['agent', 'lead']],
    [{ notifyTeamLead: false, notifyAdmins: false }, ['agent']],
  ])('a breach with %j: %j', async (chosen, expected) => {
    await h.usePolicy(owner, { escalation: { ...SLA_TERMS.escalation, ...chosen } });
    await h.createTicket(owner, { assignedTeamId: teamId, assignedAgentId: agent.id });
    wanted = [];
    await later(61);
    await sweep();
    await runJobs();
    const heard = Object.entries(await everyone()).filter(([, types]) => types.length > 0);
    expect(heard.map(([name]) => name)).toEqual(expected);
    expect(heard[0]?.[1]).toEqual(['sla_breached first_response']);
    expect(emails).toHaveLength(expected.length);
  });

  it('nobody who has lost access in the meantime', async () => {
    const { id } = await h.createTicket(owner, {
      assignedTeamId: teamId,
      assignedAgentId: agent.id,
    });
    await t.as(owner).delete(`/tickets/${id}`).expect(204);
    await runJobs();
    expect(await unreadOf(agent)).toBe(0);
  });
});

describe('once', () => {
  it('for each event and person, however often the job runs', async () => {
    await h.createTicket(owner, { assignedTeamId: teamId, assignedAgentId: agent.id });
    const [event] = wanted;
    await Promise.all([1, 2, 3].map(() => deliver(event!, requestEmail)));
    expect(await unreadOf(agent)).toBe(1);
    // Each attempt may ask again. The email itself goes out once.
    expect(await runEmails()).toHaveLength(1);
    await deliver(event!, requestEmail);
    expect(emails).toEqual([]);
  });

  it('nothing is announced when the change is not saved', async () => {
    const { runInTransaction } = await import('../src/config/database');
    const work = runInTransaction(() => {
      publish('notification.wanted', {
        organizationId: world.org,
        type: 'ticket_created',
        ticketId: teamId,
        key: 'x',
      });
      return Promise.reject(new Error('No'));
    });
    await expect(work).rejects.toThrow('No');
    expect(wanted).toEqual([]);
  });
});

describe('the email', () => {
  const assign = async () => {
    const ticket = await h.createTicket(owner, {
      subject: 'Invoice <b>47</b>',
      description: 'My password is hunter2',
      assignedTeamId: teamId,
      assignedAgentId: agent.id,
    });
    await runJobs();
    return ticket;
  };

  it('names the ticket and links to it, without anything that was written in it', async () => {
    const { number } = await assign();
    const [email] = await runEmails();
    expect(email).toMatchObject({ to: agent.email, subject: `[#${number}] Assigned to you` });
    expect(email!.text).toContain(`https://app.test/app/acme/tickets/${number}`);
    expect(email!.text).not.toContain('hunter2');
    expect(email!.html).toContain('Invoice &lt;b&gt;47&lt;/b&gt;');
  });

  it('is not sent when the person has already read the ticket', async () => {
    const { id } = await assign();
    // Nobody has written in it yet.
    await t.as(agent).post(`/tickets/${id}/read`).expect(204);
    expect(await unreadOf(agent)).toBe(0);
    expect(await runEmails()).toEqual([]);
  });

  it('is not sent to someone who has left or can no longer see the ticket', async () => {
    const { id } = await assign();
    const other = await t.createTeam(world, 'Other');
    await h.change(owner, id, '/assign', { assignedTeamId: other.id });
    expect(await runEmails()).toEqual([]);

    await assign();
    await t.as(owner).delete(`/workspaces/${world.org}/members/${agent.id}`).expect(204);
    expect(await runEmails()).toEqual([]);
  });

  it('is not sent for a workspace that was closed', async () => {
    await assign();
    const body = { confirmSlug: world.workspace.slug, password: PASSWORD };
    await t.as(owner).delete(`/workspaces/${world.org}`, body).expect(202);
    expect(await runEmails()).toEqual([]);
  });

  it('can be tried again after a failure', async () => {
    await assign();
    const [request] = emails;
    const options = { appUrl: 'https://app.test', send: () => Promise.reject(new Error('Down')) };
    await expect(sendEmail(request!, options)).rejects.toThrow('Down');
    expect(await runEmails()).toHaveLength(1);
  });
});

describe('preferences', () => {
  const set = async (person: Person, changes: Partial<NotificationPreferences>) => {
    const body = { ...DEFAULT_NOTIFICATION_PREFERENCES, ...changes };
    const response = await t.as(person).put('/notification-preferences', body).expect(200);
    expect(dataOf<NotificationPreferences>(response)).toEqual(body);
  };
  const assignToAgent = async () => {
    await h.createTicket(owner, { assignedTeamId: teamId, assignedAgentId: agent.id });
    await runJobs();
  };

  it('start with the defaults, and must be complete', async () => {
    const response = await t.as(agent).get('/notification-preferences').expect(200);
    expect(dataOf(response)).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
    const { ticket_assigned } = DEFAULT_NOTIFICATION_PREFERENCES;
    await t.as(agent).put('/notification-preferences', { ticket_assigned }).expect(422);
  });

  it('can stop the emails of one kind and leave the notice', async () => {
    await set(agent, { ticket_assigned: { inApp: true, email: false } });
    await assignToAgent();
    expect(await unreadOf(agent)).toBe(1);
    expect(emails).toEqual([]);
  });

  it('can ask for the email only, which then does not appear in the list', async () => {
    await set(agent, { ticket_assigned: { inApp: false, email: true } });
    await assignToAgent();
    expect(await unreadOf(agent)).toBe(0);
    expect(await notificationsOf(agent)).toEqual([]);
    expect(await runEmails()).toHaveLength(1);
  });

  it('can turn off one kind completely, for this person only', async () => {
    await set(agent, { ticket_assigned: { inApp: false, email: false } });
    await assignToAgent();
    expect(await mongoose.models.Notification!.collection.countDocuments()).toBe(0);
    const other = await t.as(lead).get('/notification-preferences').expect(200);
    expect(dataOf(other)).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
  });
});

describe('the list', () => {
  it('is paged, filtered and marked as read, for the person themselves only', async () => {
    for (let count = 0; count < 5; count += 1) {
      await h.createTicket(owner, { assignedTeamId: teamId, assignedAgentId: agent.id });
    }
    await runJobs();
    const all = await notificationsOf(agent);
    expect(all).toHaveLength(5);

    const first = await t.as(agent).get('/notifications?limit=3').expect(200);
    const { nextCursor } = (first.body as { meta: { nextCursor: string } }).meta;
    const rest = await notificationsOf(agent, `?limit=3&cursor=${nextCursor}`);
    expect([...dataOf<Notification[]>(first), ...rest].map(({ id }) => id)).toEqual(
      all.map(({ id }) => id),
    );

    const path = `/notifications/${all[0]!.id}/read`;
    expect(codeOf(await t.as(lead).patch(path).expect(404))).toBe('NOT_FOUND');
    expect(codeOf(await t.as(owner).patch(path).expect(404))).toBe('NOT_FOUND');
    const read = dataOf<Notification>(await t.as(agent).patch(path).expect(200));
    expect(read.readAt).not.toBeNull();
    expect(dataOf<Notification>(await t.as(agent).patch(path).expect(200)).readAt).toBe(
      read.readAt,
    );
    expect(await notificationsOf(agent, '?unread=true')).toHaveLength(4);

    await t.as(lead).post('/notifications/read-all').expect(204);
    expect(await unreadOf(agent)).toBe(4);
    await t.as(agent).post('/notifications/read-all').expect(204);
    expect(await unreadOf(agent)).toBe(0);
    expect(await notificationsOf(agent)).toHaveLength(5);
  });
});
