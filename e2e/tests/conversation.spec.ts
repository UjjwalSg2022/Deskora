import {
  createTicket,
  createWorkspace,
  expect,
  inviteAgent,
  signUp,
  test,
} from '../support/fixtures';

/** The customer side has no screens yet. It is covered by realtime.test.ts in the server. */
test('two people work on one ticket and see each other live', async ({ page: asha }) => {
  await signUp(asha, 'Asha');
  const app = await createWorkspace(asha, 'Acme');
  const ravi = await inviteAgent(asha, app, 'Ravi Kumar');
  const team = asha.getByRole('region', { name: 'Members', exact: true });
  await asha.getByRole('button', { name: 'Invite', exact: true }).waitFor();
  await expect(team.getByRole('listitem').filter({ hasText: 'Ravi Kumar' })).toContainText(
    'Online',
  );

  await createTicket(asha, app, { subject: 'Invoice is wrong', customer: 'Meera Shah' });
  // The new ticket is on Ravi's dashboard without a reload.
  await ravi.getByRole('link', { name: 'Invoice is wrong' }).first().click();
  const [log, raviLog] = [asha, ravi].map((page) => page.getByRole('log', { name: 'Messages' }));

  await ravi.getByLabel('Your reply').pressSequentially('Hello **Meera**');
  await expect(asha.getByText('Ravi Kumar is typing…')).toBeVisible();
  await ravi.keyboard.press('Control+Enter');
  await expect(log!.getByRole('listitem')).toHaveCount(1);
  await expect(log!.locator('strong')).toHaveText('Meera');
  await expect(asha.getByText('Ravi Kumar is typing…')).toHaveCount(0);

  await asha.keyboard.press('n');
  await asha.keyboard.type('Finance used the old price list.');
  await expect(ravi.getByText('Asha is writing a note…')).toBeVisible();
  await asha.getByRole('button', { name: 'Save note' }).click();
  await expect(raviLog!.getByRole('listitem').last()).toContainText('Internal note');

  // Someone who is not looking at the ticket sees how many messages are waiting.
  await ravi.goto(`${app}/tickets?view=unassigned`);
  const row = ravi.getByRole('row').filter({ hasText: 'Invoice is wrong' });
  await expect(row).toBeVisible();
  await expect(row).not.toContainText('unread');
  await asha.getByRole('button', { name: 'Reply', exact: true }).click();
  await asha.getByLabel('Your reply').fill('We sent a new invoice.');
  await asha.getByRole('button', { name: 'Send reply' }).click();
  await expect(row).toContainText('1 unread message');
  await row.getByRole('link').click();
  await expect(raviLog!.getByRole('listitem')).toHaveCount(3);
  await ravi.getByRole('link', { name: 'Tickets', exact: true }).click();
  await expect(ravi.getByRole('heading', { name: 'Tickets', level: 1 })).toBeVisible();
  await expect(ravi.getByText('unread message')).toHaveCount(0);

  // Losing access ends the live connection at once, and the page says so.
  await asha.goto(`${app}/settings/members`);
  await asha.getByRole('button', { name: 'Remove Ravi Kumar' }).click();
  await asha.getByRole('button', { name: 'Remove member' }).click();
  await expect(ravi.getByRole('heading', { name: 'You cannot open this workspace' })).toBeVisible();
});
