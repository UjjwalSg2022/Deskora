import { renderEmail } from '../../utils/email-template';

export function createInvitationEmails(appUrl: string) {
  return {
    /**
     * The workspace name is the only text in our emails that a user wrote. It cannot hold
     * a web address, it is escaped, and invitations are limited per day.
     */
    invitation: (to: string, workspaceName: string, token: string) =>
      renderEmail(to, {
        subject: `Join ${workspaceName} on Deskora`,
        before: `You have been invited to join the support team of ${workspaceName} on Deskora.`,
        link: { label: 'See the invitation', url: `${appUrl}/invite#token=${token}` },
        after:
          'The link works for 7 days, and only for this email address. If you did not expect it, ignore this email.',
      }),
  };
}
