import type { ApiCursorPage, AuditLogEntry } from '@deskora/shared';
import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { codeOf, useHarness, type Person } from './support/harness';

const t = useHarness();

const read = async (person: Person, query = '') =>
  (await t.as(person).get(`/audit-logs${query}`).expect(200)).body as ApiCursorPage<AuditLogEntry>;
const actions = ({ data }: ApiCursorPage<AuditLogEntry>) => data.map(({ action }) => action);

describe('the audit log', () => {
  it('tells who did what to whom, newest first', async () => {
    const world = await t.createWorld();
    const agent = await t.join(world, 'agent', { name: 'Ravi' });
    const path = `/workspaces/${world.org}/members/${agent.id}`;
    await t.as(world.owner).patch(path, { role: 'admin' }).expect(200);
    const log = await read(world.owner);
    expect(actions(log)).toEqual([
      'member.role_changed',
      'member.joined',
      'invitation.created',
      'workspace.created',
    ]);
    expect(log.data[0]).toMatchObject({
      actor: { id: world.owner.id, name: 'Acme Owner' },
      target: { type: 'member', id: agent.id, label: 'Ravi' },
      changes: [{ field: 'role', from: 'agent', to: 'admin' }],
    });
    expect(log.data[0]?.ip).toBeTruthy();
    // What we store for support is not for the screen.
    expect(log.data[0]).not.toHaveProperty('requestId');
  });

  it('can be filtered, and read part by part', async () => {
    const world = await t.createWorld();
    const { owner } = world;
    const admin = await t.join(world, 'admin', { name: 'Asha' });
    for (const name of ['One', 'Two', 'Three']) {
      await t.as(admin).post('/tags', { name, color: 'red' }).expect(201);
    }
    const tags = await read(owner, '?action=tag.created');
    expect(tags.data.map(({ target }) => target.label)).toEqual(['Three', 'Two', 'One']);
    expect(actions(await read(owner, `?actorId=${owner.id}`))).toEqual([
      'invitation.created',
      'workspace.created',
    ]);

    const seen: string[] = [];
    let cursor: string | null = '';
    while (cursor !== null) {
      const part: ApiCursorPage<AuditLogEntry> = await read(
        owner,
        `?action=tag.created&from=2020-01-01&limit=2${cursor && `&cursor=${cursor}`}`,
      );
      seen.push(...part.data.map(({ target }) => target.label));
      cursor = part.meta.nextCursor;
    }
    expect(seen).toEqual(['Three', 'Two', 'One']);
  });

  it('takes days in the timezone of the workspace', async () => {
    const { owner } = await t.createWorld();
    const entries = mongoose.models.AuditLog!.collection;
    // 00:00 on 10 December in Kolkata.
    await entries.updateMany({}, { $set: { createdAt: new Date('2026-12-09T18:30:00Z') } });
    const count = async (query: string) => (await read(owner, query)).data.length;
    expect(await count('?from=2026-12-10&to=2026-12-10')).toBe(1);
    expect(await count('?to=2026-12-09')).toBe(0);
    expect(await count('?from=2026-12-11')).toBe(0);
  });

  it('is for the owner only, and refuses what it does not know', async () => {
    const world = await t.createWorld();
    const admin = await t.join(world, 'admin');
    expect(codeOf(await t.as(admin).get('/audit-logs').expect(403))).toBe('FORBIDDEN');
    const owner = t.as(world.owner);
    await owner.get('/audit-logs?action=everything').expect(422);
    await owner.get('/audit-logs?from=2026-12-10&to=2026-12-09').expect(422);
    await owner.get('/audit-logs?cursor=broken').expect(422);
    await owner.delete('/audit-logs').expect(404);
  });
});
