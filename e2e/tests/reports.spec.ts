import type { Page } from '@playwright/test';
import {
  createTicket,
  createWorkspace,
  expect,
  inviteAgent,
  signUp,
  test,
} from '../support/fixtures';

const tile = (page: Page, label: string) =>
  page.getByRole('term').filter({ hasText: label }).locator('..');

test('solved tickets appear in the reports, and an agent sees only their own numbers', async ({
  page,
}) => {
  test.slow();
  await signUp(page, 'Asha');
  const app = await createWorkspace(page, 'Acme');
  const agent = await inviteAgent(page, app, 'Ravi Kumar');

  await createTicket(page, app, { subject: 'Parcel is late', customer: 'Tom Becker' });
  await createTicket(page, app, { subject: 'Invoice is wrong', customer: 'Meera Shah' });
  await page.getByRole('button', { name: 'Assign to me' }).click();
  await page.getByLabel('Your reply').fill('We sent a new invoice.');
  await page.getByRole('button', { name: 'Send reply' }).click();
  await page.getByRole('button', { name: 'Resolve' }).click();
  await expect(page.getByRole('button', { name: 'Reopen' })).toBeVisible();

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Reports' })
    .click();
  await expect(page.getByRole('heading', { name: 'Overview report' })).toBeVisible();
  await expect(tile(page, 'Created')).toContainText('2');
  await expect(tile(page, 'Solved').first()).toContainText('1');
  await expect(tile(page, 'First replies in time')).toContainText('100%');

  await page.getByLabel('Period').selectOption({ label: 'Last 7 days' });
  const reports = page.getByRole('navigation', { name: 'Reports' });
  await reports.getByRole('link', { name: 'Agents' }).click();
  await expect(page.getByRole('row', { name: /^Asha 1 1/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /^Nobody assigned 1 0/ })).toBeVisible();
  await expect(page.getByLabel('Period')).toHaveValue('7d');

  await reports.getByRole('link', { name: 'Tickets' }).click();
  await page.getByText('Show as a table').click();
  await expect(
    page
      .getByRole('region', { name: 'Tickets created and solved over time' })
      .getByRole('row')
      .last(),
  ).toHaveText(/21$/);

  await page.goto(`${app}/settings/audit-log`);
  await expect(page.getByRole('list').filter({ hasText: 'Ravi Kumar' }).last()).toContainText(
    'accepted the invitation as',
  );

  await agent.goto(`${app}/reports/overview`);
  await expect(agent.getByText('Your role cannot open this page')).toBeVisible();
});
