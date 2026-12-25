/* eslint-disable no-console */
/**
 * Lets you be the customer of a ticket until the portal arrives in Phase 8. Open the ticket
 * in the browser, run this next to it, and write to yourself. Needs `pnpm dev`.
 *
 *   pnpm demo:customer <workspace address> <ticket number>
 */
import { API_PREFIX, type PortalMessage, type PortalServerEvents } from '@deskora/shared';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { runDemo, SERVER } from './demo-client';
import { connectCustomer, signInCustomerOf } from './demo-customer';

type News<E extends keyof PortalServerEvents> = Parameters<PortalServerEvents[E]>[0];

runDemo(async () => {
  const [slug, number] = process.argv.slice(2);
  if (!slug || !Number(number)) {
    throw new Error('Name a workspace and a ticket: pnpm demo:customer acme 1001');
  }
  const { token, ticketId } = await signInCustomerOf(slug, Number(number));
  const path = `${SERVER}${API_PREFIX}/portal/${slug}/tickets/${ticketId}/messages`;
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  const print = ({ author, body }: PortalMessage) => console.log(`${author.name}: ${body}`);

  const answer = await fetch(path, { headers });
  const { data } = (await answer.json()) as { data: PortalMessage[] };
  data.toReversed().forEach(print);

  const socket = connectCustomer(token);
  socket.on('connect', () => socket.emit('ticket.open', { ticketId }));
  socket.on('connect_error', (error) => console.log(`(not connected: ${error.message})`));
  socket.on('disconnect', () => console.log('(the live connection ended)'));
  socket.on('message.created', print);
  socket.on('typing.changed', ({ name, typing }: News<'typing.changed'>) => {
    if (typing) console.log(`(${name} is typing)`);
  });
  socket.on('ticket.status_changed', ({ status }: News<'ticket.status_changed'>) =>
    console.log(`(the ticket is now ${status})`),
  );

  console.log('\nYou are the customer. Write a line and press Enter. Ctrl+C ends it.\n');
  const input = createInterface({ input: process.stdin });
  for await (const line of input) {
    if (!line.trim()) continue;
    const body = JSON.stringify({ body: line, clientMessageId: randomUUID() });
    const response = await fetch(path, { method: 'POST', headers, body });
    if (!response.ok) console.log(`(refused: ${await response.text()})`);
  }
  socket.disconnect();
});
