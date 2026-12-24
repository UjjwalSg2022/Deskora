/* eslint-disable no-console */
/**
 * Gives the starter categories to workspaces that were created before Phase 4. Safe to run
 * again: it skips every workspace that already has a category. Run it with
 * `pnpm migrate:categories`.
 */
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { parseEnv } from '../src/config/env';
import { createLogger } from '../src/config/logger';
import * as organizations from '../src/modules/organizations/organization.service';
import { addMissingStarterCategories } from '../src/modules/taxonomy/taxonomy-records.service';

const env = parseEnv(process.env);
await connectDatabase(env.MONGODB_URI, createLogger(env));
try {
  const ids = await organizations.listAllIds();
  let changed = 0;
  for (const organizationId of ids) {
    if (await addMissingStarterCategories({ organizationId })) changed += 1;
  }
  console.log(`Added starter categories to ${changed} of ${ids.length} workspaces.`);
} finally {
  await disconnectDatabase();
}
