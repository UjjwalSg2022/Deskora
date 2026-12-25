import type { ArticleStatus, ArticleVisibility } from '@deskora/shared';
import mongoose, { type Types } from 'mongoose';
import { scoped, toId } from '../../tenancy/scoped';
import type { TenantScope } from '../../tenancy/tenant-context';
import { olderThan, type Position } from '../../utils/cursor';
import { ArticleCategoryModel, type ArticleCategoryDocument } from './article-category.model';
import { ArticleFeedbackModel, type ArticleFeedbackDocument } from './article-feedback.model';
import { ArticleModel, type ArticleDocument } from './article.model';

const articles = (tenant: TenantScope) => scoped(ArticleModel, tenant);
const categories = (tenant: TenantScope) => scoped(ArticleCategoryModel, tenant);
const feedback = (tenant: TenantScope) => scoped(ArticleFeedbackModel, tenant);

/** What everybody on the internet may read. */
const PUBLIC = { status: 'published', visibility: 'public' } as const;
/** Reading and voting are not a change of the article, so its date stays. */
const KEEP_DATE = { timestamps: false };

// --- Articles ---

export interface ArticleFilter {
  q?: string;
  status?: ArticleStatus;
  visibility?: ArticleVisibility;
  categoryId?: string;
}

export async function listPage(
  tenant: TenantScope,
  { q, categoryId, status, visibility }: ArticleFilter,
  { page, limit }: { page: number; limit: number },
): Promise<{ found: ArticleDocument[]; total: number }> {
  const filter = () => ({
    ...(status && { status }),
    ...(visibility && { visibility }),
    ...(categoryId && { categoryId: toId(categoryId) }),
    // Whole words in any form: "invoice" finds "invoices", but "inv" finds nothing.
    ...(q && { $text: mongoose.trusted({ $search: q }) }),
  });
  const best = { score: { $meta: 'textScore' } } as const;
  const [found, total] = await Promise.all([
    articles(tenant)
      .find(filter())
      .select('-body')
      .sort(q ? { ...best, _id: 1 } : { updatedAt: -1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .exec() as unknown as Promise<ArticleDocument[]>,
    articles(tenant).count(filter()),
  ]);
  return { found, total };
}

export const listPublicPage = (
  tenant: TenantScope,
  filter: Pick<ArticleFilter, 'q' | 'categoryId'>,
  page: { page: number; limit: number },
) => listPage(tenant, { ...filter, ...PUBLIC }, page);

export const findArticle = (tenant: TenantScope, id: string) =>
  articles(tenant)
    .findOne({ _id: toId(id) })
    .exec() as Promise<ArticleDocument | null>;

/** Adds a view too. Null for a draft, an internal article and one that does not exist. */
export async function readPublic(
  tenant: TenantScope,
  slug: string,
): Promise<ArticleDocument | null> {
  const own = { slug, ...PUBLIC };
  if (!(await articles(tenant).updateMany(own, { $inc: { viewCount: 1 } }, KEEP_DATE))) return null;
  return await articles(tenant).findOne(own).exec();
}

export const findPublic = (tenant: TenantScope, slug: string) =>
  articles(tenant)
    .findOne({ slug, ...PUBLIC })
    .select('_id')
    .exec();

export const hasSlug = async (tenant: TenantScope, slug: string, exceptId?: string) =>
  (await articles(tenant).count({
    slug,
    ...(exceptId && { _id: mongoose.trusted({ $ne: toId(exceptId) }) }),
  })) > 0;

export interface ArticleFields {
  title: string;
  slug: string;
  body: string;
  excerpt?: string;
  categoryId: Types.ObjectId;
  visibility?: ArticleVisibility;
  authorId: Types.ObjectId;
  updatedBy: Types.ObjectId;
}

export const createArticle = (tenant: TenantScope, fields: ArticleFields) =>
  articles(tenant).create(fields) as Promise<ArticleDocument>;

export const updateArticle = (
  tenant: TenantScope,
  id: string,
  changes: Partial<ArticleFields> & { status?: ArticleStatus; publishedAt?: Date | null },
) =>
  articles(tenant).updateOne(
    { _id: toId(id) },
    { $set: changes },
  ) as Promise<ArticleDocument | null>;

export async function deleteArticle(tenant: TenantScope, id: string): Promise<boolean> {
  await feedback(tenant).deleteMany({ articleId: toId(id) });
  return articles(tenant).deleteOne({ _id: toId(id) });
}

// --- Categories ---

export const listCategories = (tenant: TenantScope) =>
  categories(tenant).find({}).sort({ order: 1, name: 1 }).exec() as Promise<
    ArticleCategoryDocument[]
  >;

export const findCategory = (tenant: TenantScope, id: string) =>
  categories(tenant)
    .findOne({ _id: toId(id) })
    .exec() as Promise<ArticleCategoryDocument | null>;

export const createCategory = (
  tenant: TenantScope,
  fields: { name: string; slug: string; order: number },
) => categories(tenant).create(fields) as Promise<ArticleCategoryDocument>;

export const updateCategory = (
  tenant: TenantScope,
  id: string,
  changes: { name?: string; slug?: string; order?: number },
) =>
  categories(tenant).updateOne(
    { _id: toId(id) },
    { $set: changes },
  ) as Promise<ArticleCategoryDocument | null>;

/**
 * Writes to the category inside the transaction that puts an article in it. So the category
 * cannot be deleted at the same moment.
 */
export const claimCategory = (tenant: TenantScope, id: string) =>
  categories(tenant).updateOne({ _id: toId(id) }, { $set: { updatedAt: new Date() } });

export const hasArticles = async (tenant: TenantScope, categoryId: string) =>
  (await articles(tenant).count({ categoryId: toId(categoryId) })) > 0;

export const deleteCategory = (tenant: TenantScope, id: string) =>
  categories(tenant).deleteOne({ _id: toId(id) });

/** How many articles a visitor can read, for each category that has any. */
export async function countPublic(tenant: TenantScope): Promise<Map<string, number>> {
  const counts = await articles(tenant).aggregate<{ _id: Types.ObjectId; count: number }>(PUBLIC, {
    $group: { _id: '$categoryId', count: { $sum: 1 } },
  });
  return new Map(counts.map(({ _id, count }) => [_id.toString(), count]));
}

// --- Feedback ---

/** Saves the vote, or changes an earlier one, and counts it. Call it inside a transaction. */
export async function vote(
  tenant: TenantScope,
  articleId: Types.ObjectId,
  { voterKey, helpful, comment }: { voterKey: string; helpful: boolean; comment?: string },
): Promise<void> {
  const own = { articleId, voterKey };
  const before = await feedback(tenant).findOne(own).exec();
  await feedback(tenant).upsertOne(own, {
    $set: { helpful, ...(comment && { comment }) },
    ...(!comment && { $unset: { comment: 1 } }),
  });
  if (before?.helpful === helpful) return;
  const counted = helpful ? 'helpfulCount' : 'notHelpfulCount';
  const other = helpful ? 'notHelpfulCount' : 'helpfulCount';
  const change = { [counted]: 1, ...(before && { [other]: -1 }) };
  await articles(tenant).updateMany({ _id: articleId }, { $inc: change }, KEEP_DATE);
}

/** What readers missed, newest first. */
export const listComments = (
  tenant: TenantScope,
  articleId: string,
  { after, limit }: { after?: Position; limit: number },
) =>
  feedback(tenant)
    .find({
      articleId: toId(articleId),
      helpful: false,
      comment: mongoose.trusted({ $type: 'string' }),
      ...(after && olderThan(after)),
    })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .exec() as unknown as Promise<ArticleFeedbackDocument[]>;
