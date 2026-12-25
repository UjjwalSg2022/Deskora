import mongoose, {
  Types,
  type HydratedDocument,
  type Model,
  type PipelineStage,
  type QueryFilter,
  type UpdateQuery,
} from 'mongoose';
import type { TenantScope } from './tenant-context';
import { TenantGuardError } from './tenant-guard';

interface TenantOwned {
  organizationId: Types.ObjectId;
}
type Filter<T> = Omit<QueryFilter<T>, 'organizationId'>;
type NewFields<T> = Omit<Partial<T>, 'organizationId'>;

export const toId = (id: string) => new Types.ObjectId(id);

// trusted() tells sanitizeFilter that this operator comes from our code, not from input.
export const anyOf = <V>(values: V[]) => mongoose.trusted({ $in: values });
export const anyId = (ids: string[]) => anyOf(ids.map(toId));

/**
 * Access to one collection, limited to one organization. Repositories use this and never
 * the model itself, so nobody has to remember the organization filter.
 */
export function scoped<T extends TenantOwned>(model: Model<T>, { organizationId }: TenantScope) {
  function within(filter: Filter<T>): QueryFilter<T> {
    const given = (filter as { organizationId?: string | Types.ObjectId }).organizationId;
    if (given !== undefined && given.toString() !== organizationId) {
      throw new TenantGuardError(`${model.modelName}: the filter names another organization`);
    }
    return { ...filter, organizationId };
  }

  return {
    find: (filter: Filter<T> = {} as Filter<T>) => model.find(within(filter)),
    findOne: (filter: Filter<T>) => model.findOne(within(filter)),
    count: (filter: Filter<T>) => model.countDocuments(within(filter)).exec(),

    async create(fields: NewFields<T>): Promise<HydratedDocument<T>> {
      const document = new model({ ...fields, organizationId });
      await document.save();
      return document as HydratedDocument<T>;
    },

    async createMany(list: NewFields<T>[]): Promise<void> {
      if (list.length === 0) return;
      await model.insertMany(list.map((fields) => ({ ...fields, organizationId })));
    },

    /** Returns the changed document, or null if nothing matched. */
    updateOne: (filter: Filter<T>, update: UpdateQuery<T>) =>
      model
        .findOneAndUpdate(within(filter), update, { returnDocument: 'after', runValidators: true })
        .exec(),

    /** Changes the one document that matches, or creates it from the filter and the update. */
    upsertOne: (filter: Filter<T>, update: UpdateQuery<T>) =>
      model
        .findOneAndUpdate(within(filter), update, {
          returnDocument: 'after',
          runValidators: true,
          upsert: true,
        })
        .exec(),

    /** Returns how many documents matched. */
    async updateMany(
      filter: Filter<T>,
      update: UpdateQuery<T>,
      { timestamps = true }: { timestamps?: boolean } = {},
    ): Promise<number> {
      const options = { runValidators: true, timestamps };
      const result = await model.updateMany(within(filter), update, options).exec();
      return result.matchedCount;
    },

    async deleteOne(filter: Filter<T>): Promise<boolean> {
      const result = await model.deleteOne(within(filter)).exec();
      return result.deletedCount === 1;
    },

    /** Returns how many were deleted. */
    async deleteMany(filter: Filter<T>): Promise<number> {
      return (await model.deleteMany(within(filter)).exec()).deletedCount;
    },

    distinct: (field: string, filter: Filter<T>) =>
      model.distinct(field, within(filter)).exec() as Promise<unknown[]>,

    aggregate: <R>(match: Record<string, unknown>, ...stages: PipelineStage[]) =>
      model
        .aggregate<R>([{ $match: { ...match, organizationId: toId(organizationId) } }, ...stages])
        .exec(),
  };
}
