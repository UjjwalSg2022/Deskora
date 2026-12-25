import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { tenantField, tenantGuard } from '../../tenancy/tenant-guard';
import { slaTermsFields } from './sla-terms';

const slaPolicySchema = new Schema(
  {
    ...tenantField,
    name: { type: String, required: true, minlength: 2, maxlength: 60 },
    nameKey: { type: String, required: true },
    isDefault: { type: Boolean, required: true, default: false },
    ...slaTermsFields,
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

slaPolicySchema.index(
  { organizationId: 1, nameKey: 1 },
  { unique: true, partialFilterExpression: { archivedAt: null } },
);
// The database itself refuses a second default.
slaPolicySchema.index(
  { organizationId: 1 },
  { unique: true, partialFilterExpression: { isDefault: true } },
);
slaPolicySchema.plugin(tenantGuard);

export type SlaPolicyDocument = HydratedDocument<InferSchemaType<typeof slaPolicySchema>>;
export const SlaPolicyModel = model('SlaPolicy', slaPolicySchema, 'slaPolicies');
