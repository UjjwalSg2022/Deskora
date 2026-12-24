import { z } from 'zod';
import { email, hasChanges, NO_CHANGES, pageLimit, pageNumber, personName } from './fields';
import type { TicketStatus } from './tickets';

export const CUSTOMER_STATUSES = ['active', 'blocked', 'anonymised'] as const;
export type CustomerStatus = (typeof CUSTOMER_STATUSES)[number];

const phone = z
  .string()
  .trim()
  .max(20, 'Enter at most 20 characters.')
  .regex(/^\+?[\d\s().-]{5,}$/, 'Enter a phone number such as +91 98765 43210.');
const company = z
  .string()
  .trim()
  .min(1, 'Enter a company name.')
  .max(80, 'Enter at most 80 characters.');

export const listCustomersSchema = z.strictObject({
  search: z.string().trim().min(1).max(100).optional(),
  status: z.enum(CUSTOMER_STATUSES).optional(),
  sort: z.enum(['name', '-name', 'createdAt', '-createdAt']).default('-createdAt'),
  page: pageNumber,
  limit: pageLimit,
});
export const createCustomerSchema = z.strictObject({
  name: personName,
  email,
  phone: phone.optional(),
  company: company.optional(),
});
/** The email is missing on purpose: changing it would hand the account to another inbox. */
export const updateCustomerSchema = z
  .strictObject({
    name: personName.optional(),
    /** Null clears the field. */
    phone: phone.nullable().optional(),
    company: company.nullable().optional(),
  })
  .refine(hasChanges, NO_CHANGES);
export const blockCustomerSchema = z
  .strictObject({ reason: z.string().trim().min(1).max(200).optional() })
  .default({});

export type ListCustomersQuery = z.infer<typeof listCustomersSchema>;
export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;
export type BlockCustomerInput = z.infer<typeof blockCustomerSchema>;

export interface Customer {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  company: string | null;
  status: CustomerStatus;
  createdAt: string;
}

export interface CustomerDetail extends Customer {
  /** Only the tickets that the caller may see. */
  ticketCounts: Record<TicketStatus, number>;
}
