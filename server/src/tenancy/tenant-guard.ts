import mongoose, { Schema, Types, type Aggregate, type Query } from 'mongoose';

/**
 * The only reasons to read tenant data without knowing the organization first. The table
 * in docs/blueprint/04-architecture.md says who uses each one. Add a name here only
 * together with a row there.
 */
const SYSTEM_SCOPES = [
  'own-memberships',
  'invitation-token',
  'sla-sweeper',
  'ticket-autoclose',
  'retention-purge',
  'file-cleanup',
] as const;
export type SystemScope = (typeof SYSTEM_SCOPES)[number];

/** Pass to query.setOptions(). */
export const systemScope = (name: SystemScope) => ({ systemScope: name });

/** Spread into the schema of every tenant-owned collection. */
export const tenantField = {
  organizationId: { type: Schema.Types.ObjectId, required: true, immutable: true },
} as const;

const FILTERED_OPERATIONS = [
  'find',
  'findOne',
  'findOneAndUpdate',
  'findOneAndDelete',
  'updateOne',
  'updateMany',
  'deleteOne',
  'deleteMany',
  'countDocuments',
  'distinct',
] as const;

/** These have no filter, or could replace a document including its organizationId. */
const FORBIDDEN_OPERATIONS = ['estimatedDocumentCount', 'findOneAndReplace', 'replaceOne'] as const;

/** These read or write a second collection, which the first $match does not protect. */
const FORBIDDEN_STAGES = new Set(['$lookup', '$graphLookup', '$unionWith', '$out', '$merge']);

export class TenantGuardError extends Error {
  override name = 'TenantGuardError';
}

/** One organization, not an operator such as { $ne: null } that would match many. */
const isOneOrganization = (value: unknown) =>
  value instanceof Types.ObjectId || (typeof value === 'string' && /^[0-9a-f]{24}$/.test(value));

function checkQuery(query: Query<unknown, unknown>, operation: string): void {
  const scope = (query.getOptions() as { systemScope?: string }).systemScope;
  if (scope !== undefined) {
    if ((SYSTEM_SCOPES as readonly string[]).includes(scope)) return;
    throw new TenantGuardError(`Unknown system scope "${scope}"`);
  }
  if (!isOneOrganization(query.getFilter().organizationId)) {
    throw new TenantGuardError(`${query.model.modelName}.${operation}() has no organizationId`);
  }
}

function containsForbiddenStage(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsForbiddenStage);
  if (value === null || typeof value !== 'object' || value instanceof Types.ObjectId) return false;
  return Object.entries(value).some(
    ([key, nested]) => FORBIDDEN_STAGES.has(key) || containsForbiddenStage(nested),
  );
}

function checkAggregate(aggregate: Aggregate<unknown[]>): void {
  const pipeline = aggregate.pipeline();
  const first = pipeline[0] as { $match?: { organizationId?: unknown } } | undefined;
  // Aggregations do not convert text to an ObjectId, so a string would silently match nothing.
  if (!(first?.$match?.organizationId instanceof Types.ObjectId)) {
    throw new TenantGuardError('An aggregation must start with a $match on one organizationId');
  }
  if (containsForbiddenStage(pipeline)) {
    throw new TenantGuardError('An aggregation on tenant data may not use another collection');
  }
}

/**
 * A Mongoose plugin for every tenant-owned schema. It turns a forgotten organization
 * filter into an error, instead of a leak.
 */
export function tenantGuard(schema: Schema): void {
  for (const operation of FILTERED_OPERATIONS) {
    schema.pre(operation, function (this: Query<unknown, unknown>) {
      checkQuery(this, operation);
    });
  }
  for (const operation of FORBIDDEN_OPERATIONS) {
    schema.pre(operation, () => {
      throw new TenantGuardError(`${operation}() is not allowed on tenant data`);
    });
  }
  schema.pre('bulkWrite', () => {
    throw new TenantGuardError('bulkWrite() is not allowed on tenant data');
  });
  schema.pre('aggregate', function (this: Aggregate<unknown[]>) {
    checkAggregate(this);
  });
  schema.set('tenantGuard' as never, true as never);
}

export const isGuarded = (schema: Schema) =>
  (schema.get('tenantGuard' as never) as unknown) === true;

/** Every tenant-owned model. The purge of a deleted workspace reads this. */
export const tenantModels = () =>
  Object.values(mongoose.models).filter((model) => isGuarded(model.schema));
