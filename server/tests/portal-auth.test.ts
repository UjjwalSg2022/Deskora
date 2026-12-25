import type { Customer, PortalProfile, PortalSignInResult } from '@deskora/shared';
import mongoose from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  codeOf,
  cookieOf,
  dataOf,
  DAY,
  errorOf,
  MINUTE,
  ORIGIN,
  PASSWORD,
  travel,
  useHarness,
  type World,
} from './support/harness';
import { ticketHelpers } from './support/tickets';

const t = useHarness();
const h = ticketHelpers(t);

const EMAIL = 'ravi@example.com';
const NEW_PASSWORD = 'another long secret';

let world: World;
beforeEach(async () => {
  world = await t.createWorld();
});

const portal = (path: string, body?: object, slug = 'acme') =>
  t.anonymous('post', `/portal/${slug}/auth${path}`, body);
const login = (password = PASSWORD, email = EMAIL, slug = 'acme') =>
  portal('/login', { email, password }, slug);
const register = (name = 'Ravi Kumar', email = EMAIL, slug = 'acme') =>
  portal('/register', { name, email }, slug).expect(202);

async function signUp(slug = 'acme') {
  await register(undefined, undefined, slug);
  const body = { token: await t.lastToken(), password: PASSWORD };
  const response = await portal('/activate', body, slug).expect(200);
  return { ...dataOf<PortalSignInResult>(response), cookie: cookieOf(response)! };
}
const withCookie = (action: 'refresh' | 'logout', token: string, slug = 'acme', origin = ORIGIN) =>
  request(t.app())
    .post(`/api/v1/portal/${slug}/auth/${action}`)
    .set('Origin', origin)
    .set('X-Deskora-Client', 'web')
    .set('Cookie', `deskora_refresh=${token}`);
const customers = async () =>
  dataOf<Customer[]>(await t.as(world.owner).get('/customers').expect(200));

describe('signing up', () => {
  it('works through the link in the email, and signs in', async () => {
    await register();
    const email = await t.lastEmail();
    expect(email.to).toBe(EMAIL);
    expect(email.text).toContain('http://localhost:5173/portal/acme/activate#token=');
    // Someone could sign up others with an insult as the name.
    expect(email.text).not.toContain('Ravi');
    expect((await login()).status).toBe(401);

    const token = await t.lastToken();
    const response = await portal('/activate', { token, password: PASSWORD }).expect(200);
    const { accessToken, customer } = dataOf<PortalSignInResult>(response);
    expect(customer).toMatchObject({ name: 'Ravi Kumar', email: EMAIL, emailNotifications: true });
    expect(cookieOf(response)).toMatchObject({
      name: 'deskora_refresh',
      httpOnly: true,
      sameSite: 'lax',
      path: '/api/v1/portal/acme/auth',
    });
    const me = await t.as({ accessToken }).get('/portal/acme/me').expect(200);
    expect(dataOf<PortalProfile>(me)).toEqual(customer);
    // The link works once.
    const again = await portal('/activate', { token, password: NEW_PASSWORD }).expect(400);
    expect(codeOf(again)).toBe('TOKEN_INVALID');
    await login().expect(200);
  });

  it('answers the same for an email that has an account, and tells only its owner', async () => {
    await signUp();
    const first = await portal('/register', { name: 'New', email: 'new@example.com' });
    const second = await portal('/register', { name: 'Someone else', email: EMAIL });
    expect([second.status, second.text]).toEqual([first.status, first.text]);
    expect((await t.lastEmail()).subject).toBe('You already have an account at Acme');
    expect((await customers()).find(({ email }) => email === EMAIL)?.name).toBe('Ravi Kumar');
  });

  it('gives a customer whom staff recorded their earlier tickets, and keeps their name', async () => {
    const customer = await h.createCustomer(world.owner, 'Ravi K.', EMAIL);
    const ticket = await h.createTicket(world.owner, { customerId: customer.id });
    const { accessToken, customer: profile } = await signUp();
    expect(profile).toMatchObject({ id: customer.id, name: 'Ravi K.' });
    const list = await t.as({ accessToken }).get('/portal/acme/tickets').expect(200);
    expect(dataOf<{ id: string }[]>(list).map(({ id }) => id)).toEqual([ticket.id]);
  });

  it('refuses a weak password and a link that is too old', async () => {
    await register();
    const token = await t.lastToken();
    const weak = await portal('/activate', { token, password: 'password1234' }).expect(422);
    expect(errorOf(weak).details?.[0]?.path).toBe('password');
    travel(DAY + MINUTE);
    await portal('/activate', { token, password: PASSWORD }).expect(400);
  });

  it('is for one organization: the same email elsewhere is another account', async () => {
    await t.createWorld('Beta', 'beta');
    const { accessToken, cookie } = await signUp();
    expect((await login(PASSWORD, EMAIL, 'beta')).status).toBe(401);
    await t.as({ accessToken }).get('/portal/beta/me').expect(404);
    await withCookie('refresh', cookie.value!, 'beta').expect(401);

    await register('Ravi', EMAIL, 'beta');
    const token = await t.lastToken();
    // A link of one portal does not work in another.
    await portal('/activate', { token, password: PASSWORD }).expect(400);
    await portal('/activate', { token, password: NEW_PASSWORD }, 'beta').expect(200);
    await login(PASSWORD).expect(200);
    await login(NEW_PASSWORD).expect(401);
  });
});

describe('logging in', () => {
  it('answers the same for a wrong password, an unknown email and an account without one', async () => {
    await signUp();
    await h.createCustomer(world.owner, 'Mira', 'mira@example.com');
    const answers = await Promise.all([
      login('wrong password 1'),
      login(PASSWORD, 'nobody@example.com'),
      login(PASSWORD, 'mira@example.com'),
    ]);
    expect(
      new Set(answers.map((answer) => `${answer.status} ${errorOf(answer).message}`)).size,
    ).toBe(1);
    expect(codeOf(answers[0])).toBe('INVALID_CREDENTIALS');
  });

  it('does not accept a staff password, and a customer cannot log in as staff', async () => {
    await signUp();
    expect((await login(PASSWORD, world.owner.email)).status).toBe(401);
    const body = { email: EMAIL, password: PASSWORD };
    await t.anonymous('post', '/auth/login', body).expect(401);
  });

  it('stops after five wrong passwords, until the password is reset', async () => {
    await signUp();
    for (let attempt = 0; attempt < 5; attempt += 1) await login('wrong password 1').expect(401);
    await login().expect(429);
    await portal('/forgot-password', { email: EMAIL }).expect(202);
    const token = await t.lastToken();
    await portal('/reset-password', { token, password: NEW_PASSWORD }).expect(204);
    await login(NEW_PASSWORD).expect(200);
  });
});

describe('a session', () => {
  it('is renewed with a new cookie, and a stolen old one ends it', async () => {
    const { cookie } = await signUp();
    const renewed = await withCookie('refresh', cookie.value!).expect(200);
    const { accessToken } = dataOf<{ accessToken: string }>(renewed);
    const next = cookieOf(renewed)!.value!;
    expect(next).not.toBe(cookie.value);
    await t.as({ accessToken }).get('/portal/acme/me').expect(200);

    travel(MINUTE);
    const reused = await withCookie('refresh', cookie.value!).expect(401);
    expect(codeOf(reused)).toBe('REFRESH_REUSED');
    expect(cookieOf(reused)?.value).toBe('');
    await withCookie('refresh', next).expect(401);
  });

  it('is not counted for visitors without one', async () => {
    for (let visit = 0; visit < 31; visit += 1) {
      await request(t.app())
        .post('/api/v1/portal/acme/auth/refresh')
        .set('Origin', ORIGIN)
        .set('X-Deskora-Client', 'web')
        .expect(401);
    }
    const { cookie } = await signUp();
    await withCookie('refresh', cookie.value!).expect(200);
  });

  it('ends on logout, and other websites cannot use the cookie', async () => {
    const { accessToken, cookie } = await signUp();
    for (const action of ['refresh', 'logout'] as const) {
      await withCookie(action, cookie.value!, 'acme', 'https://evil.example').expect(403);
    }
    await withCookie('logout', cookie.value!).expect(204);
    await t.as({ accessToken }).get('/portal/acme/me').expect(401);
    await withCookie('refresh', cookie.value!).expect(401);
  });

  it('of staff does not work here, and the reverse', async () => {
    const { cookie } = await signUp();
    await withCookie('refresh', world.owner.refreshToken).expect(401);
    const staff = await request(t.app())
      .post('/api/v1/auth/refresh')
      .set('Origin', ORIGIN)
      .set('X-Deskora-Client', 'web')
      .set('Cookie', `deskora_refresh=${cookie.value}`)
      .send({});
    expect(staff.status).toBe(401);
  });
});

describe('a new password', () => {
  it('through the email ends every session and cancels other links', async () => {
    const { accessToken } = await signUp();
    await portal('/forgot-password', { email: EMAIL }).expect(202);
    const older = await t.lastToken();
    await portal('/forgot-password', { email: EMAIL }).expect(202);
    const token = await t.lastToken();
    expect((await t.lastEmail()).text).toContain('/portal/acme/reset-password#token=');
    await portal('/reset-password', { token, password: NEW_PASSWORD }).expect(204);
    expect((await t.lastEmail()).subject).toBe('Your password at Acme was changed');
    await portal('/reset-password', { token: older, password: PASSWORD }).expect(400);
    await t.as({ accessToken }).get('/portal/acme/me').expect(401);
    await login(PASSWORD).expect(401);
    await login(NEW_PASSWORD).expect(200);
  });

  it('gives someone without an account no email, and an unfinished one a way to finish', async () => {
    t.inbox.length = 0;
    await portal('/forgot-password', { email: 'nobody@example.com' }).expect(202);
    await t.background.idle();
    expect(t.inbox).toEqual([]);
    await h.createCustomer(world.owner, 'Mira', 'mira@example.com');
    await portal('/forgot-password', { email: 'mira@example.com' }).expect(202);
    expect((await t.lastEmail()).text).toContain('/activate#token=');
  });

  it('while signed in needs the old one, and ends the other sessions', async () => {
    const first = await signUp();
    const other = dataOf<PortalSignInResult>(await login().expect(200));
    const change = (currentPassword: string) =>
      t
        .as(first)
        .post('/portal/acme/me/change-password', { currentPassword, newPassword: NEW_PASSWORD });
    expect(codeOf(await change('wrong password 1').expect(401))).toBe('INVALID_CREDENTIALS');
    await change(PASSWORD).expect(204);
    await t.as(first).get('/portal/acme/me').expect(200);
    await t.as(other).get('/portal/acme/me').expect(401);
    await login(NEW_PASSWORD).expect(200);
  });
});

describe('a blocked customer', () => {
  it('is out at once, and only the right password explains why', async () => {
    const { accessToken, cookie, customer } = await signUp();
    await t.as(world.owner).post(`/customers/${customer.id}/block`).expect(200);
    expect((await t.as({ accessToken }).get('/portal/acme/me')).status).toBe(401);
    await withCookie('refresh', cookie.value!).expect(401);
    expect(codeOf(await login().expect(403))).toBe('ACCOUNT_BLOCKED');
    expect(codeOf(await login('wrong password 1').expect(401))).toBe('INVALID_CREDENTIALS');

    t.inbox.length = 0;
    await portal('/forgot-password', { email: EMAIL }).expect(202);
    await t.background.idle();
    expect(t.inbox).toEqual([]);
    await t.as(world.owner).post(`/customers/${customer.id}/unblock`).expect(200);
    await login().expect(200);
  });

  it('who is erased leaves no password behind', async () => {
    const { customer } = await signUp();
    await t.as(world.owner).delete(`/customers/${customer.id}`).expect(204);
    await login().expect(401);
    const stored = await mongoose.models.Customer!.collection.findOne({
      _id: new mongoose.Types.ObjectId(customer.id),
    });
    expect(JSON.stringify(stored)).not.toContain('argon2');
  });
});

describe('the profile', () => {
  it('can be changed, except for the email', async () => {
    const session = t.as(await signUp());
    const changes = { name: 'Ravi K.', phone: '+91 98765 43210', emailNotifications: false };
    const changed = await session.patch('/portal/acme/me', changes).expect(200);
    expect(dataOf<PortalProfile>(changed)).toMatchObject({ ...changes, company: null });
    await session.patch('/portal/acme/me', { email: 'other@example.com' }).expect(422);
    await session.patch('/portal/acme/me', { status: 'active' }).expect(422);
  });

  it('never shows staff the password or whether there is one', async () => {
    await signUp();
    const text = JSON.stringify(await customers());
    expect(text).not.toMatch(/password|argon/i);
  });
});
