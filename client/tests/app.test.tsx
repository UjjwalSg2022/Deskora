import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { ErrorPage } from '../src/components/shared/ErrorPage';
import { apiServer } from './api-server';
import { nobodySignedIn, openApp, signIn, url } from './support';

describe('start page', () => {
  it('offers sign-up and login to a visitor', async () => {
    nobodySignedIn();
    openApp('/');
    expect(await screen.findByRole('link', { name: 'Create your workspace' })).toHaveAttribute(
      'href',
      '/register',
    );
    expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/login');
  });

  it('leads someone with a session into the app', async () => {
    signIn();
    openApp('/');
    expect(await screen.findByRole('link', { name: 'Open Deskora' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Log in' })).not.toBeInTheDocument();
  });

  it('says that the server cannot be reached, and recovers with "Try again"', async () => {
    apiServer.use(http.post(url('/auth/refresh'), () => HttpResponse.error()));
    const { user } = openApp('/');
    expect(await screen.findByText(/could not be reached/)).toBeVisible();
    nobodySignedIn();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: 'Log in' })).toBeVisible();
  });
});

describe('routing', () => {
  it('shows a not-found page with a way back', async () => {
    nobodySignedIn();
    const { user, path } = openApp('/missing');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeVisible();
    await user.click(screen.getByRole('link', { name: 'Go to the start page' }));
    expect(path()).toBe('/');
  });

  it('shows the error page when a page crashes', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Broken = () => {
      throw new Error('render failed');
    };
    openApp('/', [{ path: '/', Component: Broken, ErrorBoundary: ErrorPage }]);
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeVisible();
    expect(screen.queryByText(/render failed/)).not.toBeInTheDocument();
  });
});
