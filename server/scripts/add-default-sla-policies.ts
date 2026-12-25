/* eslint-disable no-console */
/**
 * Gives a default SLA policy to workspaces that were created before Phase 7. Safe to run
 * again: it skips every workspace that already has one. Run it with `pnpm migrate:sla`.
 * Tickets that already exist stay without SLA times.
 */
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { parseEnv } from '../src/config/env';
import { createLogger } from '../src/config/logger';
import * as organizations from '../src/modules/organizations/organization.service';
import { addMissingDefaultPolicy } from '../src/modules/sla/sla-records.service';

const env = parseEnv(process.env);
await connectDatabase(env.MONGODB_URI, createLogger(env));
try {
  const ids = await organizations.listAllIds();
  let changed = 0;
  for (const organizationId of ids) {
    if (await addMissingDefaultPolicy({ organizationId })) changed += 1;
  }
  console.log(`Added a default SLA policy to ${changed} of ${ids.length} workspaces.`);
} finally {
  await disconnectDatabase();
}
