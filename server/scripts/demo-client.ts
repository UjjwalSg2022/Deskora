/* eslint-disable no-console */
/** Shared by the demo scripts: calls the API like a browser would, and prints every step. */
import { API_PREFIX, CLIENT_HEADER } from '@deskora/shared';

export const SERVER = 'http://localhost:4000';
const API = `${SERVER}${API_PREFIX}`;
const MAILPIT = 'http://localhost:8025/api/v1';

interface Call {
  body?: object;
  /** Adds the headers that only our own web app can send. */
  fromApp?: boolean;
  expect: number;
}

/** One browser: it keeps its own access token and refresh cookie. */
export function createBrowser(accessToken = '') {
  let cookie = '';

  async function call<T = unknown>(
    note: string,
    method: string,
    path: string,
    options: Call,
  ): Promise<T> {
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
    return (text ? (JSON.parse(text) as { data: T }).data : undefined) as T;
  }
  return Object.assign(call, { token: () => accessToken });
}

/** Waits for the email in Mailpit and returns the token from its link. */
export async function tokenFromEmail(to: string, subject: string): Promise<string> {
  const query = encodeURIComponent(`to:"${to}" subject:"${subject}"`);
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

export function runDemo(run: () => Promise<void>): void {
  run().catch((error: unknown) => {
    console.error(`\nStopped: ${error instanceof Error ? error.message : String(error)}`);
    console.error('Are "pnpm services:up" and "pnpm dev" running?');
    process.exitCode = 1;
  });
}
