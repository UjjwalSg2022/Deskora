import type { EmailMessage } from '../../config/mailer';

interface Content {
  subject: string;
  before: string;
  link?: { label: string; url: string };
  after: string;
}

// No text here comes from a user. Otherwise a stranger could sign up with someone's email
// and a "name" that is really an advert, and Deskora would deliver it.
function render(to: string, { subject, before, link, after }: Content): EmailMessage {
  const paragraph = (text: string) => `<p style="margin:0 0 16px">${text}</p>`;
  return {
    to,
    subject,
    text: ['Hello,', before, link?.url, after, 'Deskora'].filter(Boolean).join('\n\n'),
    html: [
      '<div style="font:16px/1.5 system-ui,sans-serif;color:#171a21;max-width:480px">',
      paragraph('Hello,'),
      paragraph(before),
      link && paragraph(`<a href="${link.url}" style="color:#5145cd">${link.label}</a>`),
      paragraph(after),
      paragraph('Deskora'),
      '</div>',
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

/** `appUrl` is the address of the web app. */
export function createAuthEmails(appUrl: string) {
  // Browsers never send the part after # to a server, so tokens stay out of access logs.
  const tokenLink = (path: string, token: string) => `${appUrl}${path}#token=${token}`;

  return {
    verifyEmail: (to: string, token: string) =>
      render(to, {
        subject: 'Confirm your email for Deskora',
        before: 'Open this link and enter the password you signed up with to confirm your email.',
        link: { label: 'Confirm my email', url: tokenLink('/verify-email', token) },
        after: 'The link works for 24 hours. If you did not sign up, ignore this email.',
      }),

    accountExists: (to: string) =>
      render(to, {
        subject: 'You already have a Deskora account',
        before:
          'Someone tried to sign up with this email, which already has an account. If it was you, log in or reset your password.',
        link: { label: 'Go to login', url: `${appUrl}/login` },
        after: 'If it was not you, ignore this email. Nothing has changed.',
      }),

    resetPassword: (to: string, token: string) =>
      render(to, {
        subject: 'Reset your Deskora password',
        before: 'Open this link to choose a new password.',
        link: { label: 'Choose a new password', url: tokenLink('/reset-password', token) },
        after: 'The link works for 1 hour. If you did not ask for it, ignore this email.',
      }),

    passwordChanged: (to: string) =>
      render(to, {
        subject: 'Your Deskora password was changed',
        before: 'Your password was just changed, and your other devices were logged out.',
        link: { label: 'Reset my password', url: `${appUrl}/forgot-password` },
        after: 'If this was you, there is nothing to do. If not, reset your password now.',
      }),
  };
}
