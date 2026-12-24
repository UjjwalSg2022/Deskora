import { model, Schema } from 'mongoose';
import { tenantField, tenantGuard } from '../../tenancy/tenant-guard';

/** The last number given out, for each organization. */
const counterSchema = new Schema({
  ...tenantField,
  key: { type: String, enum: ['ticket'], required: true },
  value: { type: Number, required: true },
});

counterSchema.index({ organizationId: 1, key: 1 }, { unique: true });
counterSchema.plugin(tenantGuard);

export const CounterModel = model('Counter', counterSchema);
