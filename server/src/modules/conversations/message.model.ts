import { MAX_FILES, MAX_MESSAGE_LENGTH, MESSAGE_TYPES } from '@deskora/shared';
import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { actorField } from '../../tenancy/history-fields';
import { tenantField, tenantGuard } from '../../tenancy/tenant-guard';

/** Written once, never changed. */
const messageSchema = new Schema({
  ...tenantField,
  ticketId: { type: Schema.Types.ObjectId, required: true },
  type: { type: String, enum: MESSAGE_TYPES, required: true },
  author: actorField,
  body: { type: String, required: true, maxlength: MAX_MESSAGE_LENGTH },
  clientMessageId: { type: String, required: true },
  attachmentIds: {
    type: [Schema.Types.ObjectId],
    default: [],
    validate: (ids: unknown[]) => ids.length <= MAX_FILES,
  },
  // Set by the service, so that it is the same moment as on the ticket.
  createdAt: { type: Date, required: true, immutable: true },
});

messageSchema.index({ organizationId: 1, ticketId: 1, createdAt: 1, _id: 1 });
messageSchema.index({ organizationId: 1, ticketId: 1, type: 1, createdAt: 1 });
// Of two attempts to send the same message, the database accepts only one.
messageSchema.index(
  { organizationId: 1, ticketId: 1, 'author.id': 1, clientMessageId: 1 },
  { unique: true },
);
messageSchema.plugin(tenantGuard);

export type MessageDocument = HydratedDocument<InferSchemaType<typeof messageSchema>>;
export const MessageModel = model('Message', messageSchema);
