import {
  createWorkspace,
  expect,
  linkFromEmail,
  logIn,
  PASSWORD,
  signUp,
  test,
} from '../support/fixtures';

test('a session survives a reload, ends with logout, and returns to the page asked for', async ({
  page,
}) => {
  const { email } = await signUp(page, 'Asha');
  const app = await createWorkspace(page, 'Acme');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

  await page.getByRole('button', { name: 'Asha' }).click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();

  await page.goto(`${app}/customers`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { name: 'Customers', level: 1 })).toBeVisible();
});

test('a forgotten password is replaced through the email link', async ({ page }) => {
  const { email } = await signUp(page, 'Asha');
  await page.context().clearCookies();
  await page.goto('/forgot-password');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send the link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  const link = await linkFromEmail(email, 'Reset your Deskora password');
  await page.goto(link);
  await page.getByLabel('New password').fill('another long password');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByRole('heading', { name: 'Your password is changed' })).toBeVisible();

  await logIn(page, email, PASSWORD);
  await expect(page.getByText('The email or password is incorrect.')).toBeVisible();
  await logIn(page, email, 'another long password');
  await expect(page.getByRole('heading', { name: 'Create a workspace' })).toBeVisible();
});

test('two tabs show two workspaces without mixing them', async ({ page, context }) => {
  await signUp(page, 'Asha');
  const acme = await createWorkspace(page, 'Acme');
  await page.goto('/workspaces/new');
  const globex = await createWorkspace(page, 'Globex');

  const second = await context.newPage();
  await second.goto(`${acme}/settings/general`);
  await expect(second.getByLabel('Name', { exact: true })).toHaveValue('Acme');
  // The first tab keeps its workspace, although the second one switched last.
  await page.goto(`${globex}/settings/general`);
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Globex');
  await second.reload();
  await expect(second.getByLabel('Name', { exact: true })).toHaveValue('Acme');
});
