import { FILE_TYPES, type FileType } from '@deskora/shared';
import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { actorField } from '../../tenancy/history-fields';
import { tenantField, tenantGuard } from '../../tenancy/tenant-guard';

/** A file that someone uploaded. Its content is in the file storage. */
const attachmentSchema = new Schema(
  {
    ...tenantField,
    // Both are empty until the file is sent. The message stays empty for the description.
    ticketId: { type: Schema.Types.ObjectId, default: null },
    messageId: { type: Schema.Types.ObjectId, default: null },
    uploadedBy: actorField,
    // `internal` belongs to a note, and never reaches the customer.
    visibility: { type: String, enum: ['public', 'internal'], default: null },
    fileName: { type: String, required: true, maxlength: 200 },
    mimeType: {
      type: String,
      enum: Object.keys(FILE_TYPES) as FileType[],
      required: true,
    },
    sizeBytes: { type: Number, required: true },
    storageKey: { type: String, required: true },
    // When a file that belongs to nothing may be deleted. Empty as soon as it is sent.
    expiresAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

attachmentSchema.index({ organizationId: 1, ticketId: 1 });
attachmentSchema.index({ organizationId: 1, messageId: 1 });
attachmentSchema.index(
  { expiresAt: 1 },
  { partialFilterExpression: { expiresAt: { $type: 'date' } } },
);
attachmentSchema.plugin(tenantGuard);

export type AttachmentDocument = HydratedDocument<InferSchemaType<typeof attachmentSchema>>;
export const AttachmentModel = model('Attachment', attachmentSchema);
