import {
  API_PREFIX,
  DEFAULT_NOTIFICATION_PREFERENCES,
  type Article,
  type ArticleCategory,
  type Attachment,
  type BulkTicketResult,
  type Customer,
  type Permission,
  type SlaPolicy,
  type Tag,
  type TicketDetail,
} from '@deskora/shared';
import { SignJWT } from 'jose';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { featureRoutes } from '../src/app';
import { deliver } from '../src/modules/notifications/notification-delivery.service';
import { tenantModels } from '../src/tenancy/tenant-guard';
import {
  codeOf,
  dataOf,
  env,
  errorOf,
  NO_ID,
  ORIGIN,
  PASSWORD,
  useHarness,
  type Person,
  type World,
} from './support/harness';
import { SLA_TERMS, ticketHelpers } from './support/tickets';

/**
 * Proves that one organization cannot reach another. Organization A holds secrets. For
 * every route, organization B's owner uses A's IDs in the path, query and body.
 *
 * A new route fails the last test here until it is added to one of these two lists.
 */
const t = useHarness();
const h = ticketHelpers(t);

/** Every name in organization A contains this, so a leak is easy to find in a response. */
const MARK = 'Zebra';

interface Fixture extends World {
  agent: Person;
  teamId: string;
  invitationId: string;
  categoryId: string;
  tagId: string;
  customerId: string;
  ticketId: string;
  slaPolicyId: string;
  notificationId: string;
  /** A file in the ticket, and one that its uploader has not sent yet. */
  attachmentId: string;
  unsentId: string;
  articleId: string;
  articleCategoryId: string;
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

const SPY_MESSAGE = { body: 'Spy', clientMessageId: '3f0c8f5e-6d8b-4a51-9f0e-0d6c1a2b3c4d' };

const REPORT_PERMISSIONS: Record<string, Permission> = {
  teams: 'analytics.team',
  me: 'analytics.self',
};
/** Wide enough to hold the tickets of both organizations in every timezone. */
function thisWeek(): string {
  const day = (offset: number) =>
    new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  return `from=${day(-3)}&to=${day(3)}`;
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
    attacks: () => [
      [`/teams/${a.teamId}/archive`, { moveTicketsToTeamId: b.workspace.defaultTeamId }],
      [`/teams/${b.teamId}/archive`, { moveTicketsToTeamId: a.teamId }],
    ],
  },
  'GET /customers': {
    permission: 'customers.read',
    own: () => ['/customers?search=Zeb'],
  },
  'POST /customers': {
    permission: 'customers.write',
    // The same person can be a customer of both.
    own: () => ['/customers', { name: `${MARK} Customer`, email: 'zebra-customer@example.com' }],
  },
  'GET /customers/:customerId': {
    permission: 'customers.read',
    attacks: () => [[`/customers/${a.customerId}`]],
    own: () => [`/customers/${b.customerId}`],
  },
  'PATCH /customers/:customerId': {
    permission: 'customers.write',
    attacks: () => [[`/customers/${a.customerId}`, { name: 'Taken over' }]],
  },
  'POST /customers/:customerId/block': {
    permission: 'customers.block',
    attacks: () => [[`/customers/${a.customerId}/block`]],
  },
  'POST /customers/:customerId/unblock': {
    permission: 'customers.block',
    attacks: () => [[`/customers/${a.customerId}/unblock`]],
  },
  'DELETE /customers/:customerId': {
    permission: 'customers.delete',
    attacks: () => [[`/customers/${a.customerId}`]],
  },
  'GET /categories': {
    permission: 'taxonomy.read',
    own: () => ['/categories?includeArchived=true'],
  },
  'POST /categories': {
    permission: 'taxonomy.manage',
    attacks: () => [
      ['/categories', { name: 'Spies', defaultTeamId: a.teamId }],
      ['/categories', { name: 'Spies', slaPolicyId: a.slaPolicyId }],
    ],
    own: () => ['/categories', { name: `${MARK} Category` }],
  },
  'PATCH /categories/:categoryId': {
    permission: 'taxonomy.manage',
    attacks: () => [
      [`/categories/${a.categoryId}`, { name: 'Taken over' }],
      [`/categories/${b.categoryId}`, { defaultTeamId: a.teamId }],
      [`/categories/${b.categoryId}`, { slaPolicyId: a.slaPolicyId }],
    ],
  },
  'GET /tags': { permission: 'taxonomy.read', own: () => ['/tags'] },
  'POST /tags': {
    permission: 'taxonomy.manage',
    own: () => ['/tags', { name: `${MARK} Tag`, color: 'red' }],
  },
  'PATCH /tags/:tagId': {
    permission: 'taxonomy.manage',
    attacks: () => [[`/tags/${a.tagId}`, { name: 'Taken over' }]],
  },
  'DELETE /tags/:tagId': {
    permission: 'taxonomy.manage',
    attacks: () => [[`/tags/${a.tagId}`]],
  },
  'GET /sla-policies': { permission: 'sla.read', own: () => ['/sla-policies'] },
  'POST /sla-policies': {
    permission: 'sla.manage',
    own: () => ['/sla-policies', { ...SLA_TERMS, name: `${MARK} Policy` }],
  },
  'GET /sla-policies/:policyId': {
    permission: 'sla.read',
    attacks: () => [[`/sla-policies/${a.slaPolicyId}`]],
    own: () => [`/sla-policies/${b.slaPolicyId}`],
  },
  'PATCH /sla-policies/:policyId': {
    permission: 'sla.manage',
    attacks: () => [[`/sla-policies/${a.slaPolicyId}`, { name: 'Taken over' }]],
  },
  'POST /sla-policies/:policyId/make-default': {
    permission: 'sla.manage',
    attacks: () => [[`/sla-policies/${a.slaPolicyId}/make-default`]],
  },
  'DELETE /sla-policies/:policyId': {
    permission: 'sla.manage',
    attacks: () => [[`/sla-policies/${a.slaPolicyId}`]],
  },
  'GET /notifications': { permission: 'notifications.self', own: () => ['/notifications'] },
  'GET /notifications/unread-count': {
    permission: 'notifications.self',
    own: () => ['/notifications/unread-count'],
  },
  'PATCH /notifications/:notificationId/read': {
    permission: 'notifications.self',
    attacks: () => [[`/notifications/${a.notificationId}/read`]],
    own: () => [`/notifications/${b.notificationId}/read`],
  },
  'POST /notifications/read-all': {
    permission: 'notifications.self',
    own: () => ['/notifications/read-all'],
  },
  'GET /notification-preferences': {
    permission: 'notifications.self',
    own: () => ['/notification-preferences'],
  },
  'PUT /notification-preferences': {
    permission: 'notifications.self',
    own: () => ['/notification-preferences', DEFAULT_NOTIFICATION_PREFERENCES],
  },
  'GET /tickets': { permission: 'tickets.read', own: () => ['/tickets?q=Zebra'] },
  'GET /tickets/counts': { permission: 'tickets.read', own: () => ['/tickets/counts'] },
  'POST /tickets': {
    permission: 'tickets.create',
    attacks: () => {
      const valid = { subject: 'Spy', description: 'Spy', customerId: b.customerId };
      return [
        ['/tickets', { ...valid, customerId: a.customerId }],
        ['/tickets', { ...valid, categoryId: a.categoryId }],
        ['/tickets', { ...valid, tagIds: [b.tagId, a.tagId] }],
        ['/tickets', { ...valid, assignedTeamId: a.teamId }],
      ];
    },
    own: () => [
      '/tickets',
      {
        subject: 'Mine',
        description: 'Mine',
        customer: { name: 'Someone', email: 'zebra-customer@example.com' },
      },
    ],
  },
  'POST /tickets/bulk': {
    permission: 'tickets.bulk',
    // Tickets of A answer 200 with a failure for each ticket. A test below covers that.
    attacks: () => [
      ['/tickets/bulk', { ticketIds: [], action: { type: 'delete', organizationId: a.org } }],
    ],
  },
  'GET /tickets/:ticketId': {
    permission: 'tickets.read',
    attacks: () => [[`/tickets/${a.ticketId}`]],
    own: () => [`/tickets/${b.ticketId}`],
  },
  'PATCH /tickets/:ticketId': {
    permission: 'tickets.update',
    attacks: () => [
      [`/tickets/${a.ticketId}`, { version: 1, subject: 'Taken over' }],
      [`/tickets/${b.ticketId}`, { version: 1, categoryId: a.categoryId }],
      [`/tickets/${b.ticketId}`, { version: 1, tagIds: [a.tagId] }],
    ],
  },
  'PATCH /tickets/:ticketId/assign': {
    permission: 'tickets.assign',
    attacks: () => [
      [`/tickets/${a.ticketId}/assign`, { version: 1, assignedAgentId: b.agent.id }],
      [`/tickets/${b.ticketId}/assign`, { version: 1, assignedTeamId: a.teamId }],
    ],
  },
  'PATCH /tickets/:ticketId/status': {
    permission: 'tickets.change_status',
    attacks: () => [[`/tickets/${a.ticketId}/status`, { version: 1, status: 'resolved' }]],
  },
  'DELETE /tickets/:ticketId': {
    permission: 'tickets.delete',
    attacks: () => [[`/tickets/${a.ticketId}`]],
  },
  'POST /tickets/:ticketId/restore': {
    permission: 'tickets.delete',
    attacks: () => [[`/tickets/${a.ticketId}/restore`]],
  },
  'GET /tickets/:ticketId/activity': {
    permission: 'tickets.read',
    attacks: () => [[`/tickets/${a.ticketId}/activity`]],
    own: () => [`/tickets/${b.ticketId}/activity`],
  },
  'GET /tickets/:ticketId/messages': {
    permission: 'messages.read',
    attacks: () => [[`/tickets/${a.ticketId}/messages`]],
    own: () => [`/tickets/${b.ticketId}/messages`],
  },
  'POST /tickets/:ticketId/messages': {
    permission: 'messages.reply',
    attacks: () => [
      [`/tickets/${a.ticketId}/messages`, { ...SPY_MESSAGE, type: 'public' }],
      [`/tickets/${a.ticketId}/messages`, { ...SPY_MESSAGE, type: 'internal_note' }],
    ],
    // The ID of a message that A already has. Both can use it.
    own: () => [`/tickets/${b.ticketId}/messages`, { ...SPY_MESSAGE, type: 'public' }],
  },
  'POST /tickets/:ticketId/read': {
    permission: 'messages.read',
    attacks: () => [[`/tickets/${a.ticketId}/read`]],
    own: () => [`/tickets/${b.ticketId}/read`],
  },
  // Sending the file needs multipart, so attachments.test.ts does it.
  'POST /attachments': { permission: 'attachments.upload' },
  'GET /attachments/:attachmentId/download': {
    permission: 'attachments.read',
    attacks: () => [
      [`/attachments/${a.attachmentId}/download`],
      [`/attachments/${a.unsentId}/download`],
    ],
    own: () => [`/attachments/${b.attachmentId}/download`],
  },
  'DELETE /attachments/:attachmentId': {
    permission: 'attachments.upload',
    attacks: () => [[`/attachments/${a.attachmentId}`], [`/attachments/${a.unsentId}`]],
  },
  'GET /articles': { permission: 'articles.read', own: () => ['/articles?q=Zebra'] },
  'POST /articles': {
    permission: 'articles.manage',
    attacks: () => [
      ['/articles', { title: 'Spies', body: 'Spy', categoryId: a.articleCategoryId }],
    ],
    // The address of an article is unique inside one organization only.
    own: () => [
      '/articles',
      { title: `${MARK} article`, body: 'Mine', categoryId: b.articleCategoryId },
    ],
  },
  'GET /articles/:articleId/comments': {
    permission: 'articles.manage',
    attacks: () => [[`/articles/${a.articleId}/comments`]],
    own: () => [`/articles/${b.articleId}/comments`],
  },
  'GET /articles/:articleId': {
    permission: 'articles.read',
    attacks: () => [[`/articles/${a.articleId}`]],
    own: () => [`/articles/${b.articleId}`],
  },
  'PATCH /articles/:articleId': {
    permission: 'articles.manage',
    attacks: () => [
      [`/articles/${a.articleId}`, { title: 'Taken over' }],
      [`/articles/${b.articleId}`, { categoryId: a.articleCategoryId }],
    ],
  },
  'POST /articles/:articleId/publish': {
    permission: 'articles.manage',
    attacks: () => [[`/articles/${a.articleId}/publish`]],
  },
  'POST /articles/:articleId/unpublish': {
    permission: 'articles.manage',
    attacks: () => [[`/articles/${a.articleId}/unpublish`]],
  },
  'DELETE /articles/:articleId': {
    permission: 'articles.manage',
    attacks: () => [[`/articles/${a.articleId}`]],
  },
  'GET /article-categories': {
    permission: 'articles.read',
    own: () => ['/article-categories'],
  },
  'POST /article-categories': {
    permission: 'articles.manage',
    own: () => ['/article-categories', { name: `${MARK} Chapter` }],
  },
  'PATCH /article-categories/:categoryId': {
    permission: 'articles.manage',
    attacks: () => [[`/article-categories/${a.articleCategoryId}`, { name: 'Taken over' }]],
  },
  'DELETE /article-categories/:categoryId': {
    permission: 'articles.manage',
    attacks: () => [[`/article-categories/${a.articleCategoryId}`]],
  },
  ...Object.fromEntries(
    (['overview', 'tickets', 'agents', 'teams', 'sla', 'csat', 'me'] as const).map((name) => {
      const path = `/analytics/${name}?${thisWeek()}`;
      const route: TenantRoute = {
        permission: REPORT_PERMISSIONS[name] ?? 'analytics.org',
        attacks: () => [[`${path}&teamId=${a.teamId}`]],
        own: () => [path],
      };
      return [`GET /analytics/${name}`, route];
    }),
  ),
  'GET /audit-logs': { permission: 'audit.read', own: () => ['/audit-logs?limit=100'] },
};

const SPY_TICKET = { subject: 'Portal', description: 'Portal' };

/**
 * For customers, with a body that works. The tests below call each one as a customer of B and
 * as staff.
 */
const PORTAL_ROUTES: Record<string, object | undefined> = {
  'GET /portal/:orgSlug/me': undefined,
  'PATCH /portal/:orgSlug/me': { company: 'Portal' },
  'GET /portal/:orgSlug/categories': undefined,
  'GET /portal/:orgSlug/tickets': undefined,
  'POST /portal/:orgSlug/tickets': SPY_TICKET,
  'GET /portal/:orgSlug/tickets/:ticketId': undefined,
  'GET /portal/:orgSlug/tickets/:ticketId/messages': undefined,
  'POST /portal/:orgSlug/tickets/:ticketId/messages': SPY_MESSAGE,
  'POST /portal/:orgSlug/tickets/:ticketId/read': undefined,
  'GET /portal/:orgSlug/attachments/:attachmentId/download': undefined,
  'GET /portal/:orgSlug/notifications': undefined,
  'GET /portal/:orgSlug/notifications/unread-count': undefined,
  'POST /portal/:orgSlug/notifications/read-all': undefined,
};
/** The same, for those that need more than a body to work. portal.test.ts has the good case. */
const PORTAL_ROUTES_REFUSED_HERE: Record<string, object | undefined> = {
  'POST /portal/:orgSlug/tickets/:ticketId/rating': { score: 1 },
  'POST /portal/:orgSlug/attachments': undefined,
  'DELETE /portal/:orgSlug/attachments/:attachmentId': undefined,
  'PATCH /portal/:orgSlug/notifications/:notificationId/read': undefined,
  'POST /portal/:orgSlug/me/change-password': {
    currentPassword: PASSWORD,
    newPassword: 'another long secret',
  },
};

/** For everybody on the internet. A test below calls them for a portal that is closed. */
const PUBLIC_PORTAL_ROUTES = [
  'GET /portal/:orgSlug',
  'GET /portal/:orgSlug/article-categories',
  'GET /portal/:orgSlug/articles',
  'GET /portal/:orgSlug/articles/:articleSlug',
  'POST /portal/:orgSlug/articles/:articleSlug/feedback',
  'POST /portal/:orgSlug/auth/register',
  'POST /portal/:orgSlug/auth/activate',
  'POST /portal/:orgSlug/auth/login',
  'POST /portal/:orgSlug/auth/refresh',
  'POST /portal/:orgSlug/auth/logout',
  'POST /portal/:orgSlug/auth/forgot-password',
  'POST /portal/:orgSlug/auth/reset-password',
];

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
  // Only without Cloudinary. The signed link is the permission: see attachments.test.ts.
  'GET /files/:token',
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

  const owner = t.as(world.owner);
  const category = await owner
    .post('/categories', { name: `${name} Category`, defaultTeamId: team.id })
    .expect(201);
  const tag = await owner.post('/tags', { name: `${name} Tag`, color: 'blue' }).expect(201);
  const customer = await owner
    .post('/customers', {
      name: `${name} Customer`,
      email: `${name.toLowerCase()}-customer@example.com`,
    })
    .expect(201);
  const policy = await owner
    .post('/sla-policies', { ...SLA_TERMS, name: `${name} Policy` })
    .expect(201);
  const ids = {
    slaPolicyId: dataOf<SlaPolicy>(policy).id,
    categoryId: dataOf<{ id: string }>(category).id,
    tagId: dataOf<Tag>(tag).id,
    customerId: dataOf<Customer>(customer).id,
  };
  const ticket = await owner
    .post('/tickets', {
      subject: `${name} subject`,
      description: `${name} description`,
      customerId: ids.customerId,
      categoryId: ids.categoryId,
      tagIds: [ids.tagId],
      assignedAgentId: agent.id,
    })
    .expect(201);
  const { id: ticketId } = dataOf<TicketDetail>(ticket);
  for (const type of ['public', 'internal_note']) {
    const message = { type, body: `${name} ${type}`, clientMessageId: randomUUID() };
    await owner.post(`/tickets/${ticketId}/messages`, message).expect(201);
  }
  const newFile = async (label: string) => {
    const file = { name: `${name} ${label}.txt`, content: `${name} content` };
    return dataOf<Attachment>(await t.upload(world.owner, file).expect(201)).id;
  };
  const attachmentId = await newFile('sent');
  const withFile = { type: 'public', body: 'File', attachmentIds: [attachmentId] };
  await owner
    .post(`/tickets/${ticketId}/messages`, { ...withFile, clientMessageId: randomUUID() })
    .expect(201);
  const chapter = await owner.post('/article-categories', { name: `${name} Chapter` }).expect(201);
  const articleCategoryId = dataOf<ArticleCategory>(chapter).id;
  const article = await owner
    .post('/articles', {
      title: `${name} article`,
      body: `${name} text`,
      categoryId: articleCategoryId,
    })
    .expect(201);
  const { id: articleId } = dataOf<Article>(article);
  await owner.post(`/articles/${articleId}/publish`).expect(200);

  // For the owner, who assigned the ticket to someone else.
  const breach = { type: 'sla_breached', target: 'resolution', key: 'x' } as const;
  await deliver({ ...breach, organizationId: world.org, ticketId }, () => Promise.resolve());
  const notification = await mongoose.models.Notification!.collection.findOne({
    'recipient.id': new mongoose.Types.ObjectId(world.owner.id),
  });
  return {
    ...world,
    ...ids,
    notificationId: notification!._id.toString(),
    attachmentId,
    unsentId: await newFile('unsent'),
    articleId,
    articleCategoryId,
    agent,
    teamId: team.id,
    invitationId: dataOf<{ id: string }>(invitation).id,
    ticketId,
  };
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
const fill = (route: string, { org, agent, ...ids }: Fixture) =>
  route
    .split(' ')[1]!
    .replace(':workspaceId', org)
    .replace(':membershipId', agent.id)
    .replace(':teamId', ids.teamId)
    .replace(':invitationId', ids.invitationId)
    .replace(':customerId', ids.customerId)
    .replace(':categoryId', route.includes('article') ? ids.articleCategoryId : ids.categoryId)
    .replace(':articleId', ids.articleId)
    .replace(':attachmentId', ids.attachmentId)
    .replace(':tagId', ids.tagId)
    .replace(':ticketId', ids.ticketId)
    .replace(':policyId', ids.slaPolicyId)
    .replace(':notificationId', ids.notificationId);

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
      for (const secret of [
        a.org,
        a.agent.id,
        a.owner.id,
        a.teamId,
        a.invitationId,
        a.categoryId,
        a.tagId,
        a.customerId,
        a.ticketId,
        a.slaPolicyId,
        a.notificationId,
        a.attachmentId,
        a.unsentId,
        a.articleId,
        a.articleCategoryId,
      ]) {
        expect(response.text).not.toContain(secret);
      }
      if (!body) expect(response.text).not.toMatch(new RegExp(MARK, 'i'));
      expect(await snapshotOfA()).toBe(before);
    },
  );
});

describe('one answer for something else than 404 or 422', () => {
  it('is that an assignee of A is refused like an unknown one', async () => {
    const before = await snapshotOfA();
    const owner = t.as(b.owner);
    const answers = [];
    for (const assignedAgentId of [a.agent.id, a.owner.id, NO_ID]) {
      const path = `/tickets/${b.ticketId}/assign`;
      const response = await owner.patch(path, { version: 1, assignedAgentId }).expect(409);
      const { code, message } = errorOf(response);
      answers.push(`${code} ${message}`);
      const ticket = {
        subject: 'Spy',
        description: 'Spy',
        customerId: b.customerId,
        assignedAgentId,
      };
      expect(codeOf(await owner.post('/tickets', ticket).expect(409))).toBe('INVALID_ASSIGNEE');
    }
    expect(new Set(answers).size).toBe(1);
    expect(await snapshotOfA()).toBe(before);
  });

  it('is that a bulk action reports each ticket of A as not found', async () => {
    const before = await snapshotOfA();
    const own = { ticketIds: [b.ticketId] };
    const actions = [
      { type: 'status', status: 'resolved' },
      { type: 'priority', priority: 'urgent' },
      { type: 'add_tags', tagIds: [b.tagId] },
      { type: 'assign', assignedAgentId: b.agent.id },
      { type: 'delete' },
    ];
    for (const action of actions) {
      const body = { ticketIds: [a.ticketId], action };
      const response = await t.as(b.owner).post('/tickets/bulk', body).expect(200);
      expect(dataOf<BulkTicketResult[]>(response)[0]?.error?.code).toBe('NOT_FOUND');
    }
    const spying = [
      { type: 'add_tags', tagIds: [a.tagId] },
      { type: 'assign', assignedTeamId: a.teamId },
      { type: 'assign', assignedAgentId: a.agent.id },
    ];
    for (const action of spying) {
      const response = await t
        .as(b.owner)
        .post('/tickets/bulk', { ...own, action })
        .expect(200);
      expect(dataOf<BulkTicketResult[]>(response)[0]?.ok).toBe(false);
      expect(response.text).not.toMatch(new RegExp(MARK, 'i'));
    }
    expect(await snapshotOfA()).toBe(before);
  });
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

describe('a customer', () => {
  const portalRoutes = Object.entries({ ...PORTAL_ROUTES, ...PORTAL_ROUTES_REFUSED_HERE });
  const at = (route: string, slug: string, from: Fixture) =>
    route
      .split(' ')[1]!
      .replace(':orgSlug', slug)
      .replace(':ticketId', from.ticketId)
      .replace(':attachmentId', from.attachmentId)
      .replace(':notificationId', from.notificationId);

  it.each(portalRoutes)('of B gets nothing of A from %s', async (route, body) => {
    const { accessToken } = await h.signInCustomer(b.org, b.customerId);
    const before = await snapshotOfA();
    const attacks = [
      at(route, 'zebra', a),
      at(route, 'zebra', b),
      at(route, 'nobody', b),
      ...(/:(ticket|attachment|notification)Id/.test(route) ? [at(route, 'beta', a)] : []),
    ];
    for (const path of attacks) {
      const response = await t.raw(methodOf(route), path, accessToken, body);
      expect(`${path} ${response.status}`).toBe(`${path} 404`);
      expect(response.text).not.toMatch(new RegExp(MARK, 'i'));
    }
    const own = await t.raw(methodOf(route), at(route, 'beta', b), accessToken, body);
    expect(own.ok).toBe(route in PORTAL_ROUTES);
    expect(own.text).not.toMatch(new RegExp(MARK, 'i'));
    expect(await snapshotOfA()).toBe(before);
  });

  it('cannot use any staff route, and staff cannot use the portal', async () => {
    const customer = await h.signInCustomer(b.org, b.customerId);
    for (const [route] of routes) {
      const response = await t.raw(methodOf(route), fill(route, b), customer.accessToken);
      expect(`${route} ${response.status}`).toBe(`${route} 401`);
    }
    for (const [route, body] of portalRoutes) {
      for (const token of [b.owner.accessToken, undefined]) {
        const response = await t.raw(methodOf(route), at(route, 'beta', b), token, body);
        expect(`${route} ${response.status}`).toBe(`${route} 401`);
      }
    }
  });
});

describe('a visitor', () => {
  it('finds the articles of one organization only', async () => {
    const paths = [
      '',
      '/article-categories',
      '/articles',
      '/articles?q=zebra',
      '/articles?q=article',
    ];
    for (const path of paths) {
      const response = await t.anonymous('get', `/portal/beta${path}`).expect(200);
      expect(response.text).not.toMatch(new RegExp(MARK, 'i'));
    }
    await t.anonymous('get', '/portal/beta/articles/zebra-article').expect(404);
    await t.anonymous('get', '/portal/zebra/articles/zebra-article').expect(200);
  });

  it('gets 404 everywhere when the portal is closed or does not exist', async () => {
    const settings = { settings: { portalEnabled: false } };
    await t.as(a.owner).patch(`/workspaces/${a.org}`, settings).expect(200);
    for (const slug of ['zebra', 'nobody']) {
      for (const route of PUBLIC_PORTAL_ROUTES) {
        const path = route
          .split(' ')[1]!
          .replace(':orgSlug', slug)
          .replace(':articleSlug', 'zebra-article');
        const response = await request(t.app())
          [methodOf(route)](`${API_PREFIX}${path}`)
          .set('Origin', ORIGIN)
          .set('X-Deskora-Client', 'web')
          .send({});
        expect(`${route} ${response.status}`).toBe(`${route} 404`);
      }
    }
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
  expect(actual.sort()).toEqual(
    [
      ...Object.keys(TENANT_ROUTES),
      ...Object.keys(PORTAL_ROUTES),
      ...Object.keys(PORTAL_ROUTES_REFUSED_HERE),
      ...PUBLIC_PORTAL_ROUTES,
      ...OTHER_ROUTES,
    ].sort(),
  );
});
