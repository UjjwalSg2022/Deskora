import { z } from 'zod';

/** Emails are compared and stored trimmed and in lowercase. */
const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address.').max(254, 'Enter a valid email address.'));

const name = z
  .string()
  .trim()
  .min(2, 'Enter at least 2 characters.')
  .max(80, 'Enter at most 80 characters.');

/** The rule for choosing a password. The server also refuses common passwords. */
const newPassword = z
  .string()
  .min(10, 'Use at least 10 characters.')
  .max(128, 'Use at most 128 characters.');

/** For checking an existing password. The limit only stops huge inputs from being hashed. */
const existingPassword = z.string().min(1, 'Enter your password.').max(128, 'Too long.');

const oneTimeToken = z.string().min(1, 'The link is incomplete.').max(200, 'The link is damaged.');

const timezone = z.string().refine(isTimezone, 'Choose a timezone such as Asia/Kolkata.');

/** Accepts IANA names only. Intl alone would also accept offsets such as +05:30. */
function isTimezone(value: string): boolean {
  if (!/^[A-Za-z]/.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const registerSchema = z.strictObject({ name, email, password: newPassword });
export const verifyEmailSchema = z.strictObject({
  token: oneTimeToken,
  password: existingPassword,
});
export const emailOnlySchema = z.strictObject({ email });
export const loginSchema = z.strictObject({ email, password: existingPassword });
export const resetPasswordSchema = z.strictObject({ token: oneTimeToken, password: newPassword });
export const changePasswordSchema = z.strictObject({
  currentPassword: existingPassword,
  newPassword,
});
export const updateProfileSchema = z
  .strictObject({ name: name.optional(), timezone: timezone.optional() })
  .refine((input) => Object.values(input).some((value) => value !== undefined), {
    message: 'Send at least one field to change.',
  });

export type RegisterInput = z.infer<typeof registerSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type EmailOnlyInput = z.infer<typeof emailOnlySchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  timezone: string | null;
}

export interface SignInResult {
  accessToken: string;
  user: UserProfile;
}

export interface RefreshResult {
  accessToken: string;
}

export interface SessionSummary {
  id: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}

/** Refresh and logout use a cookie, so they need this header as proof against forged requests. */
export const CLIENT_HEADER = 'X-Deskora-Client';
