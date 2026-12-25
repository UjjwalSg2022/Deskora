import {
  createTicket,
  createWorkspace,
  expect,
  inviteAgent,
  signUp,
  test,
} from '../support/fixtures';

test('a policy sets the deadline, and the assigned agent hears about the ticket', async ({
  page,
}) => {
  test.slow();
  await signUp(page, 'Asha');
  const app = await createWorkspace(page, 'Acme');

  await page.goto(`${app}/settings/sla`);
  await page.getByRole('button', { name: 'New policy' }).click();
  await page.getByLabel('Name').fill('Day and night');
  await page.getByLabel('Time that counts').selectOption({ label: 'Day and night' });
  await page.getByLabel('Medium: First reply').fill('20m');
  await page.getByRole('button', { name: 'Create policy' }).click();
  await page.getByRole('button', { name: 'Make Day and night the default' }).click();
  await expect(page.getByText('Day and night is the default now.')).toBeVisible();

  await page.getByRole('button', { name: 'Saturday: add hours' }).click();
  await page.getByLabel('Saturday: closes').fill('13:00');
  await page.getByRole('button', { name: 'Save hours' }).click();
  await expect(page.getByText('Business hours saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Saturday: closes')).toHaveValue('13:00');

  const agent = await inviteAgent(page, app, 'Ravi Kumar');
  await createTicket(page, app, { subject: 'Invoice is wrong', customer: 'Meera Shah' });
  const details = page.getByRole('complementary', { name: 'Details' });
  await expect(details.getByRole('region', { name: 'Service times' })).toContainText(
    /in (19|20) min/,
  );
  await details.getByLabel('Assigned to').selectOption({ label: 'Ravi Kumar (online)' });

  // The agent has another page open, and hears about it at once.
  const bell = agent
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: /^Notifications/ });
  await expect(bell).toContainText('unread');
  await bell.click();
  await agent.getByRole('link', { name: /Assigned to you/ }).click();
  await expect(agent.getByRole('heading', { name: 'Invoice is wrong' })).toBeVisible();
  await expect(bell).not.toContainText('unread');

  await agent.getByLabel('Your reply').fill('Hello Meera, we are looking into it.');
  await agent.getByRole('button', { name: 'Send reply' }).click();
  await expect(
    agent
      .getByRole('complementary', { name: 'Details' })
      .getByRole('region', { name: 'Service times' }),
  ).toContainText('Done in time');
});
