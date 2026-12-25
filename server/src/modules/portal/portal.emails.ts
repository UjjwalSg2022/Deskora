import type { PortalContext } from '../../tenancy/portal-context';
import { renderEmail as render } from '../../utils/email-template';

// The only text from a person is the name of the workspace, which cannot hold a web address.
// The name that someone typed in the sign-up form never appears: see auth.emails.ts.

export function createPortalEmails(appUrl: string) {
  const pageOf = ({ slug }: PortalContext, path: string) => `${appUrl}/portal/${slug}${path}`;
  // Browsers never send the part after # to a server, so tokens stay out of access logs.
  const tokenLink = (portal: PortalContext, path: string, token: string) =>
    `${pageOf(portal, path)}#token=${token}`;

  return {
    activate: (portal: PortalContext, to: string, token: string) =>
      render(to, {
        subject: `Finish your account at ${portal.name}`,
        before: `Open this link to choose a password for your support account at ${portal.name}.`,
        link: { label: 'Choose a password', url: tokenLink(portal, '/activate', token) },
        after: 'The link works for 24 hours. If you did not ask for it, ignore this email.',
      }),

    accountExists: (portal: PortalContext, to: string) =>
      render(to, {
        subject: `You already have an account at ${portal.name}`,
        before: `Someone tried to sign up for support at ${portal.name} with this email, which already has an account. If it was you, log in or choose a new password.`,
        link: { label: 'Go to login', url: pageOf(portal, '/login') },
        after: 'If it was not you, ignore this email. Nothing has changed.',
      }),

    resetPassword: (portal: PortalContext, to: string, token: string) =>
      render(to, {
        subject: `Choose a new password for ${portal.name}`,
        before: `Open this link to choose a new password for your support account at ${portal.name}.`,
        link: {
          label: 'Choose a new password',
          url: tokenLink(portal, '/reset-password', token),
        },
        after: 'The link works for 1 hour. If you did not ask for it, ignore this email.',
      }),

    passwordChanged: (portal: PortalContext, to: string) =>
      render(to, {
        subject: `Your password at ${portal.name} was changed`,
        before: `The password of your support account at ${portal.name} was just changed, and your other devices were logged out.`,
        link: { label: 'Choose another password', url: pageOf(portal, '/forgot-password') },
        after: 'If this was you, there is nothing to do. If not, choose another password now.',
      }),
  };
}
