import { CUSTOMER_STATUSES } from '@deskora/shared';
import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { tenantField, tenantGuard } from '../../tenancy/tenant-guard';

/** A person who asks one organization for help. Never a staff user. Login comes in Phase 8. */
const customerSchema = new Schema(
  {
    ...tenantField,
    name: { type: String, required: true, minlength: 2, maxlength: 80 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    phone: { type: String, maxlength: 20 },
    company: { type: String, maxlength: 80 },
    status: { type: String, enum: CUSTOMER_STATUSES, required: true, default: 'active' },
    source: { type: String, enum: ['portal', 'staff'], required: true, immutable: true },
  },
  { timestamps: true },
);

customerSchema.index({ organizationId: 1, email: 1 }, { unique: true });
customerSchema.index({ organizationId: 1, createdAt: 1 });
// Sorted like the list, where upper and lower case are equal.
customerSchema.index({ organizationId: 1, name: 1 }, { collation: { locale: 'en', strength: 2 } });
customerSchema.plugin(tenantGuard);

export type CustomerDocument = HydratedDocument<InferSchemaType<typeof customerSchema>> & {
  createdAt: Date;
};
export const CustomerModel = model('Customer', customerSchema);
