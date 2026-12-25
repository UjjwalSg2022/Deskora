import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { tenantField, tenantGuard } from '../../tenancy/tenant-guard';

const categorySchema = new Schema(
  {
    ...tenantField,
    name: { type: String, required: true, minlength: 2, maxlength: 50 },
    nameKey: { type: String, required: true },
    defaultTeamId: { type: Schema.Types.ObjectId, default: null },
    // Empty means the default policy.
    slaPolicyId: { type: Schema.Types.ObjectId, default: null },
    visibleInPortal: { type: Boolean, required: true, default: true },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

categorySchema.index(
  { organizationId: 1, nameKey: 1 },
  { unique: true, partialFilterExpression: { archivedAt: null } },
);
categorySchema.plugin(tenantGuard);

export type CategoryDocument = HydratedDocument<InferSchemaType<typeof categorySchema>>;
export const CategoryModel = model('Category', categorySchema);
