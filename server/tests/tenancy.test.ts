import { glob, readFile } from 'node:fs/promises';
import mongoose, { Schema, Types } from 'mongoose';
import { beforeEach, describe, expect, it } from 'vitest';
import { scoped } from '../src/tenancy/scoped';
import {
  isGuarded,
  systemScope,
  tenantField,
  tenantGuard,
  TenantGuardError,
  tenantModels,
} from '../src/tenancy/tenant-guard';
import { useHarness } from './support/harness';

useHarness();

const probeSchema = new Schema({ ...tenantField, label: String });
probeSchema.plugin(tenantGuard);
const Probe = mongoose.model('TenantProbe', probeSchema);

const A = { organizationId: 'a'.repeat(24) };
const B = { organizationId: 'b'.repeat(24) };

beforeEach(async () => {
  await scoped(Probe, A).create({ label: 'of A' });
  await scoped(Probe, B).create({ label: 'of B' });
});

const refused = async (work: () => PromiseLike<unknown>) =>
  expect(Promise.resolve().then(work)).rejects.toThrow(TenantGuardError);

describe('Mongoose guard', () => {
  it.each([
    ['find', () => Probe.find({ label: 'of A' })],
    ['findOne', () => Probe.findOne({ label: 'of A' })],
    ['findById', () => Probe.findById('c'.repeat(24))],
    ['exists', () => Probe.exists({ label: 'of A' })],
    ['countDocuments', () => Probe.countDocuments()],
    ['distinct', () => Probe.distinct('label')],
    ['updateOne', () => Probe.updateOne({}, { label: 'x' })],
    ['updateMany', () => Probe.updateMany({}, { label: 'x' })],
    ['findOneAndUpdate', () => Probe.findOneAndUpdate({}, { label: 'x' })],
    ['deleteOne', () => Probe.deleteOne({})],
    ['deleteMany', () => Probe.deleteMany({})],
    ['findOneAndDelete', () => Probe.findOneAndDelete({})],
    ['estimatedDocumentCount', () => Probe.estimatedDocumentCount()],
    ['replaceOne', () => Probe.replaceOne(A, { label: 'x' })],
    ['findOneAndReplace', () => Probe.findOneAndReplace(A, { label: 'x' })],
    ['bulkWrite', () => Probe.bulkWrite([{ deleteMany: { filter: {} } }])],
    ['aggregate', () => Probe.aggregate([{ $match: { label: 'of A' } }])],
    ['an empty aggregate', () => Probe.aggregate([])],
  ])('refuses %s without an organization', async (_name, work) => {
    await refused(work);
    expect(await scoped(Probe, A).count({})).toBe(1);
    expect(await scoped(Probe, B).count({})).toBe(1);
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['$ne', mongoose.trusted({ $ne: null })],
    ['$in', mongoose.trusted({ $in: [A.organizationId, B.organizationId] })],
  ])('refuses %s as the organization', async (_name, organizationId) => {
    await refused(() => Probe.find({ organizationId } as never));
  });

  it.each(['$lookup', '$unionWith', '$graphLookup', '$out', '$merge'])(
    'refuses %s in an aggregation, even when nested',
    async (stage) => {
      const match = { $match: { organizationId: new Types.ObjectId(A.organizationId) } };
      await refused(() => Probe.aggregate([match, { [stage]: {} } as never]));
      await refused(() => Probe.aggregate([match, { $facet: { x: [{ [stage]: {} }] } } as never]));
    },
  );

  it('refuses a system scope that is not on the list', async () => {
    await refused(() => Probe.find().setOptions({ systemScope: 'everything' }));
    expect(await Probe.find().setOptions(systemScope('own-memberships'))).toHaveLength(2);
  });

  it('requires an organization on new documents, and never lets it change', async () => {
    await expect(Probe.create({ label: 'lost' })).rejects.toThrow(/organizationId/);
    await expect(Probe.insertMany([{ label: 'lost' }])).rejects.toThrow(/organizationId/);
    await Probe.updateOne(A, { $set: { organizationId: B.organizationId, label: 'moved' } });
    expect(await scoped(Probe, A).count({ label: 'moved' })).toBe(1);
    expect(await scoped(Probe, B).count({})).toBe(1);
  });
});

describe('scoped repository', () => {
  it('reads, changes and counts inside one organization only', async () => {
    const a = scoped(Probe, A);
    expect((await a.find()).map((item) => item.label)).toEqual(['of A']);
    expect(await a.findOne({ label: 'of B' })).toBeNull();
    expect(await a.updateOne({ label: 'of B' }, { $set: { label: 'x' } })).toBeNull();
    expect(await a.updateMany({}, { $set: { label: 'changed' } })).toBe(1);
    expect(await a.aggregate({}, { $project: { label: 1, _id: 0 } })).toEqual([
      { label: 'changed' },
    ]);
    expect(await scoped(Probe, B).count({ label: 'of B' })).toBe(1);
  });

  it('refuses a filter that names another organization', () => {
    const filter = { organizationId: new Types.ObjectId(B.organizationId) } as object;
    expect(() => scoped(Probe, A).find(filter)).toThrow(TenantGuardError);
  });
});

it('knows every tenant collection, so that a purge forgets none', async () => {
  const modules = new URL('../src/modules/', import.meta.url);
  const expected: string[] = [];
  for await (const file of glob('*/*.model.ts', { cwd: modules })) {
    const source = await readFile(new URL(file, modules), 'utf8');
    if (source.includes('...tenantField')) expected.push(file.replace(/\.ts$/, ''));
  }
  const loaded = await readFile(new URL('../src/jobs/tenant-data.ts', import.meta.url), 'utf8');
  const listed = [...loaded.matchAll(/modules\/(.+\.model)'/g)].map((match) => match[1]);
  expect(expected.length).toBeGreaterThan(10);
  expect(listed.sort()).toEqual(expected.sort());
});

it('guards every model that has an organizationId', () => {
  // Both also exist for staff, who have no organization. For customers it is in every query.
  const owned = Object.values(mongoose.models).filter(
    (model) =>
      model.schema.path('organizationId') && !['Session', 'AuthToken'].includes(model.modelName),
  );
  expect(owned.filter((model) => !isGuarded(model.schema)).map((model) => model.modelName)).toEqual(
    [],
  );
  for (const model of tenantModels()) {
    expect(model.schema.path('organizationId').options).toMatchObject({
      required: true,
      immutable: true,
    });
  }
});
