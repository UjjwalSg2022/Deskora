import { screen, waitFor } from '@testing-library/react';
import { http } from 'msw';
import { describe, expect, it } from 'vitest';
import { apiServer } from './api-server';
import { ASHA, fail, me, nobodySignedIn, ok, openApp, signIn, tokenFor, url } from './support';

const PASSWORD = 'correct horse battery';

describe('login', () => {
  const logIn = async (user: ReturnType<typeof openApp>['user']) => {
    await user.type(await screen.findByLabelText('Email'), ASHA.email);
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Log in' }));
  };

  it('returns to the page that was asked for, with its filters', async () => {
    nobodySignedIn();
    const { user, path, router } = openApp('/app/acme/tickets?priority=urgent');
    await screen.findByRole('heading', { name: 'Log in' });
    signIn();
    const current = me();
    apiServer.use(
      http.post(url('/auth/login'), () => ok({ ...current, accessToken: tokenFor(ASHA.id) })),
    );
    await logIn(user);
    expect(await screen.findByRole('heading', { name: 'Tickets' })).toBeVisible();
    expect(path()).toBe('/app/acme/tickets');
    expect(router.state.location.search).toBe('?priority=urgent');
  });

  it('checks the fields before it sends anything', async () => {
    nobodySignedIn();
    const { user } = openApp('/login');
    await user.click(await screen.findByRole('button', { name: 'Log in' }));
    await waitFor(() => expect(screen.getByLabelText('Email')).toBeInvalid());
    expect(screen.getByLabelText('Email')).toHaveFocus();
  });

  it('shows a refusal above the form and keeps what was typed', async () => {
    nobodySignedIn();
    apiServer.use(
      http.post(url('/auth/login'), () =>
        fail(401, 'INVALID_CREDENTIALS', 'Email or password is wrong.'),
      ),
    );
    const { user } = openApp('/login');
    await logIn(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is wrong.');
    expect(screen.getByLabelText('Email')).toHaveValue(ASHA.email);
  });

  it('offers a new link when the email is not confirmed yet', async () => {
    nobodySignedIn();
    apiServer.use(http.post(url('/auth/login'), () => fail(403, 'EMAIL_NOT_VERIFIED')));
    const { user } = openApp('/login');
    await logIn(user);
    expect(await screen.findByText('Confirm your email before you log in.')).toBeVisible();
  });
});

describe('sign-up', () => {
  it('shows what the server refuses at the field it belongs to', async () => {
    nobodySignedIn();
    apiServer.use(
      http.post(url('/auth/register'), () =>
        fail(422, 'VALIDATION_ERROR', 'Check the fields.', [
          { path: 'password', message: 'This password is easy to guess.' },
        ]),
      ),
    );
    const { user } = openApp('/register');
    await user.type(await screen.findByLabelText('Your name'), 'Asha Rao');
    await user.type(screen.getByLabelText('Work email'), ASHA.email);
    await user.type(screen.getByLabelText('Password'), 'password1234');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('This password is easy to guess.')).toBeVisible();
    expect(screen.getByLabelText('Password')).toBeInvalid();
  });
});

describe('invitation', () => {
  const invited = (accountExists: boolean, email: string = ASHA.email) =>
    apiServer.use(
      http.post(url('/invitations/preview'), () =>
        ok({ workspaceName: 'Acme', email, role: 'agent', accountExists }),
      ),
    );
  const LINK = '/invite#token=abc';

  it('lets a new person create an account', async () => {
    nobodySignedIn();
    invited(false);
    openApp(LINK);
    expect(await screen.findByRole('heading', { name: 'Join Acme' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Create account and join' })).toBeVisible();
  });

  it('asks someone with an account to log in first', async () => {
    nobodySignedIn();
    invited(true);
    openApp(LINK);
    expect(await screen.findByRole('link', { name: 'Log in' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /join/i })).not.toBeInTheDocument();
  });

  it('does not let another person accept it', async () => {
    signIn();
    invited(true, 'ravi@example.com');
    openApp(LINK);
    expect(await screen.findByText(/You are logged in as asha@example.com/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /Join as/ })).not.toBeInTheDocument();
  });

  it('explains a link that no longer works', async () => {
    nobodySignedIn();
    apiServer.use(http.post(url('/invitations/preview'), () => fail(400, 'TOKEN_INVALID')));
    openApp(LINK);
    expect(
      await screen.findByRole('heading', { name: 'This invitation no longer works' }),
    ).toBeVisible();
  });
});
