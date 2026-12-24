import { TAG_COLORS } from '@deskora/shared';
import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { tenantField, tenantGuard } from '../../tenancy/tenant-guard';

const tagSchema = new Schema(
  {
    ...tenantField,
    name: { type: String, required: true, minlength: 1, maxlength: 30 },
    nameKey: { type: String, required: true },
    color: { type: String, enum: TAG_COLORS, required: true },
  },
  { timestamps: true },
);

tagSchema.index({ organizationId: 1, nameKey: 1 }, { unique: true });
tagSchema.plugin(tenantGuard);

export type TagDocument = HydratedDocument<InferSchemaType<typeof tagSchema>>;
export const TagModel = model('Tag', tagSchema);
