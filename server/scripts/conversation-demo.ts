/* eslint-disable no-console */
/**
 * A conversation from both sides: what the staff and the customer send, and what arrives on
 * the live connection of each. Needs `pnpm services:up` and `pnpm dev`.
 * Run it with `pnpm demo:conversations`.
 */
import { STAFF_NAMESPACE, type TicketDetail, type Workspace } from '@deskora/shared';
import { randomUUID } from 'node:crypto';
import { createBrowser, runDemo, tokenFromEmail } from './demo-client';
import { connectCustomer, connectTo, signInCustomerOf } from './demo-customer';

const id = Date.now();
const password = 'correct horse battery';
const emailOf = (name: string) => `${name}-${id}@example.com`;

/** Prints everything that arrives, and remembers it. */
async function follow(name: string, socket: ReturnType<typeof connectTo>, ticketId: string) {
  const events: string[] = [];
  socket.onAny((event: string, data: unknown) => {
    events.push(`${event} ${JSON.stringify(data)}`);
    console.log(`  LIVE to ${name}: ${events.at(-1)}`);
  });
  const answer: unknown = await socket.timeout(5_000).emitWithAck('ticket.open', { ticketId });
  console.log(`\n${name} opens the ticket on a live connection\n  ${JSON.stringify(answer)}`);
  return { socket, events };
}
const arrive = () => new Promise((resolve) => setTimeout(resolve, 200));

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
  await asha('Switch to Acme', 'POST', '/auth/switch-workspace', {
    body: { organizationId: acme.id },
    expect: 200,
  });
  const ticket = await asha<TicketDetail>('Create a ticket for Meera', 'POST', '/tickets', {
    body: {
      subject: 'Invoice is wrong',
      description: 'The total does not match my order.',
      customer: { name: 'Meera Shah', email: emailOf('meera') },
    },
    expect: 201,
  });
  const staffPath = `/tickets/${ticket.id}/messages`;
  const portalPath = `/portal/${acme.slug}/tickets/${ticket.id}/messages`;

  const { token } = await signInCustomerOf(acme.slug, ticket.number);
  const meera = createBrowser(token);
  const staff = await follow('Asha', connectTo(STAFF_NAMESPACE, asha.token()), ticket.id);
  const customer = await follow('Meera', connectCustomer(token), ticket.id);
  const say = (body: string) => ({ body, clientMessageId: randomUUID() });

  staff.socket.emit('typing.start', { ticketId: ticket.id, note: false });
  await arrive();
  await asha('Asha answers', 'POST', staffPath, {
    body: { type: 'public', ...say('Hello Meera, I am checking the invoice.') },
    expect: 201,
  });
  await arrive();

  const before = customer.events.length;
  staff.socket.emit('typing.start', { ticketId: ticket.id, note: true });
  await asha('Asha writes an internal note', 'POST', staffPath, {
    body: { type: 'internal_note', ...say('Finance used the old price list.') },
    expect: 201,
  });
  await arrive();
  if (customer.events.length !== before) throw new Error('The note reached the customer!');
  console.log('  Nothing arrived at Meera.');

  const reply = say('Thank you. The order number is 4711.');
  await meera('Meera answers', 'POST', portalPath, { body: reply, expect: 201 });
  await meera('The same message again, as after a lost answer', 'POST', portalPath, {
    body: reply,
    expect: 200,
  });
  await arrive();
  await asha('Asha has one unread message', 'GET', '/tickets', { expect: 200 });
  await asha('Asha reads it', 'POST', `/tickets/${ticket.id}/read`, { expect: 204 });
  await asha('Asha sees everything', 'GET', staffPath, { expect: 200 });
  const seen = await meera<unknown[]>('Meera does not see the note', 'GET', portalPath, {
    expect: 200,
  });
  if (seen.length !== 2 || JSON.stringify(seen).includes('price list')) {
    throw new Error('The customer sees the wrong messages');
  }
  await meera('A customer token opens no staff page', 'GET', '/tickets', { expect: 401 });

  staff.socket.disconnect();
  customer.socket.disconnect();
  console.log('\nEvery step behaved as expected.');
});
