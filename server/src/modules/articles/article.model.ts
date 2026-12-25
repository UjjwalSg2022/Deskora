import { ARTICLE_STATUSES, ARTICLE_VISIBILITIES, MAX_ARTICLE_LENGTH } from '@deskora/shared';
import { model, Schema, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { tenantField, tenantGuard } from '../../tenancy/tenant-guard';

const counter = { type: Number, required: true, default: 0 } as const;

const articleSchema = new Schema(
  {
    ...tenantField,
    title: { type: String, required: true, minlength: 3, maxlength: 150 },
    slug: { type: String, required: true },
    // Markdown. It is stored as written and never rendered here.
    body: { type: String, required: true, maxlength: MAX_ARTICLE_LENGTH },
    excerpt: { type: String, maxlength: 300 },
    categoryId: { type: Schema.Types.ObjectId, required: true },
    status: { type: String, enum: ARTICLE_STATUSES, required: true, default: 'draft' },
    visibility: { type: String, enum: ARTICLE_VISIBILITIES, required: true, default: 'public' },
    authorId: { type: Schema.Types.ObjectId, required: true },
    updatedBy: { type: Schema.Types.ObjectId, required: true },
    // The first time. From then on the slug stays, because others may link to it.
    publishedAt: { type: Date, default: null },
    viewCount: counter,
    helpfulCount: counter,
    notHelpfulCount: counter,
  },
  { timestamps: true },
);

articleSchema.index({ organizationId: 1, slug: 1 }, { unique: true });
articleSchema.index({ organizationId: 1, status: 1, visibility: 1, categoryId: 1 });
articleSchema.index({ organizationId: 1, categoryId: 1 });
articleSchema.index(
  { organizationId: 1, title: 'text', body: 'text' },
  { weights: { title: 10, body: 1 } },
);
articleSchema.plugin(tenantGuard);

export type ArticleDocument = HydratedDocument<InferSchemaType<typeof articleSchema>> & {
  createdAt: Date;
  updatedAt: Date;
};
export const ArticleModel = model('Article', articleSchema);
