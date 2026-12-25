import { expect, test as base, type Page } from '@playwright/test';
import { Redis } from 'ioredis';
import { MAILPIT_URL, REDIS_URL } from './settings';

export { expect } from '@playwright/test';
export const PASSWORD = 'correct horse battery';

/** Every test signs up new people from one address, which the sign-up limit would stop. */
export const test = base.extend<{ freshLimits: void }>({
  freshLimits: [
    // Playwright reads the names of the fixtures from this pattern, even when there are none.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const redis = new Redis(REDIS_URL);
      await redis.flushdb();
      redis.disconnect();
      await use();
    },
    { auto: true },
  ],
});

let counter = 0;
/** A name that no earlier run has used. */
export const unique = (name: string) =>
  `${name}-${Date.now().toString(36)}${process.pid}${counter++}`;

/** Waits for an email and returns the link in it. */
export async function linkFromEmail(to: string, subject: string): Promise<string> {
  const query = encodeURIComponent(`to:"${to}" subject:"${subject}"`);
  let link = '';
  await expect(async () => {
    const search = await fetch(`${MAILPIT_URL}/search?query=${query}`);
    const { messages } = (await search.json()) as { messages: { ID: string }[] };
    const message = await fetch(`${MAILPIT_URL}/message/${messages[0]?.ID}`);
    const { Text } = (await message.json()) as { Text: string };
    link = /http\S+#token=[\w-]+/.exec(Text)?.[0] ?? '';
    expect(link).not.toBe('');
  }).toPass({ timeout: 10_000 });
  return link;
}

export async function signUp(page: Page, name: string): Promise<{ email: string }> {
  const email = `${unique(name.toLowerCase())}@example.com`;
  await page.goto('/register');
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  await page.goto(await linkFromEmail(email, 'Confirm your email'));
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Confirm and continue' }).click();
  await expect(page.getByRole('heading', { name: 'Create a workspace' })).toBeVisible();
  return { email };
}

/** Creates a workspace and returns its address, such as /app/acme-1. */
export async function createWorkspace(page: Page, name: string): Promise<string> {
  const slug = unique(name.toLowerCase());
  await page.getByLabel('Company or team name').fill(name);
  await page.getByLabel('Workspace address').fill(slug);
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByRole('heading', { name: 'Your workspace is ready' })).toBeVisible();
  return `/app/${slug}`;
}

export async function logIn(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
}

/** Invites an agent to the workspace that `owner` has open, and accepts in a new browser. */
export async function inviteAgent(owner: Page, app: string, name: string): Promise<Page> {
  const email = `${unique(name.split(' ')[0]!.toLowerCase())}@example.com`;
  await owner.goto(`${app}/settings/members`);
  await owner.getByRole('button', { name: 'Invite', exact: true }).click();
  await owner.getByLabel('Email').fill(email);
  await owner.getByRole('button', { name: 'Send invitation' }).click();
  await expect(owner.getByRole('region', { name: 'Open invitations' })).toContainText(email);

  const browser = owner.context().browser()!;
  const agent = await (await browser.newContext()).newPage();
  await agent.goto(await linkFromEmail(email, 'Join '));
  await agent.getByLabel('Your name').fill(name);
  await agent.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await agent.getByRole('button', { name: 'Create account and join' }).click();
  await expect(agent.getByRole('heading', { name: 'Your queue is empty' })).toBeVisible();
  return agent;
}

export interface NewTicket {
  subject: string;
  customer: string;
}

export async function createTicket(page: Page, app: string, ticket: NewTicket): Promise<void> {
  await page.goto(`${app}/tickets/new`);
  await page.getByText('New customer', { exact: true }).click();
  await page.getByLabel('Customer name').fill(ticket.customer);
  await page
    .getByLabel('Customer email')
    .fill(`${unique(ticket.customer.split(' ')[0]!.toLowerCase())}@example.com`);
  await page.getByLabel('Subject').fill(ticket.subject);
  await page.getByLabel('Description').fill('The total on the invoice does not match the order.');
  await page.getByRole('button', { name: 'Create ticket' }).click();
  await expect(page.getByRole('heading', { name: ticket.subject })).toBeVisible();
}

/** Someone else, with a browser of their own. */
export async function newVisitor(
  page: Page,
  viewport = { width: 1280, height: 720 },
): Promise<Page> {
  const browser = page.context().browser()!;
  return (await browser.newContext({ viewport })).newPage();
}

/** The address of the customer portal of a workspace. */
export const portalOf = (app: string) => app.replace('/app/', '/portal/');

/** Signs up a customer, who then has their empty list of requests open. */
export async function signUpCustomer(
  page: Page,
  portal: string,
  name: string,
): Promise<{ email: string }> {
  const email = `${unique(name.split(' ')[0]!.toLowerCase())}@example.com`;
  await page.goto(`${portal}/register`);
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  await page.goto(await linkFromEmail(email, ''));
  await page.getByLabel('New password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.getByRole('heading', { name: 'My requests' })).toBeVisible();
  return { email };
}
