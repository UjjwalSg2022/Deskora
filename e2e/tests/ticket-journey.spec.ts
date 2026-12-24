import {
  createTicket,
  createWorkspace,
  expect,
  linkFromEmail,
  PASSWORD,
  signUp,
  test,
  unique,
} from '../support/fixtures';

/** The gate of Phase 5: sign up, invite, create and assign a ticket. */
test('a company signs up, invites an agent, and the agent solves a ticket', async ({
  page: asha,
  browser,
}) => {
  await signUp(asha, 'Asha');
  const app = await createWorkspace(asha, 'Acme');

  const raviEmail = `${unique('ravi')}@example.com`;
  await asha.getByRole('link', { name: 'Invite people' }).click();
  await asha.getByRole('button', { name: 'Invite', exact: true }).click();
  await asha.getByLabel('Email').fill(raviEmail);
  await asha.getByRole('button', { name: 'Send invitation' }).click();
  await expect(asha.getByRole('region', { name: 'Open invitations' })).toContainText(raviEmail);

  const ravi = await (await browser.newContext()).newPage();
  await ravi.goto(await linkFromEmail(raviEmail, 'Join Acme'));
  await expect(ravi.getByRole('heading', { name: 'Join Acme' })).toBeVisible();
  await ravi.getByLabel('Your name').fill('Ravi Kumar');
  await ravi.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await ravi.getByRole('button', { name: 'Create account and join' }).click();
  await expect(ravi.getByRole('heading', { name: 'Your queue is empty' })).toBeVisible();
  await expect(ravi.getByRole('link', { name: 'Settings' })).toHaveCount(0);
  await ravi.goto(`${app}/settings/members`);
  await expect(ravi.getByText('Your role cannot open this page')).toBeVisible();

  await createTicket(asha, app, { subject: 'Invoice is wrong', customer: 'Meera Shah' });
  const ticketPath = new URL(asha.url()).pathname;
  expect(ticketPath).toBe(`${app}/tickets/1001`);

  await ravi.goto(`${app}/tickets?view=unassigned`);
  await ravi.getByRole('link', { name: 'Invoice is wrong' }).click();
  await expect(ravi.getByRole('button', { name: 'Start work' })).toHaveCount(0);

  // Asha still has the first version open, so claiming it after Ravi must be refused.
  await ravi.getByRole('button', { name: 'Assign to me' }).click();
  await expect(ravi.getByLabel('Assigned to')).toHaveValue(/.+/);
  await asha.getByRole('button', { name: 'Assign to me' }).click();
  await expect(asha.getByText('Someone else changed this ticket')).toBeVisible();
  await expect(asha.getByLabel('Assigned to')).toContainText('Ravi Kumar');

  await ravi.getByRole('button', { name: 'Start work' }).click();
  await ravi.getByRole('button', { name: 'Resolve' }).click();
  await expect(ravi.getByRole('button', { name: 'Reopen' })).toBeVisible();
  const history = ravi.getByRole('region', { name: 'History' });
  await expect(history).toContainText('Asha created the ticket');
  await expect(history).toContainText('Ravi Kumar assigned it to Ravi Kumar');
  await expect(history).toContainText('changed the status from In progress to Resolved');

  await asha.reload();
  await expect(asha.getByRole('button', { name: 'Close ticket' })).toBeVisible();

  const other = await (await browser.newContext()).newPage();
  await signUp(other, 'Zoe');
  const otherApp = await createWorkspace(other, 'Globex');
  await other.goto(ticketPath);
  await expect(
    other.getByRole('heading', { name: 'You cannot open this workspace' }),
  ).toBeVisible();
  await other.goto(`${otherApp}/tickets/1001`);
  await expect(other.getByRole('heading', { name: 'Ticket not found' })).toBeVisible();
});
