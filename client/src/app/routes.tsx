import type { ComponentType } from 'react';
import { Navigate, type RouteObject } from 'react-router';
import { ErrorPage } from '../components/shared/ErrorPage';
import { NotFoundPage } from '../components/shared/NotFoundPage';
import { Splash } from '../components/shared/states';
import { GuestOnly } from '../features/auth/GuestOnly';
import { RequireSignIn } from '../features/auth/RequireSignIn';
import { SessionGate } from '../features/auth/SessionGate';
import { LandingPage } from '../features/landing/LandingPage';
import { portalRoutes } from './portal-routes';

const page = (Component: ComponentType) => ({ Component });

/**
 * Pages are loaded when someone opens them. So a customer who comes to the portal does not
 * download the staff app, and the login page stays small.
 */
export const routes: RouteObject[] = [
  portalRoutes,
  {
    Component: SessionGate,
    ErrorBoundary: ErrorPage,
    HydrateFallback: Splash,
    children: [
      { path: '/', Component: LandingPage },
      {
        Component: GuestOnly,
        children: [
          {
            path: 'login',
            lazy: async () => page((await import('../features/auth/LoginPage')).LoginPage),
          },
          {
            path: 'register',
            lazy: async () => page((await import('../features/auth/RegisterPage')).RegisterPage),
          },
        ],
      },
      {
        path: 'verify-email',
        lazy: async () => page((await import('../features/auth/VerifyEmailPage')).VerifyEmailPage),
      },
      {
        path: 'forgot-password',
        lazy: async () =>
          page((await import('../features/auth/ForgotPasswordPage')).ForgotPasswordPage),
      },
      {
        path: 'reset-password',
        lazy: async () =>
          page((await import('../features/auth/ResetPasswordPage')).ResetPasswordPage),
      },
      {
        path: 'invite',
        lazy: async () => page((await import('../features/members/InvitePage')).InvitePage),
      },
      {
        Component: RequireSignIn,
        children: [
          {
            path: 'workspaces',
            lazy: async () =>
              page((await import('../features/workspace/WorkspacesPage')).WorkspacesPage),
          },
          {
            path: 'workspaces/new',
            lazy: async () =>
              page((await import('../features/workspace/NewWorkspacePage')).NewWorkspacePage),
          },
          {
            path: 'app',
            lazy: async () => page((await import('../features/workspace/AppHome')).AppHome),
          },
          {
            path: 'app/:orgSlug',
            lazy: async () => page((await import('../layouts/StaffLayout')).StaffLayout),
            children: [
              { index: true, element: <Navigate to="dashboard" replace /> },
              {
                path: 'dashboard',
                lazy: async () =>
                  page((await import('../features/dashboard/DashboardPage')).DashboardPage),
              },
              {
                path: 'tickets',
                lazy: async () =>
                  page((await import('../features/tickets/TicketsPage')).TicketsPage),
              },
              {
                path: 'tickets/new',
                lazy: async () =>
                  page((await import('../features/tickets/NewTicketPage')).NewTicketPage),
              },
              {
                path: 'tickets/:number',
                lazy: async () => page((await import('../features/tickets/TicketPage')).TicketPage),
              },
              {
                path: 'customers',
                lazy: async () =>
                  page((await import('../features/customers/CustomersPage')).CustomersPage),
              },
              {
                path: 'customers/:customerId',
                lazy: async () =>
                  page((await import('../features/customers/CustomerPage')).CustomerPage),
              },
              {
                path: 'articles',
                lazy: async () =>
                  page((await import('../features/articles/ArticlesPage')).ArticlesPage),
              },
              {
                path: 'articles/new',
                lazy: async () =>
                  page((await import('../features/articles/ArticleEditorPage')).NewArticlePage),
              },
              {
                path: 'articles/:articleId',
                lazy: async () =>
                  page((await import('../features/articles/ArticlePage')).ArticlePage),
              },
              {
                path: 'articles/:articleId/edit',
                lazy: async () =>
                  page((await import('../features/articles/ArticleEditorPage')).EditArticlePage),
              },
              {
                path: 'notifications',
                lazy: async () =>
                  page(
                    (await import('../features/notifications/NotificationsPage')).NotificationsPage,
                  ),
              },
              {
                path: 'reports',
                lazy: async () => page((await import('../layouts/ReportsLayout')).ReportsLayout),
                children: [
                  {
                    path: 'overview',
                    lazy: async () =>
                      page((await import('../features/reports/OverviewReport')).OverviewReport),
                  },
                  {
                    path: 'tickets',
                    lazy: async () =>
                      page((await import('../features/reports/TicketsReport')).TicketsReport),
                  },
                  {
                    path: 'agents',
                    lazy: async () =>
                      page((await import('../features/reports/AgentsReport')).AgentsReport),
                  },
                  {
                    path: 'teams',
                    lazy: async () =>
                      page((await import('../features/reports/TeamsReport')).TeamsReport),
                  },
                  {
                    path: 'sla',
                    lazy: async () =>
                      page((await import('../features/reports/SlaReport')).SlaReport),
                  },
                  {
                    path: 'satisfaction',
                    lazy: async () =>
                      page(
                        (await import('../features/reports/SatisfactionReport')).SatisfactionReport,
                      ),
                  },
                  { path: '*', element: null },
                ],
              },
              {
                path: 'account',
                lazy: async () =>
                  page((await import('../features/account/AccountPage')).AccountPage),
              },
              {
                path: 'settings',
                lazy: async () => page((await import('../layouts/SettingsLayout')).SettingsLayout),
                children: [
                  {
                    index: true,
                    lazy: async () =>
                      page((await import('../features/workspace/SettingsHome')).SettingsHome),
                  },
                  {
                    path: 'general',
                    lazy: async () =>
                      page(
                        (await import('../features/workspace/GeneralSettingsPage'))
                          .GeneralSettingsPage,
                      ),
                  },
                  {
                    path: 'members',
                    lazy: async () =>
                      page((await import('../features/members/MembersPage')).MembersPage),
                  },
                  {
                    path: 'teams',
                    lazy: async () => page((await import('../features/teams/TeamsPage')).TeamsPage),
                  },
                  {
                    path: 'taxonomy',
                    lazy: async () =>
                      page((await import('../features/taxonomy/TaxonomyPage')).TaxonomyPage),
                  },
                  {
                    path: 'sla',
                    lazy: async () => page((await import('../features/sla/SlaPage')).SlaPage),
                  },
                  {
                    path: 'audit-log',
                    lazy: async () =>
                      page((await import('../features/audit-log/AuditLogPage')).AuditLogPage),
                  },
                ],
              },
              {
                path: '*',
                lazy: async () =>
                  page((await import('../components/shared/PageMissing')).PageMissing),
              },
            ],
          },
        ],
      },
      { path: '*', Component: NotFoundPage },
    ],
  },
];
