/* eslint-disable no-console */
/**
 * A workspace with three months of invented tickets, so that the reports have something to
 * show. The API cannot write into the past, so this writes to the database of this computer.
 * Needs `pnpm services:up` and `pnpm dev`. Run it with `pnpm demo:reports`.
 */
import { TICKET_PRIORITIES, type Category, type Workspace } from '@deskora/shared';
import mongoose, { Types } from 'mongoose';
import { parseEnv } from '../src/config/env';
import { createBrowser, runDemo, tokenFromEmail } from './demo-client';

const id = Date.now();
const password = 'correct horse battery';
const email = `asha-${id}@example.com`;
const slug = `reports-${id}`;

const DAYS = 90;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const AGENTS = ['Meera Shah', 'Ravi Kumar', 'Sara Thomas', 'Vikram Rao'];
const SUBJECTS = [
  'Invoice shows the old address',
  'Cannot sign in',
  'Parcel has not arrived',
  'Please add a second user',
  'Export stops half way',
];
const COMMENTS: Record<number, string[]> = {
  1: ['Nobody read what I wrote.'],
  2: ['It took too long.', 'I had to explain it twice.'],
  3: ['Solved in the end.'],
  4: ['Friendly and clear.', 'Good help.'],
  5: ['Fixed within minutes, thank you!', 'Best support I have had.'],
};

/** The same "random" numbers on every run, so that two people see the same charts. */
let seed = 7;
function random(): number {
  seed = (seed * 16_807) % 2_147_483_647;
  return seed / 2_147_483_647;
}
const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;
/** Mostly small, sometimes large, like waiting times. */
const spread = (typical: number) => Math.round(typical * Math.exp((random() - 0.5) * 2.4));

interface Places {
  organizationId: Types.ObjectId;
  teamIds: Types.ObjectId[];
  categoryIds: Types.ObjectId[];
}

async function addAgents({ organizationId, teamIds }: Places) {
  const { db } = mongoose.connection;
  return Promise.all(
    AGENTS.map(async (name, index) => {
      const [userId, agentId, now] = [new Types.ObjectId(), new Types.ObjectId(), new Date()];
      const address = `${name.split(' ')[0]!.toLowerCase()}-${id}@example.com`;
      // Without a real password, so nobody can log in as them.
      const user = { name, email: address, passwordHash: 'none', emailVerifiedAt: now };
      await db!.collection('users').insertOne({ _id: userId, ...user, createdAt: now });
      const teamId = teamIds[index % teamIds.length]!;
      const member = { organizationId, userId, role: 'agent', teamIds: [teamId], status: 'active' };
      await db!.collection('memberships').insertOne({ _id: agentId, ...member, joinedAt: now });
      return { agentId, teamId, pace: 0.6 + index * 0.35 };
    }),
  );
}

async function addTickets(places: Places): Promise<number> {
  const { organizationId, categoryIds } = places;
  const agents = await addAgents(places);
  const customerId = new Types.ObjectId();
  const customer = { name: 'Tom Becker', email: `tom-${id}@example.com`, status: 'active' };
  await mongoose.connection.collection('customers').insertOne({
    ...{ _id: customerId, organizationId, ...customer },
    ...{ createdAt: new Date(), updatedAt: new Date() },
  });

  const tickets = [];
  const ratings = [];
  const now = Date.now();
  for (let day = DAYS; day >= 0; day -= 1) {
    const isWeekend = [0, 6].includes(new Date(now - day * DAY).getUTCDay());
    const count = Math.round((isWeekend ? 1 : 5) + random() * 3 + (DAYS - day) / 25);
    for (let index = 0; index < count; index += 1) {
      const created = now - day * DAY - random() * DAY * 0.4;
      const { agentId, teamId, pace } = pick(agents);
      const priority = pick(TICKET_PRIORITIES);
      const rank = TICKET_PRIORITIES.indexOf(priority) + 1;
      const [replyTarget, solveTarget] = [480 / rank, 2_880 / rank];
      const reply = spread((replyTarget / 2) * pace);
      const solve = reply + spread((solveTarget / 2) * pace);
      const hasReply = created + reply * MINUTE < now;
      const isSolved = created + solve * MINUTE < now && random() < 0.94;
      const at = (minutes: number) => new Date(created + minutes * MINUTE);
      const clock = (target: number, used: number, isDone: boolean) => ({
        ...{ targetMinutes: target, consumedMinutes: isDone ? used : 0, runningSince: null },
        ...{ warnAt: null, dueAt: null, warnedAt: null },
        metAt: isDone ? at(used) : null,
        breachedAt: at(target).getTime() < now && (!isDone || used > target) ? at(target) : null,
      });
      const ticketId = new Types.ObjectId();
      const isClosed = isSolved && now - at(solve).getTime() > 7 * DAY;
      tickets.push({
        ...{ _id: ticketId, organizationId, number: 1001 + tickets.length, customerId },
        ...{ subject: pick(SUBJECTS), description: 'Invented for the demo.' },
        ...{ assignedTeamId: teamId, assignedAgentId: agentId },
        ...{ categoryId: random() < 0.85 ? pick(categoryIds) : null, tagIds: [] },
        ...{ priority, priorityRank: rank, channel: 'portal' },
        status: isClosed
          ? 'closed'
          : isSolved
            ? 'resolved'
            : pick(['open', 'in_progress', 'pending']),
        createdBy: { kind: 'customer', id: customerId },
        firstRespondedAt: hasReply ? at(reply) : null,
        resolvedAt: isSolved ? at(solve) : null,
        closedAt: isClosed ? new Date(at(solve).getTime() + 7 * DAY) : null,
        ...{ resolvedAgentId: isSolved ? agentId : null, resolvedTeamId: isSolved ? teamId : null },
        metrics: {
          firstResponseMinutes: hasReply ? reply : null,
          resolutionMinutes: isSolved ? solve : null,
        },
        sla: {
          policyId: new Types.ObjectId(),
          policySnapshot: {
            name: 'Demo',
            hoursMode: 'calendar',
            targets: Object.fromEntries(
              TICKET_PRIORITIES.map((name, place) => [
                name,
                { firstResponseMinutes: 480 / (place + 1), resolutionMinutes: 2_880 / (place + 1) },
              ]),
            ),
            escalation: { notifyTeamLead: false, notifyAdmins: false, raisePriority: false },
          },
          firstResponse: clock(replyTarget, reply, hasReply),
          resolution: clock(solveTarget, solve, isSolved),
          ...{ nextCheckAt: null, dueRank: null, escalatedAt: null },
        },
        ...{ autoCloseAt: null, reopenCount: 0, version: 1, deletedAt: null },
        ...{ createdAt: at(0), updatedAt: isSolved ? at(solve) : at(hasReply ? reply : 0) },
      });
      if (!isSolved || random() > 0.4) continue;
      const isHappy = solve < solveTarget;
      const score = isHappy ? pick([5, 5, 5, 4, 4, 3]) : pick([4, 3, 2, 2, 1]);
      const ratedAt = Math.min(now, at(solve).getTime() + random() * DAY);
      ratings.push({
        ...{ organizationId, ticketId, customerId, agentId, teamId, score },
        ...(random() < 0.3 && { comment: pick(COMMENTS[score]!) }),
        createdAt: new Date(ratedAt),
      });
    }
  }
  await mongoose.connection.collection('tickets').insertMany(tickets);
  await mongoose.connection.collection('ticketRatings').insertMany(ratings);
  const counter = { organizationId, key: 'ticket', value: 1000 + tickets.length };
  await mongoose.connection.collection('counters').insertOne(counter);
  return tickets.length;
}

runDemo(async () => {
  const env = parseEnv(process.env);
  if (env.NODE_ENV === 'production') throw new Error('Demo scripts do not run in production.');
  await mongoose.connect(env.MONGODB_URI);
  try {
    const asha = createBrowser();
    const account = { name: 'Asha', email, password };
    await asha('Asha registers', 'POST', '/auth/register', { body: account, expect: 202 });
    const confirm = { token: await tokenFromEmail(email, 'Confirm your email'), password };
    await asha('Asha confirms', 'POST', '/auth/verify-email', { body: confirm, expect: 200 });
    const shop = await asha<Workspace>('Asha opens a shop', 'POST', '/workspaces', {
      body: { name: 'Lotus Shop', slug, timezone: 'Asia/Kolkata' },
      expect: 201,
    });
    const workspace = { organizationId: shop.id };
    await asha('Switch to it', 'POST', '/auth/switch-workspace', { body: workspace, expect: 200 });
    const billing = await asha<{ id: string }>('Add a team', 'POST', '/teams', {
      body: { name: 'Billing' },
      expect: 201,
    });
    const categories = await asha<Category[]>('The categories', 'GET', '/categories', {
      expect: 200,
    });
    const count = await addTickets({
      organizationId: new Types.ObjectId(shop.id),
      teamIds: [shop.defaultTeamId, billing.id].map((teamId) => new Types.ObjectId(teamId)),
      categoryIds: categories.map((category) => new Types.ObjectId(category.id)),
    });
    const [day, today] = [new Date(Date.now() - 29 * DAY), new Date()].map((date) =>
      date.toISOString().slice(0, 10),
    );
    await asha('The overview', 'GET', `/analytics/overview?from=${day}&to=${today}`, {
      expect: 200,
    });
    console.log(`\n${count} tickets are ready. Log in and open the reports:`);
    console.log(`  http://localhost:5173/app/${slug}/reports`);
    console.log(`  ${email} / ${password}`);
  } finally {
    await mongoose.disconnect();
  }
});
