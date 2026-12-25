import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { tenantField, tenantGuard } from '../../tenancy/tenant-guard';

/** A chapter of the help center. Not a ticket category: those decide who answers. */
const articleCategorySchema = new Schema(
  {
    ...tenantField,
    name: { type: String, required: true, minlength: 2, maxlength: 50 },
    slug: { type: String, required: true },
    order: { type: Number, required: true },
  },
  { timestamps: true },
);

articleCategorySchema.index({ organizationId: 1, slug: 1 }, { unique: true });
articleCategorySchema.plugin(tenantGuard);

export type ArticleCategoryDocument = HydratedDocument<
  InferSchemaType<typeof articleCategorySchema>
>;
export const ArticleCategoryModel = model(
  'ArticleCategory',
  articleCategorySchema,
  'articleCategories',
);
