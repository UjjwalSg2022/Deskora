import { Schema, type Types } from 'mongoose';
import { toId } from './scoped';
import type { CustomerContext } from './customer-context';
import type { TenantContext } from './tenant-context';

export const ACTOR_KINDS = ['staff', 'customer', 'system'] as const;

/** Who did something. `id` is a membership or a customer, and is empty for the system. */
export interface Actor {
  kind: (typeof ACTOR_KINDS)[number];
  id?: Types.ObjectId | null;
}

export const staffActor = ({ membershipId }: Pick<TenantContext, 'membershipId'>): Actor => ({
  kind: 'staff',
  id: toId(membershipId),
});

export const customerActor = ({ customerId }: Pick<CustomerContext, 'customerId'>): Actor => ({
  kind: 'customer',
  id: toId(customerId),
});

export const actorField = {
  type: new Schema(
    {
      kind: { type: String, enum: ACTOR_KINDS, required: true },
      id: { type: Schema.Types.ObjectId },
    },
    { _id: false, id: false },
  ),
  required: true,
} as const;

/** What changed, in the audit log and in the history of a ticket. */
export const changesField = {
  type: [
    new Schema(
      {
        field: { type: String, required: true },
        from: { type: Schema.Types.Mixed },
        to: { type: Schema.Types.Mixed },
      },
      { _id: false },
    ),
  ],
  default: undefined,
};
