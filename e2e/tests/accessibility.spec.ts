import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
  createTicket,
  createWorkspace,
  expect,
  newVisitor,
  portalOf,
  signUp,
  signUpCustomer,
  test,
} from '../support/fixtures';

/** Finds what a program can find, such as low contrast and missing labels. */
async function findProblems(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html}`);
}

const checker = (page: Page) => async (path: string, heading: string) => {
  await page.goto(path);
  await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
  await expect(page.getByRole('status', { name: /^Loading/ })).toHaveCount(0);
  expect.soft(await findProblems(page), path).toEqual([]);
};

test('the main pages have no detectable accessibility problems', async ({ page }) => {
  test.slow();
  const check = checker(page);

  await check('/', 'Every customer question has an owner');
  await check('/login', 'Log in');
  await check('/register', 'Create your account');

  await signUp(page, 'Asha');
  const app = await createWorkspace(page, 'Acme');
  await createTicket(page, app, { subject: 'Invoice is wrong', customer: 'Meera Shah' });
  await page.getByLabel('Your reply').fill('Hello, **this** is a [link](https://example.com).');
  await page.getByRole('button', { name: 'Send reply' }).click();
  await page.getByRole('button', { name: 'Internal note' }).click();
  await page.getByLabel('Your internal note').fill('Only for the team.');
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(page.getByRole('log')).toContainText('Only for the team.');
  expect.soft(await findProblems(page), 'note').toEqual([]);

  await check(`${app}/dashboard`, 'Dashboard');
  await check(`${app}/tickets`, 'Tickets');
  await check(`${app}/tickets/1001`, '#1001 Invoice is wrong');
  await check(`${app}/tickets/new`, 'New ticket');
  await check(`${app}/customers`, 'Customers');
  await check(`${app}/articles`, 'Articles');
  await check(`${app}/articles/new`, 'New article');
  await check(`${app}/notifications`, 'Notifications');
  await check(`${app}/account`, 'My account');
  await check(`${app}/settings/general`, 'General');
  await check(`${app}/settings/members`, 'Members');
  await check(`${app}/settings/teams`, 'Teams');
  await check(`${app}/settings/taxonomy`, 'Categories and tags');
  await check(`${app}/settings/sla`, 'SLA and hours');
  await check(`${app}/settings/audit-log`, 'Audit log');
  for (const name of ['Overview', 'Tickets', 'Agents', 'Teams', 'SLA', 'Satisfaction']) {
    await check(`${app}/reports/${name.toLowerCase()}`, `${name} report`);
  }
});

test('the customer portal has no detectable accessibility problems', async ({ page: asha }) => {
  test.slow();
  await signUp(asha, 'Asha');
  const app = await createWorkspace(asha, 'Acme');
  const portal = portalOf(app);
  const page = await newVisitor(asha, { width: 360, height: 740 });
  const check = checker(page);

  await check(portal, 'How can Acme help?');
  await check(`${portal}/login`, 'Log in');
  await check(`${portal}/register`, 'Create your account');
  await check(`${portal}/forgot-password`, 'Forgot your password?');

  await signUpCustomer(page, portal, 'Meera Shah');
  await check(`${portal}/tickets/new`, 'New request');
  await page.getByLabel('What is it about?').fill('Invoice is wrong');
  await page.getByLabel('What happened?').fill('The total does not match my order.');
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByRole('heading', { name: 'Invoice is wrong' })).toBeVisible();
  const requestPath = new URL(page.url()).pathname;

  // The rating is offered once the ticket is resolved.
  await asha.goto(`${app}/tickets/1001`);
  await asha.getByRole('button', { name: 'Assign to me' }).click();
  await asha.getByLabel('Your reply').fill('We sent a new invoice.');
  await asha.getByRole('button', { name: 'Send reply' }).click();
  await asha.getByRole('button', { name: 'Resolve' }).click();
  await expect(page.getByRole('region', { name: 'How did we do?' })).toBeVisible();

  await check(requestPath, 'Invoice is wrong');
  await check(`${portal}/tickets`, 'My requests');
  await check(`${portal}/notifications`, 'Notifications');
  await check(`${portal}/account`, 'My account');
});
