/* eslint-disable no-console */
/**
 * Walks through the authentication API the way a browser would, and prints every step.
 * Needs `pnpm services:up` and `pnpm dev`. Run it with `pnpm demo:auth`.
 */
import { API_PREFIX, CLIENT_HEADER } from '@deskora/shared';

const API = `http://localhost:4000${API_PREFIX}/auth`;
const MAILPIT = 'http://localhost:8025/api/v1';
const email = `demo-${Date.now()}@example.com`;
const password = 'correct horse battery';
const newPassword = 'a different long secret';

let accessToken = '';
let cookie = '';

interface Call {
  body?: object;
  /** Adds the headers that only our own web app can send. */
  fromApp?: boolean;
  expect: number;
}

async function call(note: string, method: string, path: string, options: Call): Promise<void> {
  const response = await fetch(API + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
      ...(cookie && { Cookie: cookie }),
      ...(options.fromApp && { Origin: 'http://localhost:5173', [CLIENT_HEADER]: 'demo' }),
    },
    ...(options.body && { body: JSON.stringify(options.body) }),
  });
  const text = await response.text();
  const setCookie = response.headers.get('Set-Cookie');
  if (setCookie) cookie = setCookie.split(';')[0] ?? '';
  accessToken = /"accessToken":"([^"]+)"/.exec(text)?.[1] ?? accessToken;

  console.log(`\n${note}\n  ${method} ${path} -> ${response.status}`);
  if (text) console.log(`  ${text.replace(/("accessToken":"[^"]{12})[^"]+/, '$1...')}`);
  if (setCookie) console.log('  The refresh cookie changed.');
  if (response.status === 429) {
    throw new Error(
      'You reached a rate limit. Clear it with: docker compose exec redis redis-cli flushdb',
    );
  }
  if (response.status !== options.expect) throw new Error(`Expected status ${options.expect}`);
}

/** Waits for the email in Mailpit and returns the token from its link. */
async function tokenFromEmail(subject: string): Promise<string> {
  const query = encodeURIComponent(`to:"${email}" subject:"${subject}"`);
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const search = await fetch(`${MAILPIT}/search?query=${query}`);
    const { messages } = (await search.json()) as { messages: { ID: string }[] };
    if (messages[0]) {
      const message = await fetch(`${MAILPIT}/message/${messages[0].ID}`);
      const { Text } = (await message.json()) as { Text: string };
      const token = /#token=([\w-]+)/.exec(Text)?.[1];
      if (token) return token;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`No email "${subject}" arrived in Mailpit`);
}

async function run(): Promise<void> {
  await call('1. Register', 'POST', '/register', {
    body: { name: 'Demo Person', email, password },
    expect: 202,
  });
  await call('2. Login is refused until the email is verified', 'POST', '/login', {
    body: { email, password },
    expect: 403,
  });
  await call('3. Verify with the emailed link and the password', 'POST', '/verify-email', {
    body: { token: await tokenFromEmail('Confirm your email'), password },
    expect: 200,
  });
  await call('4. Read my profile with the access token', 'GET', '/me', { expect: 200 });
  await call('5. Refresh', 'POST', '/refresh', { fromApp: true, expect: 200 });
  await call('6. The same request from another website is refused', 'POST', '/refresh', {
    expect: 403,
  });
  await call('7. List my sessions', 'GET', '/sessions', { expect: 200 });
  await call('8. Ask for a password reset', 'POST', '/forgot-password', {
    body: { email },
    expect: 202,
  });
  await call('9. Choose a new password with the emailed link', 'POST', '/reset-password', {
    body: { token: await tokenFromEmail('Reset your'), password: newPassword },
    expect: 204,
  });
  await call('10. The old session ended with the reset', 'GET', '/me', { expect: 401 });
  await call('11. Log in with the new password', 'POST', '/login', {
    body: { email, password: newPassword },
    expect: 200,
  });
  await call('12. Log out', 'POST', '/logout', { fromApp: true, expect: 204 });
  await call('13. The access token stopped working at once', 'GET', '/me', { expect: 401 });
  console.log('\nAll 13 steps behaved as expected. The emails are at http://localhost:8025');
}

run().catch((error: unknown) => {
  console.error(`\nStopped: ${error instanceof Error ? error.message : String(error)}`);
  console.error('Are "pnpm services:up" and "pnpm dev" running?');
  process.exitCode = 1;
});
