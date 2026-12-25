import {
  API_PREFIX,
  type ApiErrorBody,
  type SignInResult,
  type TeamDetail,
  type Workspace,
} from '@deskora/shared';
import { parseSetCookie } from 'cookie';
import type { Express } from 'express';
import type { Redis } from 'ioredis';
import mongoose from 'mongoose';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { createApp, type AppDependencies } from '../../src/app';
import { connectDatabase, disconnectDatabase } from '../../src/config/database';
import { parseEnv } from '../../src/config/env';
import { createLogger } from '../../src/config/logger';
import type { EmailMessage } from '../../src/config/mailer';
import { connectRedis } from '../../src/config/redis';
import { UserModel } from '../../src/modules/users/user.model';
import { createFileStorage } from '../../src/storage/file-storage';
import { createBackground } from '../../src/utils/background';
import { hashPassword } from '../../src/utils/password';

export const PASSWORD = 'correct horse battery';
export const ORIGIN = 'http://localhost:5173';
export const env = parseEnv(process.env);

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

/** A signed-in person. `org` and `id` are their workspace and their membership in it. */
export interface Person {
  email: string;
  userId: string;
  accessToken: string;
  refreshToken: string;
  org: string;
  id: string;
}

export interface World {
  org: string;
  workspace: Workspace;
  owner: Person;
}

/**
 * Real MongoDB and Redis, a fake inbox, and shortcuts to set up workspaces through the API.
 * Call it once at the top of a test file.
 */
export function useHarness() {
  const logger = createLogger({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
  const background = createBackground(logger);
  const inbox: EmailMessage[] = [];
  let redis: Redis;
  let app: Express;
  let dependencies: AppDependencies;
  let directory: string;
  let counter = 0;

  beforeAll(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'deskora-files-'));
    [redis] = await Promise.all([
      connectRedis(env.REDIS_URL, logger),
      connectDatabase(env.MONGODB_URI, logger),
    ]);
  });

  beforeEach(async () => {
    const collections = Object.values(mongoose.models).map((model) => model.collection);
    // The raw driver, because the tenant guard refuses to delete across organizations.
    await Promise.all([redis.flushdb(), ...collections.map((item) => item.deleteMany({}))]);
    inbox.length = 0;
    dependencies = {
      env,
      logger,
      redis,
      background,
      storage: createFileStorage({ ...env, FILES_DIR: directory }),
      mailer: { send: (message) => Promise.resolve(void inbox.push(message)) },
      readinessChecks: {},
    };
    app = createApp(dependencies);
  });

  afterEach(async () => {
    vi.useRealTimers();
    await background.idle();
  });

  afterAll(async () => {
    redis.disconnect();
    await disconnectDatabase();
    await rm(directory, { recursive: true });
  });

  const call = (method: Method, path: string, token?: string, body?: object) => {
    const pending = request(app)[method](`${API_PREFIX}${path}`);
    if (token) void pending.set('Authorization', `Bearer ${token}`);
    return pending.send(body);
  };

  /** Sends a file as a browser does. Without a slug as staff, and with one as a customer. */
  const upload = (
    { accessToken }: Pick<Person, 'accessToken'>,
    { name, content }: { name: string; content: Buffer | string },
    portalSlug?: string,
  ) =>
    request(app)
      .post(`${API_PREFIX}${portalSlug ? `/portal/${portalSlug}` : ''}/attachments`)
      .set('Authorization', `Bearer ${accessToken}`)
      .attach('file', Buffer.from(content), name);

  const as = ({ accessToken }: Pick<Person, 'accessToken'>) => ({
    get: (path: string) => call('get', path, accessToken),
    post: (path: string, body?: object) => call('post', path, accessToken, body),
    patch: (path: string, body?: object) => call('patch', path, accessToken, body),
    put: (path: string, body?: object) => call('put', path, accessToken, body),
    delete: (path: string, body?: object) => call('delete', path, accessToken, body),
  });

  async function login(email: string): Promise<Person> {
    const response = await call('post', '/auth/login', undefined, { email, password: PASSWORD });
    if (response.status !== 200) throw new Error(`Login failed: ${response.text}`);
    return personFrom(response);
  }

  async function personFrom(response: request.Response): Promise<Person> {
    const { accessToken, user, activeWorkspaceId } = dataOf<SignInResult>(response);
    const membership =
      activeWorkspaceId &&
      (await mongoose.models.Membership!.collection.findOne({
        organizationId: new mongoose.Types.ObjectId(activeWorkspaceId),
        userId: new mongoose.Types.ObjectId(user.id),
      }));
    return {
      email: user.email,
      userId: user.id,
      accessToken,
      refreshToken: cookieOf(response)?.value ?? '',
      org: activeWorkspaceId ?? '',
      id: membership ? membership._id.toString() : '',
    };
  }

  /** Registration itself is covered by auth.test.ts, so this writes the account directly. */
  async function createPerson(name: string, email = `person${(counter += 1)}@example.com`) {
    await UserModel.create({
      name,
      email,
      passwordHash: await hashPassword(PASSWORD),
      passwordChangedAt: new Date(),
      emailVerifiedAt: new Date(),
    });
    return login(email);
  }

  async function switchTo(person: Person, org: string): Promise<Person> {
    const response = await as(person)
      .post('/auth/switch-workspace', { organizationId: org })
      .expect(200);
    const { accessToken } = dataOf<{ accessToken: string }>(response);
    return { ...person, accessToken, org };
  }

  async function createWorldFor(person: Person, name: string, slug: string): Promise<World> {
    const body = { name, slug, timezone: 'Asia/Kolkata' };
    const workspace = dataOf<Workspace>(await as(person).post('/workspaces', body).expect(201));
    // Logging in again starts in the only workspace, and fills in the membership ID.
    const owner = await login(person.email);
    return {
      org: workspace.id,
      workspace,
      owner: owner.org === workspace.id ? owner : await switchTo(owner, workspace.id),
    };
  }

  const createWorld = async (name = 'Acme', slug = 'acme') =>
    createWorldFor(await createPerson(`${name} Owner`), name, slug);

  async function lastEmail(): Promise<EmailMessage> {
    await background.idle();
    const message = inbox.at(-1);
    if (!message) throw new Error('No email was sent');
    return message;
  }

  async function lastToken(): Promise<string> {
    const token = /#token=([\w-]+)/.exec((await lastEmail()).text)?.[1];
    if (!token) throw new Error('The email has no token link');
    return token;
  }

  /** Invites a new person through the API and accepts the invitation. */
  async function join(
    { org, owner }: World,
    role: 'admin' | 'agent',
    options: { name?: string; teamIds?: string[] } = {},
  ): Promise<Person> {
    const email = `person${(counter += 1)}@example.com`;
    const { name = `${role} ${counter}`, teamIds } = options;
    await as(owner).post(`/workspaces/${org}/invitations`, { email, role, teamIds }).expect(201);
    const body = { token: await lastToken(), name, password: PASSWORD };
    return personFrom(await call('post', '/invitations/accept', undefined, body).expect(200));
  }

  const createTeam = async ({ owner }: World, name: string, membershipIds: string[] = []) =>
    dataOf<TeamDetail>(await as(owner).post('/teams', { name, membershipIds }).expect(201));

  return {
    inbox,
    background,
    dependencies: () => dependencies,
    anonymous: (method: Method, path: string, body?: object) => call(method, path, undefined, body),
    raw: call,
    upload,
    filesDirectory: () => directory,
    app: () => app,
    as,
    login,
    personFrom,
    createPerson,
    switchTo,
    createWorld,
    createWorldFor,
    lastEmail,
    lastToken,
    join,
    createTeam,
  };
}

export const dataOf = <T>(response: request.Response) => (response.body as { data: T }).data;
export const errorOf = (response: request.Response) => (response.body as ApiErrorBody).error;
export const codeOf = (response: request.Response) => errorOf(response).code;

export function cookieOf(response: request.Response) {
  const header = (response.headers['set-cookie'] as unknown as string[] | undefined)?.[0];
  return header ? parseSetCookie(header) : undefined;
}

/** Moves the clock that Deskora sees. MongoDB and Redis keep the real time. */
export function travel(ms: number) {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + ms });
}

/** Stops the clock at exactly this moment. */
export function travelTo(moment: Date) {
  vi.useFakeTimers({ toFake: ['Date'], now: moment });
}

export const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;
/** A valid ID that belongs to nothing. */
export const NO_ID = 'f'.repeat(24);
