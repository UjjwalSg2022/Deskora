/** Customer records for the tickets module. The other rules are in customer.service.ts. */
export type { CustomerDocument } from './customer.model';
export { create, findByEmail, findByIds, findPresent } from './customer.repository';
