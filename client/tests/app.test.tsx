import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Provider } from 'react-redux';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { routes } from '../src/app/routes';
import { createStore } from '../src/app/store';
import { ErrorPage } from '../src/components/shared/ErrorPage';
import { apiServer } from './api-server';

const READY_URL = '*/api/v1/health/ready';
const ready = http.get(READY_URL, () => HttpResponse.json({ data: { status: 'ok' } }));
const notReady = http.get(READY_URL, () =>
  HttpResponse.json(
    { error: { code: 'SERVICE_UNAVAILABLE', message: 'Not ready', requestId: 'req_1' } },
    { status: 503 },
  ),
);

function renderAt(path: string, routeList: RouteObject[] = routes) {
  const router = createMemoryRouter(routeList, { initialEntries: [path] });
  render(
    <Provider store={createStore()}>
      <RouterProvider router={router} />
    </Provider>,
  );
}

describe('start page', () => {
  it('shows a loading state, then that the system is ready', async () => {
    apiServer.use(ready);
    renderAt('/');
    expect(screen.getByRole('status')).toHaveTextContent('Checking');
    expect(await screen.findByText('API, database and Redis are ready')).toBeVisible();
  });

  it('shows a failure and recovers with "Check again"', async () => {
    apiServer.use(notReady);
    renderAt('/');
    expect(await screen.findByText('The API is not ready')).toBeVisible();

    apiServer.use(ready);
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(await screen.findByText('API, database and Redis are ready')).toBeVisible();
  });

  it('shows a failure when the API cannot be reached', async () => {
    apiServer.use(http.get(READY_URL, () => HttpResponse.error()));
    renderAt('/');
    expect(await screen.findByText('The API is not ready')).toBeVisible();
  });
});

describe('routing', () => {
  it('shows a not-found page with a way back', async () => {
    apiServer.use(ready);
    renderAt('/missing');
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await userEvent.click(screen.getByRole('link', { name: 'Go to the start page' }));
    expect(screen.getByRole('heading', { name: 'Deskora' })).toBeVisible();
  });

  it('shows the error page when a page crashes', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Broken = () => {
      throw new Error('render failed');
    };
    renderAt('/', [{ path: '/', Component: Broken, ErrorBoundary: ErrorPage }]);
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeVisible();
    expect(screen.queryByText(/render failed/)).not.toBeInTheDocument();
  });
});
