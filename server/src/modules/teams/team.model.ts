import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { tenantField, tenantGuard } from '../../tenancy/tenant-guard';

/** Who belongs to a team is stored in memberships.teamIds, because every request reads it. */
const teamSchema = new Schema(
  {
    ...tenantField,
    name: { type: String, required: true, minlength: 2, maxlength: 50 },
    nameKey: { type: String, required: true },
    description: { type: String, maxlength: 200 },
    leadMembershipId: { type: Schema.Types.ObjectId, default: null },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

teamSchema.index(
  { organizationId: 1, nameKey: 1 },
  { unique: true, partialFilterExpression: { archivedAt: null } },
);
teamSchema.plugin(tenantGuard);

export type TeamDocument = HydratedDocument<InferSchemaType<typeof teamSchema>>;
export const TeamModel = model('Team', teamSchema);
