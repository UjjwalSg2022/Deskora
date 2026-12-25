import {
  CLIENT_HEADER,
  type ApiPage,
  type CurrentUser,
  type Invitation,
  type InvitationPreview,
  type Member,
  type RefreshResult,
  type SignInResult,
  type TeamDetail,
  type TeamSummary,
  type Workspace,
  type WorkspaceSummary,
} from '@deskora/shared';
import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import {
  codeOf,
  cookieOf,
  dataOf,
  DAY,
  errorOf,
  MINUTE,
  NO_ID,
  ORIGIN,
  PASSWORD,
  travel,
  useHarness,
  type Person,
  type World,
} from './support/harness';

const t = useHarness();

const count = (model: string) => mongoose.models[model]!.collection.countDocuments();
const auditActions = async () => {
  const entries = await mongoose.models.AuditLog!.collection.find().sort({ _id: 1 }).toArray();
  return entries.map((entry) => entry.action as string);
};
const memberPath = (world: World, person?: Person) =>
  `/workspaces/${world.org}/members${person ? `/${person.id}` : ''}`;
const listMembers = async (person: Person, query = '') =>
  (await t.as(person).get(`/workspaces/${person.org}/members${query}`).expect(200))
    .body as ApiPage<Member>;
const statuses = (responses: { status: number }[]) =>
  responses.map((response) => response.status).sort();

describe('creating a workspace', () => {
  const body = { name: 'Acme Support', slug: 'acme', timezone: 'Asia/Kolkata' };

  it('creates the workspace, the owner, the default team and an audit entry', async () => {
    const asha = await t.createPerson('Asha');
    const response = await t.as(asha).post('/workspaces', body).expect(201);
    const workspace = dataOf<Workspace>(response);
    expect(workspace).toMatchObject({
      ...body,
      role: 'owner',
      status: 'active',
      purgeAt: null,
      settings: { adminsCanManageSla: true, portalEnabled: true, autoCloseDays: 7 },
    });
    expect(workspace.businessHours).toHaveLength(5);

    const { accessToken } = await t.switchTo(asha, workspace.id);
    const teams = dataOf<TeamSummary[]>(await t.as({ accessToken }).get('/teams').expect(200));
    expect(teams).toMatchObject([
      { id: workspace.defaultTeamId, name: 'General', isDefault: true, memberCount: 1 },
    ]);
    expect(await auditActions()).toEqual(['workspace.created']);
  });

  it.each(['acme', 'admin'])('refuses the taken or reserved slug "%s"', async (slug) => {
    await t.createWorld();
    const asha = await t.createPerson('Asha');
    const response = await t
      .as(asha)
      .post('/workspaces', { ...body, slug })
      .expect(409);
    expect(errorOf(response)).toMatchObject({ code: 'SLUG_TAKEN', details: [{ path: 'slug' }] });
    // Nothing is left behind from the failed attempt.
    for (const model of ['Organization', 'Team', 'Membership', 'AuditLog']) {
      expect(await count(model), model).toBe(1);
    }
    const query = `/workspaces/slug-availability?slug=${slug}`;
    const check = await t.as(asha).get(query).expect(200);
    expect(check.body).toEqual({ data: { available: false } });
  });

  it('gives a slug to one of two people who ask together', async () => {
    const [asha, ravi] = [await t.createPerson('Asha'), await t.createPerson('Ravi')];
    const responses = await Promise.all(
      [asha, ravi].map((person) => t.as(person).post('/workspaces', body)),
    );
    expect(statuses(responses)).toEqual([201, 409]);
    expect(await count('Organization')).toBe(1);
    expect(await count('Team')).toBe(1);
  });

  it.each([
    ['slug', 'Has Capitals'],
    ['slug', '-start'],
    ['slug', 'ab'],
    ['name', 'Visit https://evil.example'],
    ['name', '<b>Acme</b>'],
    ['timezone', 'Mars/Base'],
  ])('refuses the %s %j', async (field, value) => {
    const asha = await t.createPerson('Asha');
    const response = await t.as(asha).post('/workspaces', { ...body, [field]: value });
    expect(response.status).toBe(422);
    expect(errorOf(response).details?.[0]?.path).toBe(field);
  });
});

describe('switching between workspaces', () => {
  /** Asha owns Acme and works as an agent in Beta. */
  async function twoWorkspaces() {
    const acme = await t.createWorld('Acme', 'acme');
    const beta = await t.createWorld('Beta', 'beta');
    const invite = { email: acme.owner.email, role: 'agent' };
    await t.as(beta.owner).post(`/workspaces/${beta.org}/invitations`, invite).expect(201);
    const accepted = await t
      .as(acme.owner)
      .post('/invitations/accept', { token: await t.lastToken() })
      .expect(200);
    return { acme, beta, asha: acme.owner, inBeta: await t.personFrom(accepted) };
  }
  const refresh = (person: Person, organizationId?: string) =>
    t
      .raw('post', '/auth/refresh', undefined, organizationId ? { organizationId } : undefined)
      .set('Origin', ORIGIN)
      .set(CLIENT_HEADER, 'web')
      .set('Cookie', `deskora_refresh=${person.refreshToken}`);

  it('keeps two tabs apart, each with its own role', async () => {
    const { acme, beta, asha, inBeta } = await twoWorkspaces();
    const meIn = async (person: Person) =>
      dataOf<CurrentUser>(await t.as(person).get('/auth/me').expect(200));

    const [first, second] = [await meIn(asha), await meIn(inBeta)];
    expect(first.activeWorkspaceId).toBe(acme.org);
    expect(first.permissions).toContain('org.delete');
    expect(second.activeWorkspaceId).toBe(beta.org);
    expect(second.permissions).not.toContain('org.delete');
    expect(first.workspaces.map(({ slug, role }) => [slug, role])).toEqual([
      ['acme', 'owner'],
      ['beta', 'agent'],
    ]);
    // "Assign to me" in the app depends on these IDs, and each workspace has its own.
    expect(first.workspaces.map(({ membershipId }) => membershipId)).toEqual([asha.id, inBeta.id]);
  });

  it('refreshes each tab into the workspace it names', async () => {
    const { acme, beta, asha } = await twoWorkspaces();
    const responses = [await refresh(asha, acme.org), await refresh(asha, beta.org)];
    expect(responses.map((item) => dataOf<RefreshResult>(item).activeWorkspaceId)).toEqual([
      acme.org,
      beta.org,
    ]);
    for (const [index, org] of [acme.org, beta.org].entries()) {
      const { accessToken } = dataOf<RefreshResult>(responses[index]!);
      await t.as({ accessToken }).get(`/workspaces/${org}`).expect(200);
    }
  });

  it('starts the next login where the person worked last', async () => {
    const { acme, beta, asha } = await twoWorkspaces();
    expect((await t.login(asha.email)).org).toBe(beta.org);
    await t.switchTo(asha, acme.org);
    travel(MINUTE);
    const response = await refresh(asha);
    expect(dataOf<RefreshResult>(response).activeWorkspaceId).toBe(acme.org);
    expect((await t.login(asha.email)).org).toBe(acme.org);
  });

  it('stops working in a workspace right after removal, but not in the others', async () => {
    const { acme, beta, asha, inBeta } = await twoWorkspaces();
    await t.as(inBeta).get('/teams').expect(200);
    await t.as(beta.owner).delete(memberPath(beta, inBeta)).expect(204);

    // The access token is still valid. The membership is not.
    expect(codeOf(await t.as(inBeta).get('/teams').expect(403))).toBe('WORKSPACE_ACCESS_DENIED');
    await t.as(asha).post('/auth/switch-workspace', { organizationId: beta.org }).expect(404);
    await t.as(asha).get('/teams').expect(200);

    const tab = dataOf<RefreshResult>(await refresh(asha, beta.org).expect(200));
    expect(tab.activeWorkspaceId).toBeNull();
    const next = await t.login(asha.email);
    expect(next.org).toBe(acme.org);
  });
});

describe('workspace settings', () => {
  it('changes only what was sent and records it', async () => {
    const acme = await t.createWorld();
    const path = `/workspaces/${acme.org}`;
    const changes = { name: 'Acme Care', settings: { autoCloseDays: 14 } };
    const updated = dataOf<Workspace>(await t.as(acme.owner).patch(path, changes).expect(200));
    expect(updated).toMatchObject({
      name: 'Acme Care',
      timezone: 'Asia/Kolkata',
      settings: { adminsCanManageSla: true, portalEnabled: true, autoCloseDays: 14 },
    });
    const entry = await mongoose.models.AuditLog!.collection.findOne({
      action: 'workspace.updated',
    });
    expect(entry?.changes).toEqual([
      { field: 'name', from: 'Acme', to: 'Acme Care' },
      { field: 'autoCloseDays', from: 7, to: 14 },
    ]);
    expect(entry).toMatchObject({ requestId: expect.stringMatching(/^req_/) as string });

    for (const bad of [{}, { slug: 'new' }, { settings: {} }, { settings: { plan: 'free' } }]) {
      await t.as(acme.owner).patch(path, bad).expect(422);
    }
  });

  it('saves business hours in order, and admins need the setting', async () => {
    const acme = await t.createWorld();
    const admin = await t.join(acme, 'admin');
    const path = `/workspaces/${acme.org}/business-hours`;
    const morning = { weekday: 1, start: '09:00', end: '13:00' };
    const evening = { weekday: 1, start: '14:00', end: '24:00' };
    const saved = await t
      .as(admin)
      .put(path, { businessHours: [evening, morning] })
      .expect(200);
    expect(dataOf<Workspace>(saved).businessHours).toEqual([morning, evening]);

    for (const businessHours of [
      [],
      [{ weekday: 8, start: '09:00', end: '10:00' }],
      [{ weekday: 1, start: '10:00', end: '09:00' }],
      [morning, { weekday: 1, start: '12:00', end: '15:00' }],
    ]) {
      await t.as(admin).put(path, { businessHours }).expect(422);
    }

    const off = { settings: { adminsCanManageSla: false } };
    await t.as(acme.owner).patch(`/workspaces/${acme.org}`, off).expect(200);
    await t
      .as(admin)
      .put(path, { businessHours: [morning] })
      .expect(403);
    await t
      .as(acme.owner)
      .put(path, { businessHours: [morning] })
      .expect(200);
  });
});

describe('deleting a workspace', () => {
  it('needs the slug and password, closes it to others, and can be undone', async () => {
    const acme = await t.createWorld();
    const agent = await t.join(acme, 'agent');
    const owner = t.as(acme.owner);
    const path = `/workspaces/${acme.org}`;
    expect(codeOf(await owner.post(`${path}/restore`).expect(409))).toBe('NOT_PENDING_DELETION');
    await owner.delete(path, { confirmSlug: 'wrong', password: PASSWORD }).expect(422);
    await owner.delete(path, { confirmSlug: 'acme', password: 'wrong password' }).expect(401);

    const response = await owner
      .delete(path, { confirmSlug: 'acme', password: PASSWORD })
      .expect(202);
    const { purgeAt } = dataOf<{ purgeAt: string }>(response);
    expect(Date.parse(purgeAt) - Date.now()).toBeGreaterThan(29 * DAY);

    await t.as(agent).get('/teams').expect(403);
    expect(dataOf<WorkspaceSummary[]>(await t.as(agent).get('/workspaces'))).toEqual([]);
    await owner.get(path).expect(200);
    expect(codeOf(await owner.post('/teams', { name: 'Late' }).expect(403))).toBe(
      'WORKSPACE_READ_ONLY',
    );

    const restored = dataOf<Workspace>(await owner.post(`${path}/restore`).expect(200));
    expect(restored).toMatchObject({ status: 'active', purgeAt: null });
    await t.as(agent).get('/teams').expect(200);
  });

  it('is read-only for everyone while suspended, and the owner cannot lift that', async () => {
    const acme = await t.createWorld();
    await mongoose.models.Organization!.collection.updateOne({}, { $set: { status: 'suspended' } });
    const owner = t.as(acme.owner);
    await owner.get('/teams').expect(200);
    await owner.post('/teams', { name: 'Late' }).expect(403);
    const body = { confirmSlug: 'acme', password: PASSWORD };
    await owner.delete(`/workspaces/${acme.org}`, body).expect(403);
    await owner.post(`/workspaces/${acme.org}/restore`).expect(409);
  });
});

describe('ownership transfer', () => {
  it('swaps the roles and takes effect on the next request', async () => {
    const acme = await t.createWorld();
    const agent = await t.join(acme, 'agent');
    const path = `/workspaces/${acme.org}/transfer-ownership`;
    const body = { membershipId: agent.id, password: PASSWORD };
    await t.as(agent).post(path, body).expect(403);
    await t
      .as(acme.owner)
      .post(path, { ...body, password: 'wrong password' })
      .expect(401);
    await t
      .as(acme.owner)
      .post(path, { ...body, membershipId: acme.owner.id })
      .expect(409);

    expect(dataOf<Workspace>(await t.as(acme.owner).post(path, body).expect(200)).role).toBe(
      'admin',
    );
    await t.as(acme.owner).patch(`/workspaces/${acme.org}`, { name: 'Mine' }).expect(403);
    await t.as(agent).patch(`/workspaces/${acme.org}`, { name: 'Mine now' }).expect(200);
    const roles = (await listMembers(agent)).data.map(({ id, role }) => [id, role]);
    expect(Object.fromEntries(roles)).toEqual({ [acme.owner.id]: 'admin', [agent.id]: 'owner' });
  });

  it('leaves exactly one owner when two transfers race', async () => {
    const acme = await t.createWorld();
    const heirs = [await t.join(acme, 'agent'), await t.join(acme, 'admin')];
    const responses = await Promise.all(
      heirs.map((heir) =>
        t.as(acme.owner).post(`/workspaces/${acme.org}/transfer-ownership`, {
          membershipId: heir.id,
          password: PASSWORD,
        }),
      ),
    );
    expect(statuses(responses)).toEqual([200, 403]);
    const owners = await mongoose.models.Membership!.collection.find({ role: 'owner' }).toArray();
    expect(owners).toHaveLength(1);
  });

  it('is backed by the database, which refuses a second owner', async () => {
    const acme = await t.createWorld();
    const agent = await t.join(acme, 'agent');
    const update = mongoose.models.Membership!.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(agent.id) },
      { $set: { role: 'owner' } },
    );
    await expect(update).rejects.toThrow(/duplicate key/);
  });
});

describe('invitations', () => {
  const invite = (person: Person, body: object) =>
    t.as(person).post(`/workspaces/${person.org}/invitations`, body);
  const NEW = 'new@example.com';
  const accept = (body: object) => t.anonymous('post', '/invitations/accept', body);
  const details = { name: 'New Agent', password: PASSWORD };

  it('lets a new person join the right team with one form', async () => {
    const acme = await t.createWorld('Acme & Co', 'acme');
    const billing = await t.createTeam(acme, 'Billing');
    const sent = await invite(acme.owner, { email: NEW, role: 'agent', teamIds: [billing.id] });
    expect(dataOf<Invitation>(sent)).toMatchObject({ status: 'pending', expired: false });

    const email = await t.lastEmail();
    expect(email.to).toBe(NEW);
    expect(email.text).toContain('Acme & Co');
    expect(email.html).toContain('Acme &amp; Co');
    const token = await t.lastToken();
    expect(sent.text).not.toContain(token);

    const preview = await t.anonymous('post', '/invitations/preview', { token }).expect(200);
    expect(dataOf<InvitationPreview>(preview)).toEqual({
      workspaceName: 'Acme & Co',
      email: NEW,
      role: 'agent',
      accountExists: false,
    });

    const missing = await accept({ token }).expect(422);
    expect(errorOf(missing).details?.map((detail) => detail.path)).toEqual(['name', 'password']);
    const joined = await accept({ token, ...details }).expect(200);
    expect(dataOf<SignInResult>(joined).activeWorkspaceId).toBe(acme.org);
    expect(cookieOf(joined)).toMatchObject({ httpOnly: true, path: '/api/v1/auth' });
    const agent = await t.personFrom(joined);
    const me = (await listMembers(acme.owner)).data.find((member) => member.id === agent.id);
    expect(me).toMatchObject({ role: 'agent', teams: [{ id: billing.id, name: 'Billing' }] });
    // The link proved the email, so there is nothing left to verify.
    await t.login(NEW);
  });

  it('works once, even for two requests at the same moment', async () => {
    const acme = await t.createWorld();
    await invite(acme.owner, { email: NEW, role: 'agent' }).expect(201);
    const token = await t.lastToken();
    const responses = await Promise.all([
      accept({ token, ...details }),
      accept({ token, ...details }),
    ]);
    expect(statuses(responses).filter((status) => status === 200)).toHaveLength(1);
    expect(await count('Membership')).toBe(2);
    expect(codeOf(await accept({ token, ...details }).expect(400))).toBe('TOKEN_INVALID');
  });

  it('needs the owner of an existing account to be signed in', async () => {
    const acme = await t.createWorld();
    const ravi = await t.createPerson('Ravi');
    const other = await t.createPerson('Other');
    await invite(acme.owner, { email: ravi.email, role: 'agent' }).expect(201);
    const token = await t.lastToken();

    expect(codeOf(await accept({ token, ...details }).expect(401))).toBe('LOGIN_REQUIRED');
    const wrong = await t.as(other).post('/invitations/accept', { token }).expect(409);
    expect(codeOf(wrong)).toBe('EMAIL_MISMATCH');
    await t.raw('post', '/invitations/accept', 'expired', { token }).expect(401);
    const joined = await t.as(ravi).post('/invitations/accept', { token }).expect(200);
    expect(dataOf<SignInResult>(joined).workspaces).toMatchObject([{ slug: 'acme' }]);
    await t.login(ravi.email);
  });

  it('takes over a sign-up that a stranger never verified', async () => {
    const stranger = { name: 'Stranger', email: NEW, password: 'chosen by a stranger' };
    await t.anonymous('post', '/auth/register', stranger).expect(202);
    const oldLink = await t.lastToken();
    const acme = await t.createWorld();
    await invite(acme.owner, { email: NEW, role: 'agent' }).expect(201);
    await accept({ token: await t.lastToken(), ...details }).expect(200);

    const { email, password } = stranger;
    await t.anonymous('post', '/auth/login', { email, password }).expect(401);
    const old = { token: oldLink, password };
    await t.anonymous('post', '/auth/verify-email', old).expect(400);
    await t.login(NEW);
  });

  it('expires after 7 days and can then be sent again', async () => {
    const acme = await t.createWorld();
    const body = { email: NEW, role: 'agent' };
    const first = dataOf<Invitation>(await invite(acme.owner, body).expect(201));
    const token = await t.lastToken();
    expect(codeOf(await invite(acme.owner, body).expect(409))).toBe('INVITATION_PENDING');

    travel(7 * DAY + MINUTE);
    await accept({ token, ...details }).expect(400);
    const owner = await t.login(acme.owner.email);
    const again = dataOf<Invitation>(await invite(owner, body).expect(201));
    expect(again.id).toBe(first.id);
    await accept({ token: await t.lastToken(), ...details }).expect(200);
  });

  it('gets a new link when resent, and no link works after it is revoked', async () => {
    const acme = await t.createWorld();
    const sent = await invite(acme.owner, { email: NEW, role: 'agent' }).expect(201);
    const path = `/workspaces/${acme.org}/invitations/${dataOf<Invitation>(sent).id}`;
    const first = await t.lastToken();
    await t.as(acme.owner).post(`${path}/resend`).expect(200);
    const second = await t.lastToken();
    await accept({ token: first, ...details }).expect(400);

    await t.as(acme.owner).delete(path).expect(204);
    await accept({ token: second, ...details }).expect(400);
    const response = await t.as(acme.owner).delete(path).expect(409);
    expect(codeOf(response)).toBe('INVITATION_NOT_PENDING');
    const list = await t.as(acme.owner).get(`/workspaces/${acme.org}/invitations?status=pending`);
    expect(dataOf<Invitation[]>(list)).toEqual([]);
  });

  it('lets admins invite agents only, and handle only those invitations', async () => {
    const acme = await t.createWorld();
    const admin = await t.join(acme, 'admin');
    await invite(admin, { email: NEW, role: 'agent' }).expect(201);
    await invite(admin, { email: 'boss@example.com', role: 'admin' }).expect(403);
    await invite(acme.owner, { email: 'boss@example.com', role: 'owner' }).expect(422);
    const sent = await invite(acme.owner, { email: 'boss@example.com', role: 'admin' }).expect(201);
    const path = `/workspaces/${acme.org}/invitations/${dataOf<Invitation>(sent).id}`;
    await t.as(admin).post(`${path}/resend`).expect(403);
    await t.as(admin).delete(path).expect(403);
  });

  it('refuses a current member, and gives a returning one the same record', async () => {
    const acme = await t.createWorld();
    const agent = await t.join(acme, 'agent');
    const body = { email: agent.email, role: 'admin' };
    expect(codeOf(await invite(acme.owner, body).expect(409))).toBe('ALREADY_MEMBER');

    await t.as(acme.owner).delete(memberPath(acme, agent)).expect(204);
    await invite(acme.owner, body).expect(201);
    const token = await t.lastToken();
    const back = await t.as(agent).post('/invitations/accept', { token }).expect(200);
    expect((await t.personFrom(back)).id).toBe(agent.id);
    expect((await listMembers(agent)).data.find(({ id }) => id === agent.id)?.role).toBe('admin');
  });

  it('puts someone in the default team if theirs was archived meanwhile', async () => {
    const acme = await t.createWorld();
    const team = await t.createTeam(acme, 'Short lived');
    await invite(acme.owner, { email: NEW, role: 'agent', teamIds: [team.id] }).expect(201);
    const heir = { moveTicketsToTeamId: acme.workspace.defaultTeamId };
    await t.as(acme.owner).post(`/teams/${team.id}/archive`, heir).expect(200);
    await accept({ token: await t.lastToken(), ...details }).expect(200);
    const { data } = await listMembers(acme.owner, '?role=agent');
    expect(data[0]?.teams.map((item) => item.name)).toEqual(['General']);
  });

  it('stops working when the workspace is closed or the inviter is removed', async () => {
    const acme = await t.createWorld();
    const admin = await t.join(acme, 'admin');
    await invite(admin, { email: NEW, role: 'agent' }).expect(201);
    const byAdmin = await t.lastToken();
    await t.as(acme.owner).delete(memberPath(acme, admin)).expect(204);
    await accept({ token: byAdmin, ...details }).expect(400);

    await invite(acme.owner, { email: NEW, role: 'agent' }).expect(201);
    const byOwner = await t.lastToken();
    const body = { confirmSlug: 'acme', password: PASSWORD };
    await t.as(acme.owner).delete(`/workspaces/${acme.org}`, body).expect(202);
    await accept({ token: byOwner, ...details }).expect(400);
    await t.anonymous('post', '/invitations/preview', { token: byOwner }).expect(400);
  });

  it('are limited to 50 a day for one workspace and 5 for one person', async () => {
    const acme = await t.createWorld();
    const sent = await invite(acme.owner, { email: NEW, role: 'agent' }).expect(201);
    const path = `/workspaces/${acme.org}/invitations/${dataOf<Invitation>(sent).id}/resend`;
    for (let i = 0; i < 5; i += 1) await t.as(acme.owner).post(path).expect(200);
    await t.as(acme.owner).post(path).expect(429);
    for (let i = 0; i < 44; i += 1) {
      await invite(acme.owner, { email: `n${i}@example.com`, role: 'agent' }).expect(201);
    }
    await invite(acme.owner, { email: 'n44@example.com', role: 'agent' }).expect(429);
  });
});

describe('members', () => {
  it('are listed by page, search and filter', async () => {
    const acme = await t.createWorld();
    const team = await t.createTeam(acme, 'Billing');
    await t.join(acme, 'agent', { name: 'Zoya', teamIds: [team.id] });
    await t.join(acme, 'agent', { name: 'bala (night)' });
    const names = async (query: string) =>
      (await listMembers(acme.owner, query)).data.map((member) => member.name);

    expect(await names('')).toEqual(['Acme Owner', 'bala (night)', 'Zoya']);
    expect(await names('?search=(NIGHT')).toEqual(['bala (night)']);
    expect(await names('?search=.*')).toEqual([]);
    expect(await names(`?teamId=${team.id}`)).toEqual(['Zoya']);
    expect(await names('?role=owner')).toEqual(['Acme Owner']);
    expect(await names('?limit=2&page=2')).toEqual(['Zoya']);
    expect((await listMembers(acme.owner, '?limit=2')).meta).toEqual({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
    });
    for (const bad of ['?limit=101', '?page=0', '?status[$ne]=x', '?teamId=nope', '?x=1']) {
      await t
        .as(acme.owner)
        .get(`${memberPath(acme)}${bad}`)
        .expect(422);
    }
  });

  it('show agents names, teams and presence only, with no way around it', async () => {
    const acme = await t.createWorld();
    const agent = await t.join(acme, 'agent');
    const suspended = await t.join(acme, 'agent');
    await t.as(acme.owner).patch(memberPath(acme, suspended), { status: 'suspended' }).expect(200);

    const { data } = await listMembers(agent);
    expect(data).toHaveLength(2);
    for (const member of data) {
      expect(Object.keys(member).sort()).toEqual(['id', 'name', 'presence', 'teams']);
    }
    await t
      .as(agent)
      .get(`${memberPath(acme)}?role=owner`)
      .expect(403);
    // Searching by email would confirm an address that the list hides.
    expect((await listMembers(agent, '?search=example.com')).data).toEqual([]);
    expect((await listMembers(acme.owner, '?search=example.com')).data).toHaveLength(3);
  });

  it('change role, teams and status, and it counts on the next request', async () => {
    const acme = await t.createWorld();
    const agent = await t.join(acme, 'agent');
    const team = await t.createTeam(acme, 'Billing');
    const change = (body: object) => t.as(acme.owner).patch(memberPath(acme, agent), body);

    await t.as(agent).post('/teams', { name: 'Mine' }).expect(403);
    await change({ role: 'admin', teamIds: [] }).expect(200);
    await t.as(agent).post('/teams', { name: 'Mine' }).expect(201);
    // Back to agent without a team: the default team is the safe place.
    const demoted = dataOf<Member>(await change({ role: 'agent' }).expect(200));
    expect(demoted.teams.map((item) => item.name)).toEqual(['General']);
    await change({ teamIds: [team.id] }).expect(200);
    expect(codeOf(await change({ teamIds: [] }).expect(409))).toBe('AGENT_NEEDS_TEAM');
    await change({ teamIds: [NO_ID] }).expect(422);

    await change({ status: 'suspended' }).expect(200);
    await t.as(agent).get('/teams').expect(403);
    await change({ status: 'active' }).expect(200);
    await t.as(agent).get('/teams').expect(200);
    expect((await auditActions()).filter((action) => action.startsWith('member.'))).toEqual([
      'member.joined',
      'member.role_changed',
      'member.teams_changed',
      'member.role_changed',
      'member.teams_changed',
      'member.teams_changed',
      'member.suspended',
      'member.reactivated',
    ]);
  });

  it('protect the owner, admins and yourself', async () => {
    const acme = await t.createWorld();
    const admin = await t.join(acme, 'admin');
    const second = await t.join(acme, 'admin');
    const agent = await t.join(acme, 'agent');
    const asAdmin = t.as(admin);
    const expectCode = async (target: Person, code: string, body: object = { role: 'agent' }) => {
      expect(codeOf(await asAdmin.patch(memberPath(acme, target), body))).toBe(code);
      if (code !== 'FORBIDDEN' || target !== agent) {
        expect(codeOf(await asAdmin.delete(memberPath(acme, target)))).toBe(code);
      }
    };
    await expectCode(acme.owner, 'OWNER_PROTECTED');
    await expectCode(admin, 'CANNOT_CHANGE_SELF');
    await expectCode(second, 'FORBIDDEN');
    await expectCode(agent, 'FORBIDDEN', { role: 'admin' });
    await asAdmin.delete(memberPath(acme, agent)).expect(204);
    await asAdmin.delete(memberPath(acme, agent)).expect(404);
    await t.as(acme.owner).delete(memberPath(acme, second)).expect(204);
    await t
      .as(acme.owner)
      .patch(`${memberPath(acme)}/bad-id`, { role: 'agent' })
      .expect(404);
  });

  it('can leave, except the owner', async () => {
    const acme = await t.createWorld();
    const agent = await t.join(acme, 'agent');
    const leave = `/workspaces/${acme.org}/leave`;
    expect(codeOf(await t.as(acme.owner).post(leave).expect(409))).toBe('OWNER_PROTECTED');
    await t.as(agent).post(leave).expect(204);
    await t.as(agent).post(leave).expect(403);
    expect((await listMembers(acme.owner)).data).toHaveLength(1);
    expect((await listMembers(acme.owner, '?status=removed')).data).toHaveLength(1);
  });
});

describe('teams', () => {
  it('are created with members and a lead', async () => {
    const acme = await t.createWorld();
    const agent = await t.join(acme, 'agent', { name: 'Bala' });
    const body = { name: 'Billing', membershipIds: [agent.id], leadMembershipId: agent.id };
    const team = dataOf<TeamDetail>(await t.as(acme.owner).post('/teams', body).expect(201));
    expect(team).toMatchObject({
      name: 'Billing',
      leadMembershipId: agent.id,
      memberCount: 1,
      members: [{ id: agent.id, name: 'Bala' }],
    });

    const post = (changes: object) => t.as(acme.owner).post('/teams', { name: 'X1', ...changes });
    expect(codeOf(await post({ name: 'BILLING' }).expect(409))).toBe('NAME_TAKEN');
    expect(codeOf(await post({ leadMembershipId: agent.id }).expect(409))).toBe('LEAD_NOT_IN_TEAM');
    await post({ membershipIds: [NO_ID] }).expect(422);
  });

  it('change name and lead, and lose the lead who leaves', async () => {
    const acme = await t.createWorld();
    const agent = await t.join(acme, 'agent');
    const team = await t.createTeam(acme, 'Billing', [agent.id]);
    const owner = t.as(acme.owner);
    const path = `/teams/${team.id}`;
    const wrongLead = { leadMembershipId: acme.owner.id };
    expect(codeOf(await owner.patch(path, wrongLead).expect(409))).toBe('LEAD_NOT_IN_TEAM');
    expect(codeOf(await owner.patch(path, { name: 'general' }).expect(409))).toBe('NAME_TAKEN');
    const changes = { name: 'Payments', leadMembershipId: agent.id };
    expect(dataOf<TeamDetail>(await owner.patch(path, changes).expect(200))).toMatchObject(changes);

    const response = await owner.put(`${path}/members`, { membershipIds: [acme.owner.id] });
    expect(dataOf<TeamDetail>(response)).toMatchObject({
      leadMembershipId: null,
      members: [{ id: acme.owner.id }],
    });
  });

  it('never leave an agent without a team', async () => {
    const acme = await t.createWorld();
    const team = await t.createTeam(acme, 'Billing');
    const agent = await t.join(acme, 'agent', { teamIds: [team.id] });
    const owner = t.as(acme.owner);
    const empty = await owner.put(`/teams/${team.id}/members`, { membershipIds: [] }).expect(409);
    expect(codeOf(empty)).toBe('AGENT_NEEDS_TEAM');
    const heir = { moveTicketsToTeamId: acme.workspace.defaultTeamId };
    const archive = () => owner.post(`/teams/${team.id}/archive`, heir);
    expect(codeOf(await archive().expect(409))).toBe('AGENT_NEEDS_TEAM');

    const general = acme.workspace.defaultTeamId;
    const both = { teamIds: [team.id, general] };
    await owner.patch(memberPath(acme, agent), both).expect(200);
    // Two people take the agent out of a different team at the same moment.
    const responses = await Promise.all([
      owner.put(`/teams/${team.id}/members`, { membershipIds: [] }),
      owner.put(`/teams/${general}/members`, { membershipIds: [acme.owner.id] }),
    ]);
    expect(statuses(responses)).toEqual([200, 409]);
    expect((await listMembers(acme.owner, '?role=agent')).data[0]?.teams).toHaveLength(1);
  });

  it('are archived, which frees the name, but never the default one', async () => {
    const acme = await t.createWorld();
    const team = await t.createTeam(acme, 'Billing', [acme.owner.id]);
    const owner = t.as(acme.owner);
    const defaultPath = `/teams/${acme.workspace.defaultTeamId}/archive`;
    const heir = { moveTicketsToTeamId: acme.workspace.defaultTeamId };
    expect(codeOf(await owner.post(defaultPath, heir).expect(409))).toBe('DEFAULT_TEAM');
    const path = `/teams/${team.id}/archive`;
    const archived = dataOf<TeamDetail>(await owner.post(path, heir).expect(200));
    expect(archived).toMatchObject({ memberCount: 0, archivedAt: expect.any(String) as string });

    await owner.patch(`/teams/${team.id}`, { name: 'Again' }).expect(404);
    await owner.post(path, heir).expect(404);
    await t.createTeam(acme, 'Billing');
    expect(dataOf<TeamSummary[]>(await owner.get('/teams'))).toHaveLength(2);
    const all = await owner.get('/teams?includeArchived=true');
    expect(dataOf<TeamSummary[]>(all)).toHaveLength(3);
  });
});
