/* eslint-disable no-console */
/**
 * A ticket that nobody answers: the breach, the escalation and the email. The shortest target
 * is 5 minutes, so this moves the clock of the ticket back in the database and then waits for
 * the job, which looks once a minute. Needs `pnpm services:up` and `pnpm dev`.
 * Run it with `pnpm demo:sla`.
 */
import type {
  Notification,
  SlaPolicy,
  TicketActivity,
  TicketDetail,
  Workspace,
} from '@deskora/shared';
import mongoose from 'mongoose';
import { parseEnv } from '../src/config/env';
import { createBrowser, runDemo, tokenFromEmail } from './demo-client';

const id = Date.now();
const password = 'correct horse battery';
const email = `asha-${id}@example.com`;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** As if an hour and a minute had passed since the ticket was created. */
async function moveBack(ticketId: string): Promise<void> {
  const tickets = mongoose.connection.collection('tickets');
  const ticket = { _id: new mongoose.Types.ObjectId(ticketId) };
  const now = Date.now();
  const ago = (minutes: number) => new Date(now - minutes * 60_000);
  await tickets.updateOne(ticket, {
    $set: {
      'sla.firstResponse.runningSince': ago(61),
      'sla.firstResponse.warnAt': ago(13),
      'sla.firstResponse.dueAt': ago(1),
      'sla.nextCheckAt': ago(13),
    },
  });
}

runDemo(async () => {
  await mongoose.connect(parseEnv(process.env).MONGODB_URI);
  try {
    const asha = createBrowser();
    const account = { name: 'Asha', email, password };
    await asha('Asha registers', 'POST', '/auth/register', { body: account, expect: 202 });
    const confirm = { token: await tokenFromEmail(email, 'Confirm your email'), password };
    await asha('Asha confirms', 'POST', '/auth/verify-email', { body: confirm, expect: 200 });
    const acme = await asha<Workspace>('Asha opens Acme', 'POST', '/workspaces', {
      body: { name: 'Acme', slug: `acme-${id}`, timezone: 'Asia/Kolkata' },
      expect: 201,
    });
    const workspace = { organizationId: acme.id };
    await asha('Switch to it', 'POST', '/auth/switch-workspace', { body: workspace, expect: 200 });

    const target = { firstResponseMinutes: 60, resolutionMinutes: 480 };
    const policy = await asha<SlaPolicy>(
      'Add a policy for day and night',
      'POST',
      '/sla-policies',
      {
        body: {
          name: 'Day and night',
          hoursMode: 'calendar',
          targets: { low: target, medium: target, high: target, urgent: target },
          escalation: { notifyTeamLead: true, notifyAdmins: true, raisePriority: true },
        },
        expect: 201,
      },
    );
    await asha('Make it the default', 'POST', `/sla-policies/${policy.id}/make-default`, {
      expect: 200,
    });
    const ticket = await asha<TicketDetail>('Create a ticket', 'POST', '/tickets', {
      body: {
        subject: 'The shop is down',
        description: 'Nobody can order.',
        customer: { name: 'Meera Shah', email: `meera-${id}@example.com` },
      },
      expect: 201,
    });

    await moveBack(ticket.id);
    console.log('\nThe clock now says that an hour has passed. Waiting for the job ...');
    const path = `/tickets/${ticket.id}`;
    for (let attempt = 1; ; attempt += 1) {
      const history = await asha<TicketActivity[]>('The history', 'GET', `${path}/activity`, {
        expect: 200,
      });
      if (history.some(({ type }) => type === 'sla_breached')) break;
      if (attempt === 10) throw new Error('No job came. Is the worker running?');
      await wait(10_000);
    }
    const now = await asha<TicketDetail>('The priority went up', 'GET', path, { expect: 200 });
    if (now.priority !== 'high') throw new Error('The priority should be high now.');
    await wait(1_000);
    const list = await asha<Notification[]>('Asha was told', 'GET', '/notifications', {
      expect: 200,
    });
    if (list[0]?.type !== 'sla_breached') throw new Error('There should be a notification.');
    await asha('Overdue tickets', 'GET', '/tickets?sla=breached', { expect: 200 });
    console.log('\nEvery step behaved as expected. The email is at http://localhost:8025');
  } finally {
    await mongoose.disconnect();
  }
});
