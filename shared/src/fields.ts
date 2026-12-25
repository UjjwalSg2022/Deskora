import { z } from 'zod';
import { MAX_FILES } from './attachments';

// Field rules used by more than one schema. This file is not exported from the package.

/** Emails are compared and stored trimmed and in lowercase. */
export const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address.').max(254, 'Enter a valid email address.'));

export const personName = z
  .string()
  .trim()
  .min(2, 'Enter at least 2 characters.')
  .max(80, 'Enter at most 80 characters.');

/** The rule for choosing a password. The server also refuses common passwords. */
export const newPassword = z
  .string()
  .min(10, 'Use at least 10 characters.')
  .max(128, 'Use at most 128 characters.');

/** For checking an existing password. The limit only stops huge inputs from being hashed. */
export const existingPassword = z.string().min(1, 'Enter your password.').max(128, 'Too long.');

export const oneTimeToken = z
  .string()
  .min(1, 'The link is incomplete.')
  .max(200, 'The link is damaged.');

export const timezone = z.string().refine(isTimezone, 'Choose a timezone such as Asia/Kolkata.');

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

/** A day such as 2026-12-24, without a time and a timezone. */
export const calendarDay = z.iso.date('Use a day such as 2026-12-24.');

export const objectId = z.string().regex(/^[0-9a-f]{24}$/, 'This ID is not valid.');

/** IDs without repeats, so services can compare how many were asked for and found. */
export const objectIds = (max: number) =>
  z
    .array(objectId)
    .max(max, `Choose at most ${max}.`)
    .transform((ids) => [...new Set(ids)]);

/** A PATCH body that changes nothing is a mistake in the caller. */
export const hasChanges = (input: object) =>
  Object.values(input).some((value) => value !== undefined);
export const NO_CHANGES = { message: 'Send at least one field to change.' };

/** Query parameters arrive as text. */
export const pageNumber = z.coerce.number().int().min(1).max(10_000).default(1);
export const pageLimit = z.coerce.number().int().min(1).max(100).default(25);
export const cursorLimit = pageLimit;

export const phone = z
  .string()
  .trim()
  .max(20, 'Enter at most 20 characters.')
  .regex(/^\+?[\d\s().-]{5,}$/, 'Enter a phone number such as +91 98765 43210.');
export const company = z
  .string()
  .trim()
  .min(1, 'Enter a company name.')
  .max(80, 'Enter at most 80 characters.');

export const ticketSubject = z
  .string()
  .trim()
  .min(3, 'Enter at least 3 characters.')
  .max(150, 'Enter at most 150 characters.');
export const ticketDescription = z
  .string()
  .trim()
  .min(1, 'Describe the problem.')
  .max(10_000, 'Enter at most 10,000 characters.');

export const attachmentIds = objectIds(MAX_FILES).optional();

/** Query parameters: status=open,pending */
export const commaList = <T extends string>(values: readonly [T, ...T[]]) =>
  z
    .string()
    .transform((text) => [...new Set(text.split(','))])
    .pipe(z.array(z.enum(values)).min(1));
