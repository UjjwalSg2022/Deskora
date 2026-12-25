import {
  CLIENT_HEADER,
  type ApiErrorBody,
  type CurrentUser,
  type RefreshResult,
  type SessionSummary,
  type SignInResult,
} from '@deskora/shared';
import { parseSetCookie } from 'cookie';
import type { Express } from 'express';
import type { Redis } from 'ioredis';
import { SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { parseEnv, type Env } from '../src/config/env';
import { createLogger } from '../src/config/logger';
import type { EmailMessage, Mailer } from '../src/config/mailer';
import { connectRedis } from '../src/config/redis';
import { AuthTokenModel } from '../src/modules/auth/auth-token.model';
import { SessionModel } from '../src/modules/auth/session.model';
import { UserModel } from '../src/modules/users/user.model';
import { createFileStorage } from '../src/storage/file-storage';
import { createBackground } from '../src/utils/background';

// These tests use the real MongoDB and Redis from docker-compose.yml. Only email is faked.
const env = parseEnv(process.env);
const logLines: string[] = [];
const logger = createLogger(
  { NODE_ENV: 'test', LOG_LEVEL: 'debug' },
  { write: (line: string) => void logLines.push(line) },
);

const AUTH = '/api/v1/auth';
const ORIGIN = 'http://localhost:5173';
const EMAIL = 'asha@example.com';
const PASSWORD = 'correct horse battery';
const NEW_PASSWORD = 'another long secret';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

let redis: Redis;
let app: Express;
let inbox: EmailMessage[];
let mailer: Mailer;
const background = createBackground(logger);

function buildApp(overrides: Partial<Env> = {}) {
  return createApp({
    env: { ...env, ...overrides },
    logger,
    redis,
    background,
    storage: createFileStorage(env),
    mailer: { send: (message) => mailer.send(message) },
    readinessChecks: {},
  });
}

beforeAll(async () => {
  [redis] = await Promise.all([
    connectRedis(env.REDIS_URL, logger),
    connectDatabase(env.MONGODB_URI, logger),
  ]);
});

beforeEach(async () => {
  await Promise.all([
    redis.flushdb(),
    UserModel.deleteMany({}),
    SessionModel.deleteMany({}),
    AuthTokenModel.deleteMany({}),
  ]);
  logLines.length = 0;
  inbox = [];
  mailer = {
    send: (message) => {
      inbox.push(message);
      return Promise.resolve();
    },
  };
  app = buildApp();
});

afterEach(async () => {
  vi.useRealTimers();
  await background.idle();
});

afterAll(async () => {
  redis.disconnect();
  await disconnectDatabase();
});

/** Moves the clock that Deskora sees. MongoDB and Redis keep the real time. */
function travel(ms: number) {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + ms });
}

const post = (path: string, body?: object) => request(app).post(`${AUTH}${path}`).send(body);
const codeOf = (response: request.Response) => (response.body as ApiErrorBody).error.code;
const dataOf = <T>(response: request.Response) => (response.body as { data: T }).data;

function cookieOf(response: request.Response) {
  const header = (response.headers['set-cookie'] as unknown as string[] | undefined)?.[0];
  return header ? parseSetCookie(header) : undefined;
}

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

const register = (overrides: object = {}) =>
  post('/register', { name: 'Asha Rao', email: EMAIL, password: PASSWORD, ...overrides });

interface Client {
  accessToken: string;
  refreshToken: string;
}

function clientFrom(response: request.Response): Client {
  return {
    accessToken: dataOf<SignInResult>(response).accessToken,
    refreshToken: cookieOf(response)?.value ?? '',
  };
}

async function createVerifiedUser(email = EMAIL): Promise<Client> {
  await register({ email }).expect(202);
  const token = await lastToken();
  return clientFrom(await post('/verify-email', { token, password: PASSWORD }).expect(200));
}

const login = (password = PASSWORD, email = EMAIL) => post('/login', { email, password });

const withCookie = (path: string, refreshToken: string) =>
  request(app)
    .post(`${AUTH}${path}`)
    .set('Origin', ORIGIN)
    .set(CLIENT_HEADER, 'web')
    .set('Cookie', `deskora_refresh=${refreshToken}`);
const refresh = (refreshToken: string) => withCookie('/refresh', refreshToken);

const as = (client: Client) => {
  const send = (method: 'get' | 'post' | 'patch' | 'delete', path: string) =>
    request(app)[method](`${AUTH}${path}`).set('Authorization', `Bearer ${client.accessToken}`);
  return {
    get: (path: string) => send('get', path),
    post: (path: string, body: object) => send('post', path).send(body),
    patch: (path: string, body: object) => send('patch', path).send(body),
    delete: (path: string) => send('delete', path),
  };
};

describe('registration', () => {
  it('creates an unverified account with an Argon2id hash and emails a link', async () => {
    await register({ email: '  Asha@Example.COM ' }).expect(202, { data: null });

    const user = await UserModel.findOne({ email: EMAIL }).select('+passwordHash').orFail();
    expect(user.emailVerifiedAt).toBeNull();
    expect(user.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(user.purgeAt!.getTime() - Date.now()).toBeGreaterThan(29 * DAY);

    const email = await lastEmail();
    expect(email.to).toBe(EMAIL);
    expect(email.text).toContain('http://localhost:5173/verify-email#token=');
    // Only a hash of the link token is stored.
    const stored = await AuthTokenModel.findOne().orFail();
    expect(JSON.stringify(stored)).not.toContain(await lastToken());
  });

  it('answers the same for an existing account, changes nothing and tells the owner', async () => {
    await createVerifiedUser();
    const response = await register({ name: 'Intruder', password: NEW_PASSWORD }).expect(202);
    expect(response.body).toEqual({ data: null });

    expect((await lastEmail()).subject).toBe('You already have a Deskora account');
    expect((await UserModel.findOne({ email: EMAIL }).orFail()).name).toBe('Asha Rao');
    await login().expect(200);
    await login(NEW_PASSWORD).expect(401);
  });

  it('lets the latest sign-up replace one that was never verified', async () => {
    await register().expect(202);
    const oldToken = await lastToken();
    await register({ password: NEW_PASSWORD }).expect(202);
    const newToken = await lastToken();

    const old = await post('/verify-email', { token: oldToken, password: PASSWORD }).expect(400);
    expect(codeOf(old)).toBe('TOKEN_INVALID');
    await post('/verify-email', { token: newToken, password: NEW_PASSWORD }).expect(200);
    expect(await UserModel.countDocuments()).toBe(1);
  });

  it('keeps one account when the same email signs up twice at once', async () => {
    const responses = await Promise.all([register(), register()]);
    expect(responses.map((response) => response.status)).toEqual([202, 202]);
    expect(await UserModel.countDocuments()).toBe(1);
  });

  it.each([
    ['name', { name: ' A ' }],
    ['email', { email: 'not-an-email' }],
    ['email', { email: { $ne: null } }],
    ['password', { password: 'too short' }],
    ['password', { password: 'x'.repeat(129) }],
    ['password', { password: 'Password123' }],
    ['', { role: 'owner' }],
  ])('refuses a bad %s: %j', async (path, overrides) => {
    const response = await register(overrides).expect(422);
    expect(codeOf(response)).toBe('VALIDATION_ERROR');
    expect((response.body as ApiErrorBody).error.details?.[0]?.path).toBe(path);
    expect(await UserModel.countDocuments()).toBe(0);
  });

  it('never puts text from the sign-up form into the email', async () => {
    await register({ name: 'Win money at evil.example' }).expect(202);
    const email = await lastEmail();
    expect(email.text + email.html).not.toContain('evil.example');
  });

  it('still answers 202 when the mail server is down, and logs no personal data', async () => {
    mailer = { send: () => Promise.reject(new Error('mail server down')) };
    await register().expect(202);
    await background.idle();
    expect(logLines.join('')).toContain('Background task failed');
    expect(logLines.join('')).not.toContain(EMAIL);

    mailer = { send: (message) => Promise.resolve(void inbox.push(message)) };
    await post('/resend-verification', { email: EMAIL }).expect(202);
    await post('/verify-email', { token: await lastToken(), password: PASSWORD }).expect(200);
  });
});

describe('email verification', () => {
  it('signs the person in and keeps the account', async () => {
    await register();
    const token = await lastToken();
    const response = await post('/verify-email', { token, password: PASSWORD }).expect(200);
    expect(dataOf<SignInResult>(response).user).toMatchObject({ name: 'Asha Rao', email: EMAIL });
    await as(clientFrom(response)).get('/me').expect(200);

    const user = await UserModel.findOne({ email: EMAIL }).orFail();
    expect(user.emailVerifiedAt).toBeInstanceOf(Date);
    expect(user.purgeAt).toBeUndefined();
  });

  it('needs the right password, and a wrong one does not use up the link', async () => {
    await register();
    const token = await lastToken();
    const wrong = await post('/verify-email', { token, password: NEW_PASSWORD }).expect(401);
    expect(codeOf(wrong)).toBe('INVALID_CREDENTIALS');
    await post('/verify-email', { token, password: PASSWORD }).expect(200);
  });

  it('works once, even for two requests at the same moment', async () => {
    await register();
    const body = { token: await lastToken(), password: PASSWORD };
    const responses = await Promise.all([post('/verify-email', body), post('/verify-email', body)]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 400]);
    await post('/verify-email', body).expect(400);
  });

  it('expires after 24 hours, and a new link replaces the old one', async () => {
    await register();
    const first = await lastToken();
    await post('/resend-verification', { email: EMAIL }).expect(202);
    const second = await lastToken();
    expect(second).not.toBe(first);
    await post('/verify-email', { token: first, password: PASSWORD }).expect(400);

    travel(DAY + MINUTE);
    await post('/verify-email', { token: second, password: PASSWORD }).expect(400);
  });

  it('sends nothing for an unknown or already verified email', async () => {
    await createVerifiedUser();
    inbox.length = 0;
    await post('/resend-verification', { email: EMAIL }).expect(202, { data: null });
    await post('/resend-verification', { email: 'nobody@example.com' }).expect(202, { data: null });
    await background.idle();
    expect(inbox).toHaveLength(0);
  });
});

describe('login', () => {
  it('returns an access token and a protected refresh cookie', async () => {
    await createVerifiedUser();
    const response = await login(PASSWORD, 'ASHA@example.com').expect(200);

    expect(response.text).not.toMatch(/argon2|passwordHash/);
    expect(cookieOf(response)).toMatchObject({
      name: 'deskora_refresh',
      httpOnly: true,
      sameSite: 'lax',
      path: AUTH,
    });
    const { refreshToken } = clientFrom(response);
    expect(response.text).not.toContain(refreshToken);
    // Neither does the database hold it in readable form.
    expect(JSON.stringify(await SessionModel.find())).not.toContain(refreshToken);
  });

  it('marks the cookie Secure in production', async () => {
    await createVerifiedUser();
    app = buildApp({ NODE_ENV: 'production' });
    expect(cookieOf(await login())?.secure).toBe(true);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    await createVerifiedUser();
    const wrong = await login(NEW_PASSWORD).expect(401);
    const unknown = await login(PASSWORD, 'nobody@example.com').expect(401);
    const visible = (response: request.Response) => {
      const { code, message, details } = (response.body as ApiErrorBody).error;
      return { code, message, details };
    };
    expect(visible(wrong)).toEqual(visible(unknown));
  });

  it('reveals that an email is unverified only after the correct password', async () => {
    await register();
    expect(codeOf(await login().expect(403))).toBe('EMAIL_NOT_VERIFIED');
    expect(codeOf(await login(NEW_PASSWORD).expect(401))).toBe('INVALID_CREDENTIALS');
  });

  it('refuses a disabled account', async () => {
    await createVerifiedUser();
    await UserModel.updateOne({ email: EMAIL }, { status: 'disabled' });
    await login().expect(401);
  });

  it('refuses query operators instead of a password', async () => {
    await createVerifiedUser();
    await post('/login', { email: EMAIL, password: { $ne: '' } }).expect(422);
    await post('/login', { email: { $gt: '' }, password: PASSWORD }).expect(422);
  });

  it('treats the same letters as one password however they were typed', async () => {
    await register({ password: 'cafe\u0301 au lait' });
    const token = await lastToken();
    await post('/verify-email', { token, password: 'caf\u00e9 au lait' }).expect(200);
  });
});

describe('access token', () => {
  const me = (token: string) => as({ accessToken: token, refreshToken: '' }).get('/me');

  it('is required, and expires after 15 minutes', async () => {
    const client = await createVerifiedUser();
    expect(codeOf(await request(app).get(`${AUTH}/me`).expect(401))).toBe('UNAUTHENTICATED');
    travel(14 * MINUTE);
    await me(client.accessToken).expect(200);
    vi.useRealTimers();
    travel(16 * MINUTE);
    await me(client.accessToken).expect(401);
  });

  it('is refused when forged, unsigned, or made for customers', async () => {
    const client = await createVerifiedUser();
    const session = await SessionModel.findOne().orFail();
    const make = (secret: string, audience: string) =>
      new SignJWT({ sid: session.id })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(session.principalId.toString())
        .setIssuer('deskora')
        .setAudience(audience)
        .setExpirationTime('15m')
        .sign(new TextEncoder().encode(secret));

    await me(await make(env.JWT_STAFF_SECRET, 'staff')).expect(200);
    await me(await make('x'.repeat(40), 'staff')).expect(401);
    await me(await make(env.JWT_STAFF_SECRET, 'portal')).expect(401);

    const payload = client.accessToken.split('.')[1];
    const noneHeader = Buffer.from('{"alg":"none"}').toString('base64url');
    await me(`${noneHeader}.${payload}.`).expect(401);
    await me('garbage').expect(401);
  });
});

describe('refresh', () => {
  it('replaces the refresh token and returns a working access token', async () => {
    const client = await createVerifiedUser();
    const response = await refresh(client.refreshToken).expect(200);
    const next = cookieOf(response)?.value ?? '';
    expect(next).not.toBe(client.refreshToken);
    const { accessToken } = dataOf<RefreshResult>(response);
    await as({ accessToken, refreshToken: next }).get('/me').expect(200);
    await refresh(next).expect(200);
  });

  it('lets two tabs refresh at once, and only one gets a new cookie', async () => {
    const client = await createVerifiedUser();
    const responses = await Promise.all([
      refresh(client.refreshToken),
      refresh(client.refreshToken),
      refresh(client.refreshToken),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200]);
    expect(responses.filter(cookieOf)).toHaveLength(1);
  });

  it('accepts the previous token for 10 seconds, then treats it as stolen', async () => {
    const client = await createVerifiedUser();
    const next = cookieOf(await refresh(client.refreshToken).expect(200))?.value ?? '';
    travel(9_000);
    await refresh(client.refreshToken).expect(200);

    vi.useRealTimers();
    travel(12_000);
    const reused = await refresh(client.refreshToken).expect(401);
    expect(codeOf(reused)).toBe('REFRESH_REUSED');
    expect(cookieOf(reused)?.value).toBe('');

    // The whole session has ended, for the thief and for the owner.
    expect(codeOf(await refresh(next).expect(401))).toBe('REFRESH_INVALID');
    await as(client).get('/me').expect(401);
    expect((await SessionModel.findOne().orFail()).revokedReason).toBe('token_reused');
  });

  it('notices a token that is several rotations old', async () => {
    const client = await createVerifiedUser();
    let current = client.refreshToken;
    for (let i = 0; i < 3; i += 1) {
      current = cookieOf(await refresh(current).expect(200))?.value ?? '';
    }
    expect(codeOf(await refresh(client.refreshToken).expect(401))).toBe('REFRESH_REUSED');
  });

  it('ends after 7 idle days, and after 30 days even when used daily', async () => {
    const idle = await createVerifiedUser();
    const daily = clientFrom(await login().expect(200));
    travel(7 * DAY + MINUTE);
    await refresh(idle.refreshToken).expect(401);

    let token = daily.refreshToken;
    for (let day = 6; day <= 30; day += 6) {
      vi.useRealTimers();
      travel(day * DAY - MINUTE);
      token = cookieOf(await refresh(token).expect(200))?.value ?? '';
    }
    vi.useRealTimers();
    travel(30 * DAY + MINUTE);
    await refresh(token).expect(401);
  });

  it.each(['', 'garbage', `${'a'.repeat(24)}.secret`])('refuses the cookie %j', async (value) => {
    expect(codeOf(await refresh(value).expect(401))).toBe('REFRESH_INVALID');
  });

  it.each(['/refresh', '/logout'])('refuses a forged request to %s', async (path) => {
    const { refreshToken } = await createVerifiedUser();
    const send = () =>
      request(app).post(`${AUTH}${path}`).set('Cookie', `deskora_refresh=${refreshToken}`);
    await send().expect(403);
    await send().set(CLIENT_HEADER, 'web').expect(403);
    await send().set('Origin', ORIGIN).expect(403);
    await send().set(CLIENT_HEADER, 'web').set('Origin', 'https://evil.example').expect(403);
    await refresh(refreshToken).expect(200);
  });
});

describe('logout and sessions', () => {
  it('ends the session at once and clears the cookie', async () => {
    const client = await createVerifiedUser();
    const response = await withCookie('/logout', client.refreshToken).expect(204);
    expect(cookieOf(response)?.value).toBe('');
    await as(client).get('/me').expect(401);
    await refresh(client.refreshToken).expect(401);
  });

  it('answers 204 without a valid session, and a wrong secret ends nothing', async () => {
    const client = await createVerifiedUser();
    await withCookie('/logout', '').expect(204);
    const sessionId = client.refreshToken.split('.')[0];
    await withCookie('/logout', `${sessionId}.wrong`).expect(204);
    await as(client).get('/me').expect(200);
  });

  it('lists active sessions, marks the current one and ends another', async () => {
    const laptop = await createVerifiedUser();
    const phone = clientFrom(
      await login()
        .set('User-Agent', 'Phone ' + 'x'.repeat(500))
        .expect(200),
    );
    const response = await as(laptop).get('/sessions').expect(200);
    const list = dataOf<SessionSummary[]>(response);
    expect(list).toHaveLength(2);
    expect(list.filter((session) => session.current)).toHaveLength(1);
    expect(response.text).not.toMatch(/hash/i);

    const other = list.find((session) => !session.current)!;
    expect(other.userAgent).toHaveLength(300);
    await as(laptop).delete(`/sessions/${other.id}`).expect(204);
    await as(phone).get('/me').expect(401);
    await as(laptop).get('/me').expect(200);
    await as(laptop).delete(`/sessions/${other.id}`).expect(404);
  });

  it("answers 404 for another person's session and leaves it running", async () => {
    const asha = await createVerifiedUser();
    const ravi = await createVerifiedUser('ravi@example.com');
    const raviSession = dataOf<SessionSummary[]>(await as(ravi).get('/sessions'))[0]!;
    await as(asha).delete(`/sessions/${raviSession.id}`).expect(404);
    await as(asha).delete('/sessions/not-an-id').expect(404);
    await as(asha).delete('/sessions').expect(204);
    await as(ravi).get('/me').expect(200);
  });

  it('ends every session except the current one', async () => {
    const current = await createVerifiedUser();
    const other = clientFrom(await login().expect(200));
    await as(current).delete('/sessions').expect(204);
    await as(current).get('/me').expect(200);
    await as(other).get('/me').expect(401);
  });
});

describe('password reset', () => {
  async function requestReset() {
    await post('/forgot-password', { email: EMAIL }).expect(202, { data: null });
    return lastToken();
  }

  it('sets the new password, ends every session and tells the owner', async () => {
    const client = await createVerifiedUser();
    const token = await requestReset();
    await post('/reset-password', { token, password: NEW_PASSWORD }).expect(204);

    await as(client).get('/me').expect(401);
    await refresh(client.refreshToken).expect(401);
    await login().expect(401);
    await login(NEW_PASSWORD).expect(200);
    expect((await lastEmail()).subject).toBe('Your Deskora password was changed');
  });

  it('answers the same for an unknown email and sends nothing', async () => {
    await post('/forgot-password', { email: 'nobody@example.com' }).expect(202, { data: null });
    await background.idle();
    expect(inbox).toHaveLength(0);
  });

  it('works once, expires after an hour, and refuses a verification link', async () => {
    await register();
    const verifyToken = await lastToken();
    await post('/reset-password', { token: verifyToken, password: NEW_PASSWORD }).expect(400);

    const token = await requestReset();
    travel(61 * MINUTE);
    await post('/reset-password', { token, password: NEW_PASSWORD }).expect(400);
    vi.useRealTimers();
    await post('/reset-password', { token, password: NEW_PASSWORD }).expect(204);
    await post('/reset-password', { token, password: PASSWORD }).expect(400);
    await login(NEW_PASSWORD).expect(200);
  });

  it('keeps the link and the old password when the new password is refused', async () => {
    await createVerifiedUser();
    const token = await requestReset();
    await post('/reset-password', { token, password: 'password123' }).expect(422);
    await login().expect(200);
    await post('/reset-password', { token, password: NEW_PASSWORD }).expect(204);
  });

  it('also verifies the email, so an account taken by a stranger can be recovered', async () => {
    await register({ password: 'chosen by a stranger' });
    const token = await requestReset();
    await post('/reset-password', { token, password: NEW_PASSWORD }).expect(204);
    await login(NEW_PASSWORD).expect(200);
    await login('chosen by a stranger').expect(401);
  });
});

describe('profile and password change', () => {
  it('shows and updates only the allowed fields', async () => {
    const client = await createVerifiedUser();
    const current = dataOf<CurrentUser>(await as(client).get('/me').expect(200));
    const profile = current.user;
    expect(current).toEqual({
      user: { id: expect.any(String) as string, name: 'Asha Rao', email: EMAIL, timezone: null },
      workspaces: [],
      activeWorkspaceId: null,
      permissions: [],
    });

    const changes = { name: 'Asha R', timezone: 'Asia/Kolkata' };
    const updated = await as(client).patch('/me', changes).expect(200);
    expect(updated.body).toEqual({ data: { ...profile, ...changes } });

    for (const bad of [
      {},
      { timezone: 'Mars/Base' },
      { timezone: '+05:30' },
      { email: 'x@y.in' },
    ]) {
      await as(client).patch('/me', bad).expect(422);
    }
  });

  it('changes the password, keeps this session and ends the others', async () => {
    const current = await createVerifiedUser();
    const other = clientFrom(await login().expect(200));
    await post('/forgot-password', { email: EMAIL }).expect(202);
    const resetToken = await lastToken();

    await as(current)
      .post('/change-password', { currentPassword: PASSWORD, newPassword: NEW_PASSWORD })
      .expect(204);
    await as(current).get('/me').expect(200);
    await as(other).get('/me').expect(401);
    await login(NEW_PASSWORD).expect(200);
    // A reset link requested earlier must not undo the change.
    await post('/reset-password', { token: resetToken, password: PASSWORD }).expect(400);
  });

  it('refuses a wrong current password, and limits the guesses', async () => {
    const client = await createVerifiedUser();
    const guess = () =>
      as(client).post('/change-password', {
        currentPassword: 'a wrong password',
        newPassword: NEW_PASSWORD,
      });
    for (let i = 0; i < 5; i += 1) {
      expect(codeOf(await guess().expect(401))).toBe('INVALID_CREDENTIALS');
    }
    await guess().expect(429);
    await login().expect(200);
  });
});

describe('rate limits', () => {
  it('blocks an account after 5 failed logins, until the password is reset', async () => {
    await createVerifiedUser();
    await createVerifiedUser('ravi@example.com');
    for (let i = 0; i < 6; i += 1) await login().expect(200);
    for (let i = 0; i < 5; i += 1) await login(NEW_PASSWORD).expect(401);
    const blocked = await login().expect(429);
    expect(codeOf(blocked)).toBe('RATE_LIMITED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    await login(PASSWORD, 'ravi@example.com').expect(200);

    await post('/forgot-password', { email: EMAIL }).expect(202);
    const token = await lastToken();
    await post('/reset-password', { token, password: NEW_PASSWORD }).expect(204);
    await login(NEW_PASSWORD).expect(200);
  });

  it('blocks an address after 20 failed logins across accounts', async () => {
    for (let i = 0; i < 20; i += 1) await login(PASSWORD, `user${i}@example.com`).expect(401);
    await login(PASSWORD, 'user20@example.com').expect(429);
  });

  it('sends at most 3 emails an hour to one inbox, over all routes', async () => {
    await register().expect(202);
    await post('/resend-verification', { email: EMAIL }).expect(202);
    await post('/forgot-password', { email: EMAIL }).expect(202);
    await post('/forgot-password', { email: EMAIL }).expect(429);
    await background.idle();
    expect(inbox).toHaveLength(3);
  });

  it('allows 5 sign-ups an hour from one address', async () => {
    for (let i = 0; i < 5; i += 1) await register({ email: `new${i}@example.com` }).expect(202);
    await register({ email: 'new5@example.com' }).expect(429);
  });

  it('allows 30 refreshes per session in 15 minutes', async () => {
    let { refreshToken } = await createVerifiedUser();
    for (let i = 0; i < 30; i += 1) {
      refreshToken = cookieOf(await refresh(refreshToken).expect(200))?.value ?? '';
    }
    await refresh(refreshToken).expect(429);
  });

  it('keeps emails out of Redis', async () => {
    await createVerifiedUser();
    await login(NEW_PASSWORD).expect(401);
    const keys = await redis.keys('*');
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.join()).not.toContain('@');
  });
});

it('writes no password, token or email address to the log', async () => {
  const client = await createVerifiedUser();
  await login(NEW_PASSWORD).expect(401);
  await refresh(client.refreshToken).expect(200);
  await post('/forgot-password', { email: EMAIL }).expect(202);
  const resetToken = await lastToken();

  const logs = logLines.join('');
  expect(logs).toContain('/api/v1/auth/login');
  for (const secret of [PASSWORD, NEW_PASSWORD, EMAIL, resetToken]) {
    expect(logs).not.toContain(secret);
  }
  expect(logs).not.toContain(client.accessToken);
  expect(logs).not.toContain(client.refreshToken);
});
