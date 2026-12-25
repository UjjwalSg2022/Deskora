import { CUSTOMER_NOTIFICATION_TYPES, NOTIFICATION_TYPES, TICKET_STATUSES } from '@deskora/shared';
import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { actorField } from '../../tenancy/history-fields';
import { tenantField, tenantGuard } from '../../tenancy/tenant-guard';

/** One person hears about one event. The name of a customer is never copied into it. */
const notificationSchema = new Schema(
  {
    ...tenantField,
    recipient: actorField,
    type: {
      type: String,
      enum: [...NOTIFICATION_TYPES, ...CUSTOMER_NOTIFICATION_TYPES],
      required: true,
    },
    ticketId: { type: Schema.Types.ObjectId, required: true },
    data: {
      number: { type: Number, required: true },
      subject: { type: String, required: true },
      target: { type: String, enum: ['first_response', 'resolution', null], default: null },
      status: { type: String, enum: [...TICKET_STATUSES, null], default: null },
    },
    // The same event never reaches the same person twice.
    eventKey: { type: String, required: true },
    // False for someone who wants only the email. Then the record is not shown.
    inApp: { type: Boolean, required: true },
    readAt: { type: Date, default: null },
    emailedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

notificationSchema.index({
  organizationId: 1,
  'recipient.kind': 1,
  'recipient.id': 1,
  createdAt: -1,
  _id: -1,
});
notificationSchema.index(
  { organizationId: 1, 'recipient.kind': 1, 'recipient.id': 1, ticketId: 1 },
  { partialFilterExpression: { readAt: null } },
);
notificationSchema.index(
  { organizationId: 1, eventKey: 1, 'recipient.kind': 1, 'recipient.id': 1 },
  { unique: true },
);
notificationSchema.index({ organizationId: 1, ticketId: 1 });
notificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
notificationSchema.plugin(tenantGuard);

export type NotificationDocument = HydratedDocument<InferSchemaType<typeof notificationSchema>> & {
  createdAt: Date;
};
export const NotificationModel = model('Notification', notificationSchema);
