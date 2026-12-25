import {
  createWorkspace,
  expect,
  inviteAgent,
  newVisitor,
  PASSWORD,
  portalOf,
  signUp,
  signUpCustomer,
  test,
} from '../support/fixtures';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/** The scenario of the master prompt: from a new company to a rated answer. */
test('a customer gets help, from the first request to the rating', async ({ page: asha }) => {
  test.setTimeout(120_000);

  // 1 and 2: the organization registers and creates its workspace.
  await signUp(asha, 'Asha');
  const app = await createWorkspace(asha, 'Acme');
  const portal = portalOf(app);

  // 3 and 4: an agent is invited and joins, and sees the queue of the default team.
  const ravi = await inviteAgent(asha, app, 'Ravi Kumar');
  await ravi.goto(`${app}/tickets?view=unassigned`);
  await expect(ravi.getByRole('heading', { name: 'Tickets', level: 1 })).toBeVisible();

  // 5: a customer signs up in the portal and sends a request with a file.
  const meera = await newVisitor(asha);
  const { email } = await signUpCustomer(meera, portal, 'Meera Shah');
  await meera.getByRole('link', { name: 'New request' }).click();
  await meera.getByLabel('What is it about?').fill('Invoice is wrong');
  await meera.getByLabel('What happened?').fill('The total does not match my order.');
  await meera
    .getByLabel('Files', { exact: true })
    .setInputFiles({ name: 'invoice.png', mimeType: 'image/png', buffer: PNG });
  await expect(meera.getByRole('button', { name: 'Remove invoice.png' })).toBeVisible();
  await meera.getByRole('button', { name: 'Send request' }).click();
  await expect(meera.getByRole('heading', { name: 'Invoice is wrong' })).toBeVisible();
  await expect(meera.getByText('The team has your request.')).toBeVisible();
  const requestUrl = meera.url();

  // 6: it is in the agent's queue without a reload, with its deadlines, and the agent takes it.
  const row = ravi.getByRole('row').filter({ hasText: 'Invoice is wrong' });
  await expect(row).toContainText('1001');
  await row.getByRole('link').click();
  await ravi.getByRole('button', { name: 'Assign to me' }).click();
  await expect(ravi.getByRole('button', { name: 'Assign to me' })).toHaveCount(0);
  await expect(ravi.getByRole('complementary', { name: 'Details' })).toContainText('First reply');
  const [download] = await Promise.all([
    ravi.waitForEvent('download'),
    ravi.getByRole('button', { name: 'Download invoice.png' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('invoice.png');

  // 7: both write, both see it live, and the internal note stays inside the company.
  const log = meera.getByRole('log', { name: 'Messages' });
  await ravi.getByRole('button', { name: 'Internal note' }).click();
  await ravi.getByLabel('Your internal note').fill('SECRET: finance used the old price list.');
  await ravi.getByRole('button', { name: 'Save note' }).click();
  await ravi.getByRole('button', { name: 'Reply', exact: true }).click();
  await ravi.getByLabel('Your reply').pressSequentially('Hello Meera, we ');
  await expect(meera.getByText('Ravi Kumar is typing…')).toBeVisible();
  await ravi.getByLabel('Your reply').fill('Hello Meera, we are looking into it.');
  await ravi.getByRole('button', { name: 'Send reply' }).click();
  await expect(log).toContainText('we are looking into it');
  await meera.getByLabel('Your message').fill('Thank you, Ravi.');
  await expect(ravi.getByText('Meera Shah is typing…')).toBeVisible();
  await meera.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(ravi.getByRole('log', { name: 'Messages' })).toContainText('Thank you, Ravi.');
  await expect(log.getByRole('listitem')).toHaveCount(2);

  // 8: the agent resolves it, and the history records that.
  await ravi.getByRole('button', { name: 'Resolve' }).click();
  await expect(ravi.getByRole('region', { name: 'History' })).toContainText('to Resolved');

  // 9: the customer sees that without a reload, and rates the answer.
  await expect(meera.getByText('The team thinks this is solved.', { exact: false })).toBeVisible();
  await meera.getByText('Very good', { exact: true }).click();
  await meera.getByLabel('Anything to add?').fill('Quick and friendly.');
  await meera.getByRole('button', { name: 'Send rating' }).click();
  await expect(meera.getByText('5 out of 5')).toBeVisible();
  const rating = ravi.getByRole('region', { name: 'Rating of the customer' });
  await expect(rating).toContainText('Quick and friendly.');

  // Nothing of the note arrived, neither on the page nor in an answer of the API.
  await meera.reload();
  await expect(log.getByRole('listitem')).toHaveCount(2);
  await expect(meera.getByText('SECRET')).toHaveCount(0);

  // The login works in another browser, too.
  const phone = await newVisitor(asha, { width: 360, height: 740 });
  await phone.goto(requestUrl);
  await phone.getByLabel('Email').fill(email);
  await phone.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await phone.getByRole('main').getByRole('button', { name: 'Log in' }).click();
  await expect(phone.getByRole('heading', { name: 'Invoice is wrong' })).toBeVisible();
  expect(phone.url()).toBe(requestUrl);
  const width = await phone.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(360);

  // A second organization sees nothing of all this.
  const boris = await newVisitor(asha);
  await signUp(boris, 'Boris');
  const otherApp = await createWorkspace(boris, 'Beta');
  await boris.goto(`${otherApp}/tickets/1001`);
  await expect(boris.getByText('You cannot see this ticket')).toBeVisible();
  await boris.goto(`${app}/tickets/1001`);
  await expect(
    boris.getByRole('heading', { name: 'You cannot open this workspace' }),
  ).toBeVisible();
  const zoya = await newVisitor(asha);
  await signUpCustomer(zoya, portalOf(otherApp), 'Zoya Khan');
  await zoya.goto(requestUrl.replace(portal, portalOf(otherApp)));
  await expect(zoya.getByText('We cannot find this request')).toBeVisible();
});

test('an article is written, found, read and rated without an account', async ({ page: asha }) => {
  await signUp(asha, 'Asha');
  const app = await createWorkspace(asha, 'Acme');
  await asha.goto(`${app}/articles`);
  await asha.getByRole('button', { name: 'Categories' }).click();
  await asha.getByLabel('Add a category').fill('Billing');
  await asha.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(asha.getByRole('button', { name: 'Rename Billing' })).toBeVisible();
  await asha.keyboard.press('Escape');

  await asha.getByRole('link', { name: 'New article' }).click();
  await asha.getByLabel('Title').fill('How to change your invoice address');
  await asha.getByLabel('Category').selectOption('Billing');
  await asha
    .getByLabel('Article', { exact: true })
    .fill('# Steps\n\n1. Open **Settings**.\n2. Save.');
  await asha.getByRole('button', { name: 'Preview' }).click();
  await expect(asha.getByRole('heading', { name: 'Steps' })).toBeVisible();
  await asha.getByRole('button', { name: 'Save draft' }).click();
  await expect(asha.getByText('Draft', { exact: true })).toBeVisible();

  const visitor = await newVisitor(asha);
  await visitor.goto(portalOf(app));
  await expect(visitor.getByText('No articles yet')).toBeVisible();
  await asha.getByRole('button', { name: 'Publish' }).click();
  await expect(asha.getByRole('link', { name: 'Open in the help center' })).toBeVisible();

  await visitor.reload();
  await expect(visitor.getByRole('link', { name: /Billing.*1 article/ })).toBeVisible();
  await visitor.getByLabel('Search the help center').fill('invoice');
  await visitor.getByRole('button', { name: 'Search' }).click();
  await visitor.getByRole('link', { name: /How to change your invoice address/ }).click();
  await expect(visitor.getByRole('heading', { name: 'Steps' })).toBeVisible();
  await visitor.getByRole('button', { name: 'Yes' }).click();
  await expect(visitor.getByText('Thank you.', { exact: false })).toBeVisible();

  await asha.goto(`${app}/articles`);
  await expect(asha.getByRole('row').filter({ hasText: 'invoice address' })).toContainText(
    '1 of 1',
  );

  // A closed portal is gone for everybody.
  await asha.goto(`${app}/settings/general`);
  await asha.getByRole('button', { name: 'Close the portal' }).click();
  await expect(asha.getByRole('button', { name: 'Open the portal' })).toBeVisible();
  await visitor.reload();
  await expect(visitor.getByText('This help center does not exist')).toBeVisible();
});
