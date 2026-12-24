import type { Permission } from '@deskora/shared';
import { SignJWT } from 'jose';
import mongoose from 'mongoose';
import { beforeEach, describe, expect, it } from 'vitest';
import { featureRoutes } from '../src/app';
import { tenantModels } from '../src/tenancy/tenant-guard';
import {
  codeOf,
  dataOf,
  env,
  PASSWORD,
  useHarness,
  type Person,
  type World,
} from './support/harness';

/**
 * Proves that one organization cannot reach another. Organization A holds secrets. For
 * every route, organization B's owner uses A's IDs in the path, query and body.
 *
 * A new route fails the last test here until it is added to one of these two lists.
 */
const t = useHarness();

/** Every name in organization A contains this, so a leak is easy to find in a response. */
const MARK = 'Zebra';

interface Fixture extends World {
  agent: Person;
  teamId: string;
  invitationId: string;
}
let a: Fixture;
let b: Fixture;

interface TenantRoute {
  permission: Permission;
  /** Requests by B that carry A's IDs. The answer must be 404 or 422. */
  attacks?: () => [path: string, body?: object][];
  /** A request about B itself, which must succeed without showing anything of A. */
  own?: () => [path: string, body?: object];
}

const TENANT_ROUTES: Record<string, TenantRoute> = {
  'GET /workspaces/:workspaceId': {
    permission: 'org.read',
    attacks: () => [[`/workspaces/${a.org}`]],
    own: () => [`/workspaces/${b.org}`],
  },
  'PATCH /workspaces/:workspaceId': {
    permission: 'org.update',
    attacks: () => [[`/workspaces/${a.org}`, { name: 'Taken over' }]],
  },
  'PUT /workspaces/:workspaceId/business-hours': {
    permission: 'sla.manage',
    attacks: () => [
      [
        `/workspaces/${a.org}/business-hours`,
        { businessHours: [{ weekday: 1, start: '01:00', end: '02:00' }] },
      ],
    ],
  },
  'DELETE /workspaces/:workspaceId': {
    permission: 'org.delete',
    attacks: () => [
      [`/workspaces/${a.org}`, { confirmSlug: a.workspace.slug, password: PASSWORD }],
      [`/workspaces/${b.org}`, { confirmSlug: a.workspace.slug, password: PASSWORD }],
    ],
  },
  'POST /workspaces/:workspaceId/restore': {
    permission: 'org.delete',
    attacks: () => [[`/workspaces/${a.org}/restore`]],
  },
  'POST /workspaces/:workspaceId/transfer-ownership': {
    permission: 'org.transfer',
    attacks: () => [
      [`/workspaces/${a.org}/transfer-ownership`, { membershipId: a.agent.id, password: PASSWORD }],
      [`/workspaces/${b.org}/transfer-ownership`, { membershipId: a.agent.id, password: PASSWORD }],
    ],
  },
  'GET /workspaces/:workspaceId/members': {
    permission: 'members.read',
    attacks: () => [[`/workspaces/${a.org}/members`]],
    own: () => [`/workspaces/${b.org}/members?search=${MARK}`],
  },
  'PATCH /workspaces/:workspaceId/members/:membershipId': {
    permission: 'members.manage',
    attacks: () => [
      [`/workspaces/${a.org}/members/${a.agent.id}`, { role: 'admin' }],
      [`/workspaces/${b.org}/members/${a.agent.id}`, { role: 'admin' }],
      [`/workspaces/${b.org}/members/${b.agent.id}`, { teamIds: [a.teamId] }],
      [`/workspaces/${b.org}/members/${b.agent.id}`, { teamIds: [b.teamId, a.teamId] }],
    ],
  },
  'DELETE /workspaces/:workspaceId/members/:membershipId': {
    permission: 'members.manage',
    attacks: () => [
      [`/workspaces/${a.org}/members/${a.agent.id}`],
      [`/workspaces/${b.org}/members/${a.agent.id}`],
    ],
  },
  'POST /workspaces/:workspaceId/leave': {
    permission: 'org.read',
    attacks: () => [[`/workspaces/${a.org}/leave`]],
  },
  'GET /workspaces/:workspaceId/invitations': {
    permission: 'members.invite',
    attacks: () => [[`/workspaces/${a.org}/invitations`]],
    own: () => [`/workspaces/${b.org}/invitations`],
  },
  'POST /workspaces/:workspaceId/invitations': {
    permission: 'members.invite',
    attacks: () => [
      [`/workspaces/${a.org}/invitations`, { email: 'spy@example.com', role: 'admin' }],
      [
        `/workspaces/${b.org}/invitations`,
        { email: 'spy@example.com', role: 'agent', teamIds: [a.teamId] },
      ],
    ],
    // The same person can be invited by both, and neither learns about the other.
    own: () => [
      `/workspaces/${b.org}/invitations`,
      { email: `${MARK}-invited@example.com`.toLowerCase(), role: 'agent' },
    ],
  },
  'POST /workspaces/:workspaceId/invitations/:invitationId/resend': {
    permission: 'members.invite',
    attacks: () => [
      [`/workspaces/${a.org}/invitations/${a.invitationId}/resend`],
      [`/workspaces/${b.org}/invitations/${a.invitationId}/resend`],
    ],
  },
  'DELETE /workspaces/:workspaceId/invitations/:invitationId': {
    permission: 'members.invite',
    attacks: () => [
      [`/workspaces/${a.org}/invitations/${a.invitationId}`],
      [`/workspaces/${b.org}/invitations/${a.invitationId}`],
    ],
  },
  'GET /teams': { permission: 'teams.read', own: () => ['/teams?includeArchived=true'] },
  'POST /teams': {
    permission: 'teams.manage',
    attacks: () => [
      ['/teams', { name: 'Spies', membershipIds: [a.agent.id] }],
      ['/teams', { name: 'Spies', membershipIds: [a.agent.id], leadMembershipId: a.agent.id }],
    ],
    // Names are unique inside one organization only.
    own: () => ['/teams', { name: `${MARK} Team` }],
  },
  'GET /teams/:teamId': {
    permission: 'teams.read',
    attacks: () => [[`/teams/${a.teamId}`]],
    own: () => [`/teams/${b.teamId}`],
  },
  'PATCH /teams/:teamId': {
    permission: 'teams.manage',
    attacks: () => [[`/teams/${a.teamId}`, { name: 'Taken over' }]],
  },
  'PUT /teams/:teamId/members': {
    permission: 'teams.manage',
    attacks: () => [
      [`/teams/${a.teamId}/members`, { membershipIds: [] }],
      [`/teams/${b.teamId}/members`, { membershipIds: [b.agent.id, a.agent.id] }],
    ],
  },
  'POST /teams/:teamId/archive': {
    permission: 'teams.manage',
    attacks: () => [[`/teams/${a.teamId}/archive`]],
  },
};

/** Routes that do not work inside one workspace. Other tests cover them. */
const OTHER_ROUTES = [
  'POST /auth/register',
  'POST /auth/verify-email',
  'POST /auth/resend-verification',
  'POST /auth/login',
  'POST /auth/refresh',
  'POST /auth/logout',
  'POST /auth/forgot-password',
  'POST /auth/reset-password',
  'POST /auth/change-password',
  'POST /auth/switch-workspace',
  'GET /auth/me',
  'PATCH /auth/me',
  'GET /auth/sessions',
  'DELETE /auth/sessions',
  'DELETE /auth/sessions/:sessionId',
  'POST /workspaces',
  'GET /workspaces',
  'GET /workspaces/slug-availability',
  'POST /invitations/preview',
  'POST /invitations/accept',
];

async function createFixture(name: string, slug: string): Promise<Fixture> {
  const world = await t.createWorld(name, slug);
  const agent = await t.join(world, 'agent', { name: `${name} Agent` });
  const team = await t.createTeam(world, `${name} Team`, [agent.id]);
  const invited = { email: `${name.toLowerCase()}-invited@example.com`, role: 'agent' };
  const invitation = await t
    .as(world.owner)
    .post(`/workspaces/${world.org}/invitations`, invited)
    .expect(201);
  await t.background.idle();
  return { ...world, agent, teamId: team.id, invitationId: dataOf<{ id: string }>(invitation).id };
}

/** Everything stored for organization A, to prove that an attack changed nothing. */
async function snapshotOfA(): Promise<string> {
  const organizationId = new mongoose.Types.ObjectId(a.org);
  const lists = await Promise.all([
    mongoose.models.Organization!.collection.find({ _id: organizationId }).toArray(),
    ...tenantModels().map((model) =>
      model.collection.find({ organizationId }).sort({ _id: 1 }).toArray(),
    ),
  ]);
  return JSON.stringify(lists);
}

const methodOf = (route: string) =>
  route.split(' ')[0]!.toLowerCase() as 'get' | 'post' | 'patch' | 'put' | 'delete';

/** Puts real IDs of one organization into a route pattern. */
const fill = (route: string, { org, agent, teamId, invitationId }: Fixture) =>
  route
    .split(' ')[1]!
    .replace(':workspaceId', org)
    .replace(':membershipId', agent.id)
    .replace(':teamId', teamId)
    .replace(':invitationId', invitationId);

const routes = Object.entries(TENANT_ROUTES);

beforeEach(async () => {
  a = await createFixture(MARK, 'zebra');
  b = await createFixture('Beta', 'beta');
});

describe('organization B against organization A', () => {
  it.each(routes.filter(([, route]) => route.attacks))(
    '%s refuses every ID of A and changes nothing',
    async (route, { attacks }) => {
      const before = await snapshotOfA();
      for (const [path, body] of attacks!()) {
        const response = await t.raw(methodOf(route), path, b.owner.accessToken, body);
        expect([404, 422], `${path} answered ${response.status}`).toContain(response.status);
        expect(response.text).not.toMatch(new RegExp(MARK, 'i'));
      }
      expect(await snapshotOfA()).toBe(before);
    },
  );

  it.each(routes.filter(([, route]) => route.own))(
    '%s about B shows nothing of A',
    async (route, { own }) => {
      const before = await snapshotOfA();
      const [path, body] = own!();
      const response = await t.raw(methodOf(route), path, b.owner.accessToken, body);
      expect(response.status).toBeLessThan(300);
      for (const secret of [a.org, a.agent.id, a.owner.id, a.teamId, a.invitationId]) {
        expect(response.text).not.toContain(secret);
      }
      if (!body) expect(response.text).not.toMatch(new RegExp(MARK, 'i'));
      expect(await snapshotOfA()).toBe(before);
    },
  );
});

describe('the workspace in the token', () => {
  /** Signed with the real secret: what if a token for A ever reached someone from B? */
  async function tokenOfBForA(): Promise<string> {
    const session = await mongoose.models.Session!.collection.findOne({
      principalId: new mongoose.Types.ObjectId(b.owner.userId),
    });
    return new SignJWT({ sid: session!._id.toString(), org: a.org })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(b.owner.userId)
      .setIssuer('deskora')
      .setAudience('staff')
      .setExpirationTime('15m')
      .sign(new TextEncoder().encode(env.JWT_STAFF_SECRET));
  }

  it('is checked against the membership on every tenant route', async () => {
    const token = await tokenOfBForA();
    const before = await snapshotOfA();
    for (const [route] of routes) {
      const response = await t.raw(methodOf(route), fill(route, a), token);
      expect(`${route} ${response.status} ${codeOf(response)}`).toBe(
        `${route} 403 WORKSPACE_ACCESS_DENIED`,
      );
    }
    expect(await snapshotOfA()).toBe(before);
  });

  it('is needed on every tenant route, and so is signing in', async () => {
    const newcomer = await t.createPerson('No Workspace');
    for (const [route] of routes) {
      const path = fill(route, b);
      expect((await t.raw(methodOf(route), path, newcomer.accessToken)).status).toBe(403);
      expect((await t.raw(methodOf(route), path)).status).toBe(401);
    }
  });

  it('cannot be obtained for a workspace of others', async () => {
    const other = { organizationId: a.org };
    await t.as(b.owner).post('/auth/switch-workspace', other).expect(404);
    const me = dataOf<{ workspaces: { id: string }[] }>(await t.as(b.owner).get('/auth/me'));
    expect(me.workspaces.map((workspace) => workspace.id)).toEqual([b.org]);
  });
});

describe('roles', () => {
  it('get 403 on exactly the routes that the matrix denies them', async () => {
    const admin = await t.join(b, 'admin');
    const { ROLE_PERMISSIONS } = await import('@deskora/shared');
    const people = { admin, agent: b.agent };
    for (const [route, { permission }] of routes) {
      for (const role of ['admin', 'agent'] as const) {
        // An unknown field fails validation after the permission check, so nothing changes.
        const path = fill(route, b);
        const denied = ROLE_PERMISSIONS[permission][role] === 'none';
        if (!denied && !/^(GET|PATCH|PUT)/.test(route)) continue;
        const response = await t.raw(methodOf(route), path, people[role].accessToken, {
          unknown: true,
        });
        expect(`${role} ${route} ${response.status === 403}`).toBe(`${role} ${route} ${denied}`);
      }
    }
  });
});

it('knows every route', () => {
  const actual = featureRoutes(t.dependencies()).flatMap(([mount, router]) =>
    router.stack.flatMap(({ route }) => {
      if (!route) return [];
      const path = `${mount}${route.path === '/' ? '' : route.path}`;
      return route.stack
        .map((layer) => layer.method)
        .filter((method, index, all) => method && all.indexOf(method) === index)
        .map((method) => `${method.toUpperCase()} ${path}`);
    }),
  );
  expect(actual.sort()).toEqual([...Object.keys(TENANT_ROUTES), ...OTHER_ROUTES].sort());
});
