import { MEMBER_STATUSES, ROLES } from '@deskora/shared';
import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { tenantField, tenantGuard } from '../../tenancy/tenant-guard';

/** A person's role and teams in one organization. Other tenant data points here, not to users. */
const membershipSchema = new Schema(
  {
    ...tenantField,
    userId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    role: { type: String, enum: ROLES, required: true },
    teamIds: { type: [Schema.Types.ObjectId], required: true, default: [] },
    status: { type: String, enum: MEMBER_STATUSES, required: true, default: 'active' },
    // Empty until the person chooses. Then the defaults count.
    notificationPreferences: { type: Schema.Types.Mixed, default: null },
    joinedAt: { type: Date, required: true },
    removedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

membershipSchema.index({ organizationId: 1, userId: 1 }, { unique: true });
membershipSchema.index({ userId: 1, status: 1 });
membershipSchema.index({ organizationId: 1, teamIds: 1, status: 1 });
// The database itself refuses a second owner.
membershipSchema.index(
  { organizationId: 1 },
  { unique: true, partialFilterExpression: { role: 'owner' } },
);
membershipSchema.plugin(tenantGuard);

export type MembershipFields = InferSchemaType<typeof membershipSchema>;
export type MembershipDocument = HydratedDocument<MembershipFields>;
export const MembershipModel = model('Membership', membershipSchema);
