import { INVITABLE_ROLES, INVITATION_STATUSES } from '@deskora/shared';
import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { tenantField, tenantGuard } from '../../tenancy/tenant-guard';

const YEAR_SECONDS = 365 * 24 * 60 * 60;

const invitationSchema = new Schema(
  {
    ...tenantField,
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    role: { type: String, enum: INVITABLE_ROLES, required: true },
    teamIds: { type: [Schema.Types.ObjectId], required: true },
    invitedBy: { type: Schema.Types.ObjectId, required: true },
    tokenHash: { type: String, required: true },
    status: { type: String, enum: INVITATION_STATUSES, required: true, default: 'pending' },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

invitationSchema.index({ tokenHash: 1 }, { unique: true });
invitationSchema.index(
  { organizationId: 1, email: 1 },
  { unique: true, partialFilterExpression: { status: 'pending' } },
);
invitationSchema.index({ organizationId: 1, status: 1, createdAt: 1 });
// Kept for a year after it ran out, then deleted by MongoDB.
invitationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: YEAR_SECONDS });
invitationSchema.plugin(tenantGuard);

export type InvitationDocument = HydratedDocument<InferSchemaType<typeof invitationSchema>> & {
  createdAt: Date;
};
export const InvitationModel = model('Invitation', invitationSchema);
