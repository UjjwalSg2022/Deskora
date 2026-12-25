import type { ComponentType } from 'react';
import type { RouteObject } from 'react-router';
import { ErrorPage } from '../components/shared/ErrorPage';
import { Splash } from '../components/shared/states';

const page = (Component: ComponentType) => ({ Component });

/**
 * The portal of one company. It stands next to the staff app, not inside it: it has its own
 * session, and its code is only loaded here.
 */
export const portalRoutes: RouteObject = {
  path: 'portal/:orgSlug',
  ErrorBoundary: ErrorPage,
  HydrateFallback: Splash,
  lazy: async () => page((await import('../layouts/PortalLayout')).PortalLayout),
  children: [
    {
      index: true,
      lazy: async () => page((await import('../features/portal/HelpCenterPage')).HelpCenterPage),
    },
    {
      path: 'articles/:articleSlug',
      lazy: async () => page((await import('../features/portal/HelpArticlePage')).HelpArticlePage),
    },
    {
      lazy: async () => page((await import('../features/portal/PortalGate')).RequireGuest),
      children: [
        {
          path: 'login',
          lazy: async () =>
            page((await import('../features/portal/PortalLoginPage')).PortalLoginPage),
        },
        {
          path: 'register',
          lazy: async () =>
            page((await import('../features/portal/PortalRegisterPage')).PortalRegisterPage),
        },
      ],
    },
    {
      path: 'activate',
      lazy: async () => page((await import('../features/portal/PortalPasswordPage')).ActivatePage),
    },
    {
      path: 'forgot-password',
      lazy: async () =>
        page(
          (await import('../features/portal/PortalForgotPasswordPage')).PortalForgotPasswordPage,
        ),
    },
    {
      path: 'reset-password',
      lazy: async () =>
        page((await import('../features/portal/PortalPasswordPage')).PortalResetPasswordPage),
    },
    {
      lazy: async () => page((await import('../features/portal/PortalGate')).RequireCustomer),
      children: [
        {
          path: 'tickets',
          lazy: async () => page((await import('../features/portal/RequestsPage')).RequestsPage),
        },
        {
          path: 'tickets/new',
          lazy: async () =>
            page((await import('../features/portal/NewRequestPage')).NewRequestPage),
        },
        {
          path: 'tickets/:ticketId',
          lazy: async () => page((await import('../features/portal/RequestPage')).RequestPage),
        },
        {
          path: 'notifications',
          lazy: async () =>
            page(
              (await import('../features/portal/PortalNotificationsPage')).PortalNotificationsPage,
            ),
        },
        {
          path: 'account',
          lazy: async () =>
            page((await import('../features/portal/PortalAccountPage')).PortalAccountPage),
        },
      ],
    },
    {
      path: '*',
      lazy: async () =>
        page((await import('../features/portal/PortalPageMissing')).PortalPageMissing),
    },
  ],
};
