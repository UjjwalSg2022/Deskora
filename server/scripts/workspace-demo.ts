/* eslint-disable no-console */
/**
 * Two companies on one Deskora: invites an agent, switches between workspaces and shows that
 * neither company can reach the other. Needs `pnpm services:up` and `pnpm dev`.
 * Run it with `pnpm demo:workspaces`.
 */
import type { SignInResult, TeamDetail, Workspace } from '@deskora/shared';
import { createBrowser, runDemo, tokenFromEmail } from './demo-client';

const id = Date.now();
const password = 'correct horse battery';
const emailOf = (name: string) => `${name}-${id}@example.com`;
type Browser = ReturnType<typeof createBrowser>;

async function signUp(call: Browser, name: string): Promise<void> {
  const email = emailOf(name.toLowerCase());
  await call(`${name} registers`, 'POST', '/auth/register', {
    body: { name, email, password },
    expect: 202,
  });
  const token = await tokenFromEmail(email, 'Confirm your email');
  await call(`${name} confirms the email`, 'POST', '/auth/verify-email', {
    body: { token, password },
    expect: 200,
  });
}

async function openWorkspace(call: Browser, name: string, slug: string): Promise<Workspace> {
  const workspace = await call<Workspace>(`Create the workspace ${name}`, 'POST', '/workspaces', {
    body: { name, slug: `${slug}-${id}`, timezone: 'Asia/Kolkata' },
    expect: 201,
  });
  await call(`Switch to ${name}`, 'POST', '/auth/switch-workspace', {
    body: { organizationId: workspace.id },
    expect: 200,
  });
  return workspace;
}

runDemo(async () => {
  const asha = createBrowser();
  await signUp(asha, 'Asha');
  const acme = await openWorkspace(asha, 'Acme', 'acme');
  const billing = await asha<TeamDetail>('Asha creates a team', 'POST', '/teams', {
    body: { name: 'Billing' },
    expect: 201,
  });

  const ravi = createBrowser();
  await asha('Asha invites Ravi as an agent', 'POST', `/workspaces/${acme.id}/invitations`, {
    body: { email: emailOf('ravi'), role: 'agent', teamIds: [billing.id] },
    expect: 201,
  });
  const token = await tokenFromEmail(emailOf('ravi'), 'Join Acme');
  await ravi<SignInResult>('Ravi accepts with the emailed link', 'POST', '/invitations/accept', {
    body: { token, name: 'Ravi', password },
    expect: 200,
  });
  await ravi('Ravi sees what an agent may do', 'GET', '/auth/me', { expect: 200 });
  await ravi('An agent cannot create teams', 'POST', '/teams', {
    body: { name: 'Mine' },
    expect: 403,
  });

  const meera = createBrowser();
  await signUp(meera, 'Meera');
  const beta = await openWorkspace(meera, 'Beta', 'beta');
  await meera('Meera cannot open Acme', 'GET', `/workspaces/${acme.id}`, { expect: 404 });
  await meera("Meera cannot open Acme's team", 'GET', `/teams/${billing.id}`, { expect: 404 });
  await meera('Meera cannot switch to Acme', 'POST', '/auth/switch-workspace', {
    body: { organizationId: acme.id },
    expect: 404,
  });

  await meera('Meera invites Ravi too', 'POST', `/workspaces/${beta.id}/invitations`, {
    body: { email: emailOf('ravi'), role: 'admin' },
    expect: 201,
  });
  await ravi('Ravi joins Beta while signed in', 'POST', '/invitations/accept', {
    body: { token: await tokenFromEmail(emailOf('ravi'), 'Join Beta') },
    expect: 200,
  });
  await ravi('In Beta, Ravi is an admin and can create teams', 'POST', '/teams', {
    body: { name: 'Mine' },
    expect: 201,
  });

  const members = await meera<{ id: string; name: string }[]>(
    'Meera lists the members of Beta',
    'GET',
    `/workspaces/${beta.id}/members`,
    { expect: 200 },
  );
  const membership = members.find((member) => member.name === 'Ravi');
  await meera('Meera removes Ravi', 'DELETE', `/workspaces/${beta.id}/members/${membership?.id}`, {
    expect: 204,
  });
  await ravi("Ravi's token for Beta stopped working at once", 'GET', '/teams', { expect: 403 });
  await ravi('Ravi goes back to Acme', 'POST', '/auth/switch-workspace', {
    body: { organizationId: acme.id },
    expect: 200,
  });
  await ravi('Acme still works', 'GET', '/teams', { expect: 200 });
  console.log('\nEvery step behaved as expected. The emails are at http://localhost:8025');
});
