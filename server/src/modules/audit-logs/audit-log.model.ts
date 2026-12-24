import { model, Schema, type InferSchemaType } from 'mongoose';
import { tenantField, tenantGuard } from '../../tenancy/tenant-guard';

/** Security and administration events. Written once, never changed. */
const auditLogSchema = new Schema(
  {
    ...tenantField,
    actor: {
      type: new Schema(
        {
          kind: { type: String, enum: ['staff', 'customer', 'system'], required: true },
          id: { type: Schema.Types.ObjectId },
        },
        { _id: false, id: false },
      ),
      required: true,
    },
    action: { type: String, required: true },
    target: {
      type: new Schema(
        {
          type: { type: String, required: true },
          id: { type: Schema.Types.ObjectId, required: true },
          label: { type: String, required: true },
        },
        { _id: false, id: false },
      ),
      required: true,
    },
    changes: {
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
    },
    ip: { type: String },
    userAgent: { type: String, maxlength: 300 },
    requestId: { type: String },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

auditLogSchema.index({ organizationId: 1, createdAt: 1 });
auditLogSchema.index({ organizationId: 1, action: 1, createdAt: 1 });
auditLogSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
auditLogSchema.plugin(tenantGuard);

export type AuditLogFields = InferSchemaType<typeof auditLogSchema>;
export const AuditLogModel = model('AuditLog', auditLogSchema, 'auditLogs');
