import { PORTAL_NAMESPACE, SOCKET_PATH } from '@deskora/shared';
import mongoose from 'mongoose';
import { io } from 'socket.io-client';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { parseEnv } from '../src/config/env';
import { createLogger } from '../src/config/logger';
import { createPortalTokens } from '../src/modules/auth/access-token';
import * as sessions from '../src/modules/auth/session.service';
import { SERVER } from './demo-client';

/**
 * Signs in the customer of a ticket. The customer login comes in Phase 8 and no route gives
 * out such a token before, so this writes the session into the database of this computer.
 */
export async function signInCustomerOf(slug: string, ticketNumber: number) {
  const env = parseEnv(process.env);
  if (env.NODE_ENV === 'production') throw new Error('Demo scripts do not run in production.');
  await connectDatabase(env.MONGODB_URI, createLogger({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }));
  try {
    const { db } = mongoose.connection;
    const organization = await db?.collection('organizations').findOne({ slug });
    const ticket =
      organization &&
      (await db
        ?.collection('tickets')
        .findOne({ organizationId: organization._id, number: ticketNumber }));
    if (!ticket) throw new Error(`There is no ticket ${ticketNumber} in the workspace "${slug}".`);

    const customer = {
      organizationId: String(ticket.organizationId),
      customerId: String(ticket.customerId),
    };
    const { sessionId } = await sessions.createForCustomer(customer, {
      userAgent: 'demo',
      ip: undefined,
    });
    const token = await createPortalTokens(env.JWT_PORTAL_SECRET).sign({ ...customer, sessionId });
    return { token, ticketId: String(ticket._id) };
  } finally {
    await disconnectDatabase();
  }
}

/** A live connection, as the browser opens it. */
export const connectTo = (namespace: string, token: string) =>
  io(`${SERVER}${namespace}`, { path: SOCKET_PATH, transports: ['websocket'], auth: { token } });

export const connectCustomer = (token: string) => connectTo(PORTAL_NAMESPACE, token);
