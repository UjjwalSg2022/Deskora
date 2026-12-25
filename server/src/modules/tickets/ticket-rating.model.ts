import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { tenantField, tenantGuard } from '../../tenancy/tenant-guard';

/** What a customer thought of the help. Given once and never changed. */
const ticketRatingSchema = new Schema(
  {
    ...tenantField,
    ticketId: { type: Schema.Types.ObjectId, required: true },
    customerId: { type: Schema.Types.ObjectId, required: true },
    // Who held the ticket at that moment, for reports.
    agentId: { type: Schema.Types.ObjectId, default: null },
    teamId: { type: Schema.Types.ObjectId, required: true },
    score: { type: Number, enum: [1, 2, 3, 4, 5] as const, required: true },
    comment: { type: String, maxlength: 1_000 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

ticketRatingSchema.index({ organizationId: 1, ticketId: 1 }, { unique: true });
ticketRatingSchema.index({ organizationId: 1, createdAt: 1 });
ticketRatingSchema.index({ organizationId: 1, agentId: 1, createdAt: 1 });
ticketRatingSchema.plugin(tenantGuard);

export type TicketRatingDocument = HydratedDocument<InferSchemaType<typeof ticketRatingSchema>> & {
  createdAt: Date;
};
export const TicketRatingModel = model('TicketRating', ticketRatingSchema, 'ticketRatings');
