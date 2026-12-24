import { TICKET_ACTIVITY_TYPES } from '@deskora/shared';
import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { actorField, changesField } from '../../tenancy/history-fields';
import { tenantField, tenantGuard } from '../../tenancy/tenant-guard';

/** The history of a ticket. Written once, never changed. */
const ticketActivitySchema = new Schema(
  {
    ...tenantField,
    ticketId: { type: Schema.Types.ObjectId, required: true },
    type: { type: String, enum: TICKET_ACTIVITY_TYPES, required: true },
    actor: actorField,
    changes: changesField,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

ticketActivitySchema.index({ organizationId: 1, ticketId: 1, createdAt: 1, _id: 1 });
ticketActivitySchema.plugin(tenantGuard);

export type TicketActivityDocument = HydratedDocument<
  InferSchemaType<typeof ticketActivitySchema>
> & { createdAt: Date };
export const TicketActivityModel = model(
  'TicketActivity',
  ticketActivitySchema,
  'ticketActivities',
);
