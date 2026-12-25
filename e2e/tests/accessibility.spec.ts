import { AxeBuilder } from '@axe-core/playwright';
import { createTicket, createWorkspace, expect, signUp, test } from '../support/fixtures';

/** Finds what a program can find, such as low contrast and missing labels. */
test('the main pages have no detectable accessibility problems', async ({ page }) => {
  test.slow();
  const check = async (path: string, heading: string) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
    await expect(page.getByRole('status', { name: /^Loading/ })).toHaveCount(0);
    const { violations } = await new AxeBuilder({ page }).analyze();
    const found = violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html}`);
    expect.soft(found, path).toEqual([]);
  };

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
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect
    .soft(
      violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html}`),
      'note',
    )
    .toEqual([]);

  await check(`${app}/dashboard`, 'Dashboard');
  await check(`${app}/tickets`, 'Tickets');
  await check(`${app}/tickets/1001`, '#1001 Invoice is wrong');
  await check(`${app}/tickets/new`, 'New ticket');
  await check(`${app}/customers`, 'Customers');
  await check(`${app}/notifications`, 'Notifications');
  await check(`${app}/account`, 'My account');
  await check(`${app}/settings/general`, 'General');
  await check(`${app}/settings/members`, 'Members');
  await check(`${app}/settings/teams`, 'Teams');
  await check(`${app}/settings/taxonomy`, 'Categories and tags');
  await check(`${app}/settings/sla`, 'SLA and hours');
});
