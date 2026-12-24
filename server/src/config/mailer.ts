import { createTransport } from 'nodemailer';
import type { Env } from './env';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Everything that sends email depends on this, never on Nodemailer directly. */
export interface Mailer {
  send(message: EmailMessage): Promise<void>;
}

type MailEnv = Pick<
  Env,
  'NODE_ENV' | 'SMTP_HOST' | 'SMTP_PORT' | 'SMTP_USER' | 'SMTP_PASS' | 'MAIL_FROM'
>;

export function createMailer(env: MailEnv): Mailer {
  const secure = env.SMTP_PORT === 465;
  const transport = createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure,
    // Emails carry one-time links, so production never sends them unencrypted.
    requireTLS: env.NODE_ENV === 'production' && !secure,
    ...(env.SMTP_USER && { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } }),
    connectionTimeout: 5_000,
    greetingTimeout: 5_000,
    socketTimeout: 8_000,
  });

  return {
    async send(message) {
      try {
        await transport.sendMail({ from: env.MAIL_FROM, ...message });
      } catch (error) {
        // Mail server errors often quote the recipient, so only the code reaches the log.
        const code = error instanceof Error && 'code' in error ? String(error.code) : 'UNKNOWN';
        // eslint-disable-next-line preserve-caught-error
        throw new Error(`Email "${message.subject}" could not be sent (${code})`);
      }
    },
  };
}
