/* eslint-disable no-console */
/**
 * One ticket from start to end: create, claim, work, resolve, reopen and close, with the
 * mistakes that Deskora refuses. Needs `pnpm services:up` and `pnpm dev`.
 * Run it with `pnpm demo:tickets`.
 */
import type { Member, Tag, TeamDetail, TicketDetail, Workspace } from '@deskora/shared';
import { createBrowser, runDemo, tokenFromEmail } from './demo-client';

const id = Date.now();
const password = 'correct horse battery';
const emailOf = (name: string) => `${name}-${id}@example.com`;

runDemo(async () => {
  const asha = createBrowser();
  const account = { name: 'Asha', email: emailOf('asha'), password };
  await asha('Asha registers', 'POST', '/auth/register', { body: account, expect: 202 });
  const confirm = { token: await tokenFromEmail(account.email, 'Confirm your email'), password };
  await asha('Asha confirms', 'POST', '/auth/verify-email', { body: confirm, expect: 200 });
  const acme = await asha<Workspace>('Asha opens Acme', 'POST', '/workspaces', {
    body: { name: 'Acme', slug: `acme-${id}`, timezone: 'Asia/Kolkata' },
    expect: 201,
  });
  const workspace = { organizationId: acme.id };
  await asha('Switch to Acme', 'POST', '/auth/switch-workspace', { body: workspace, expect: 200 });
  const billing = await asha<TeamDetail>('Create the team Billing', 'POST', '/teams', {
    body: { name: 'Billing' },
    expect: 201,
  });

  const ravi = createBrowser();
  await asha('Invite Ravi to Billing', 'POST', `/workspaces/${acme.id}/invitations`, {
    body: { email: emailOf('ravi'), role: 'agent', teamIds: [billing.id] },
    expect: 201,
  });
  const invitation = await tokenFromEmail(emailOf('ravi'), 'Join Acme');
  await ravi('Ravi joins', 'POST', '/invitations/accept', {
    body: { token: invitation, name: 'Ravi', password },
    expect: 200,
  });
  const members = `/workspaces/${acme.id}/members`;
  const staff = await asha<Member[]>('List the members', 'GET', members, { expect: 200 });
  const raviId = staff.find((member) => member.name === 'Ravi')?.id;

  const urgent = await asha<Tag>('Create a tag', 'POST', '/tags', {
    body: { name: 'VIP', color: 'violet' },
    expect: 201,
  });
  const customer = { name: 'Meera Shah', email: emailOf('meera') };
  let ticket = await asha<TicketDetail>('Create a ticket for Billing', 'POST', '/tickets', {
    body: {
      subject: 'Invoice is wrong',
      description: 'The total does not match my order.',
      customer,
      assignedTeamId: billing.id,
      tagIds: [urgent.id],
      priority: 'high',
    },
    expect: 201,
  });
  const other = await asha<TicketDetail>('Create one for General', 'POST', '/tickets', {
    body: { subject: 'Where is my order?', description: 'It is late.', customer },
    expect: 201,
  });
  await ravi('Ravi sees only the ticket of their team', 'GET', '/tickets', { expect: 200 });
  await ravi('The other one does not exist for them', 'GET', `/tickets/${other.id}`, {
    expect: 404,
  });

  const path = `/tickets/${ticket.id}`;
  const setStatus = async (note: string, status: string, expect = 200) => {
    const body = { version: ticket.version, status };
    const changed = await ravi<TicketDetail>(note, 'PATCH', `${path}/status`, { body, expect });
    if (expect === 200) ticket = changed;
  };
  await setStatus('Work cannot start without an agent', 'in_progress', 409);
  const claim = { version: ticket.version, assignedAgentId: raviId };
  ticket = await ravi<TicketDetail>('Ravi claims it', 'PATCH', `${path}/assign`, {
    body: claim,
    expect: 200,
  });
  await asha('Asha was looking at the old version', 'PATCH', `${path}/assign`, {
    body: { ...claim, assignedAgentId: null },
    expect: 409,
  });
  await setStatus('Ravi starts', 'in_progress');
  await setStatus('Ravi resolves it', 'resolved');
  await setStatus('A resolved ticket cannot jump to In Progress', 'in_progress', 409);
  await setStatus('It is reopened', 'open');
  await setStatus('It is resolved again', 'resolved');
  await setStatus('It is closed', 'closed');
  await setStatus('Closed is final', 'open', 409);

  await asha('Search', 'GET', '/tickets?q=invoice&status=closed', { expect: 200 });
  await asha('One bulk request answers for each ticket', 'POST', '/tickets/bulk', {
    body: { ticketIds: [ticket.id, other.id], action: { type: 'priority', priority: 'urgent' } },
    expect: 200,
  });
  await asha('The full history', 'GET', `${path}/activity`, { expect: 200 });
  await asha('Counts', 'GET', '/tickets/counts', { expect: 200 });
  console.log('\nEvery step behaved as expected.');
});
