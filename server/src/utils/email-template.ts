import type { EmailMessage } from '../config/mailer';

export interface EmailContent {
  subject: string;
  before: string;
  link?: { label: string; url: string };
  after: string;
}

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? '',
  );

/** The one layout for every email, as plain text and as HTML. */
export function renderEmail(to: string, content: EmailContent): EmailMessage {
  const { subject, before, link, after } = content;
  const paragraph = (html: string) => `<p style="margin:0 0 16px">${html}</p>`;
  return {
    to,
    subject,
    text: ['Hello,', before, link?.url, after, 'Deskora'].filter(Boolean).join('\n\n'),
    html: [
      '<div style="font:16px/1.5 system-ui,sans-serif;color:#171a21;max-width:480px">',
      paragraph('Hello,'),
      paragraph(escapeHtml(before)),
      link &&
        paragraph(
          `<a href="${escapeHtml(link.url)}" style="color:#5145cd">${escapeHtml(link.label)}</a>`,
        ),
      paragraph(escapeHtml(after)),
      paragraph('Deskora'),
      '</div>',
    ]
      .filter(Boolean)
      .join('\n'),
  };
}
