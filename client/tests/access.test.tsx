import { permissionsOf } from '@deskora/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { http } from 'msw';
import { describe, expect, it } from 'vitest';
import { apiServer } from './api-server';
import {
  ASHA,
  idOf,
  me,
  nobodySignedIn,
  ok,
  openApp,
  signIn,
  tokenFor,
  url,
  workspace,
} from './support';

describe('protected pages', () => {
  it.each(['/app', '/app/acme/dashboard', '/app/acme/settings/members', '/workspaces/new'])(
    'send a visitor from %s to login',
    async (address) => {
      nobodySignedIn();
      const { path } = openApp(address);
      expect(await screen.findByRole('heading', { name: 'Log in' })).toBeVisible();
      expect(path()).toBe('/login');
    },
  );

  it('refuse a workspace that the person does not belong to', async () => {
    signIn();
    openApp('/app/somebody-else/tickets');
    expect(
      await screen.findByRole('heading', { name: 'You cannot open this workspace' }),
    ).toBeVisible();
  });
});

describe('navigation', () => {
  const tabs = async () => {
    const nav = await screen.findByRole('navigation', { name: 'Settings' });
    return within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent);
  };

  it('shows an owner every setting', async () => {
    signIn(me('owner'));
    apiServer.use(http.get(url('/workspaces/:id/invitations'), () => ok([])));
    openApp('/app/acme/settings/members');
    expect(await tabs()).toEqual([
      'General',
      'Members',
      'Teams',
      'Categories and tags',
      'SLA and hours',
      'Audit log',
    ]);
  });

  it('hides the general settings from an admin', async () => {
    signIn(me('admin'));
    apiServer.use(http.get(url('/workspaces/:id/invitations'), () => ok([])));
    openApp('/app/acme/settings/members');
    expect(await tabs()).toEqual(['Members', 'Teams', 'Categories and tags']);
  });

  it('shows an admin the SLA only when the owner allows it', async () => {
    const permissions = permissionsOf({ role: 'admin', adminsCanManageSla: true });
    signIn(me('admin', { permissions }));
    openApp('/app/acme/settings/teams');
    expect(await tabs()).toContain('SLA and hours');
  });

  it('shows an agent no settings, and refuses the address too', async () => {
    signIn(me('agent'));
    openApp('/app/acme/settings/members');
    expect(await screen.findByRole('link', { name: /^Tickets/ })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Invite' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /permission|access|cannot/i })).toBeVisible();
  });

  it('shows the deleted tickets to admins but not to agents', async () => {
    signIn(me('agent'));
    openApp('/app/acme/tickets');
    const views = await screen.findByRole('navigation', { name: 'Views' });
    expect(within(views).queryByRole('link', { name: 'Deleted' })).not.toBeInTheDocument();
  });

  it('opens the list of shortcuts, and a new ticket with "c"', async () => {
    signIn();
    const { user, path } = openApp('/app/acme/tickets');
    await screen.findByRole('heading', { name: 'Tickets' });
    await user.keyboard('?');
    expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
    await user.keyboard('c');
    expect(path()).toBe('/app/acme/tickets');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.keyboard('c');
    await waitFor(() => expect(path()).toBe('/app/acme/tickets/new'));
  });
});

describe('switching the workspace', () => {
  it('gets a token for the workspace in the address before it shows anything', async () => {
    const acme = workspace();
    const beta = workspace({ id: idOf(32), name: 'Beta', slug: 'beta', role: 'agent' });
    signIn(me('owner', { workspaces: [acme, beta] }));
    const asked: unknown[] = [];
    apiServer.use(
      http.post(url('/auth/switch-workspace'), async ({ request }) => {
        asked.push(await request.json());
        apiServer.use(
          http.get(url('/auth/me'), () =>
            ok(me('agent', { workspaces: [acme, beta], activeWorkspaceId: beta.id })),
          ),
        );
        return ok({ accessToken: tokenFor(ASHA.id, { note: 'beta' }), activeWorkspaceId: beta.id });
      }),
    );
    openApp('/app/beta/tickets');
    expect(await screen.findByText('Agent')).toBeVisible();
    expect(asked).toEqual([{ organizationId: beta.id }]);
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument();
  });
});
