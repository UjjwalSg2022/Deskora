import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { tenantField, tenantGuard } from '../../tenancy/tenant-guard';

const articleFeedbackSchema = new Schema(
  {
    ...tenantField,
    articleId: { type: Schema.Types.ObjectId, required: true },
    // A customer, or a random value from the cookie of a visitor.
    voterKey: { type: String, required: true },
    helpful: { type: Boolean, required: true },
    comment: { type: String, maxlength: 500 },
  },
  { timestamps: true },
);

articleFeedbackSchema.index({ organizationId: 1, articleId: 1, voterKey: 1 }, { unique: true });
articleFeedbackSchema.index({ organizationId: 1, articleId: 1, createdAt: 1 });
articleFeedbackSchema.plugin(tenantGuard);

export type ArticleFeedbackDocument = HydratedDocument<
  InferSchemaType<typeof articleFeedbackSchema>
> & { createdAt: Date };
export const ArticleFeedbackModel = model(
  'ArticleFeedback',
  articleFeedbackSchema,
  'articleFeedback',
);
