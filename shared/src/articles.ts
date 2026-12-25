import { z } from 'zod';
import { cursorLimit, hasChanges, NO_CHANGES, objectId, pageLimit, pageNumber } from './fields';

export const ARTICLE_STATUSES = ['draft', 'published'] as const;
export type ArticleStatus = (typeof ARTICLE_STATUSES)[number];

/** `internal` articles are for staff only. */
export const ARTICLE_VISIBILITIES = ['public', 'internal'] as const;
export type ArticleVisibility = (typeof ARTICLE_VISIBILITIES)[number];

export const MAX_ARTICLE_LENGTH = 50_000;

const title = z
  .string()
  .trim()
  .min(3, 'Enter at least 3 characters.')
  .max(150, 'Enter at most 150 characters.');
/** Markdown. Whoever shows it must not render raw HTML. */
const body = z
  .string()
  .trim()
  .min(1, 'Write the article.')
  .max(MAX_ARTICLE_LENGTH, 'Enter at most 50,000 characters.');
const excerpt = z.string().trim().max(300, 'Enter at most 300 characters.');
const categoryId = z.string().min(1, 'Choose a category.').pipe(objectId);
const visibility = z.enum(ARTICLE_VISIBILITIES);
const q = z.string().trim().min(2, 'Enter at least 2 characters.').max(100);

export const listArticlesSchema = z.strictObject({
  q: q.optional(),
  status: z.enum(ARTICLE_STATUSES).optional(),
  visibility: visibility.optional(),
  categoryId: objectId.optional(),
  page: pageNumber,
  limit: pageLimit,
});
export const createArticleSchema = z.strictObject({
  title,
  body,
  categoryId,
  excerpt: excerpt.optional(),
  visibility: visibility.optional(),
});
export const updateArticleSchema = createArticleSchema.partial().refine(hasChanges, NO_CHANGES);

const categoryName = z
  .string()
  .trim()
  .min(2, 'Enter at least 2 characters.')
  .max(50, 'Enter at most 50 characters.');
const order = z.number().int().min(0).max(1_000);
export const createArticleCategorySchema = z.strictObject({
  name: categoryName,
  /** Without one, the category goes to the end. */
  order: order.optional(),
});
export const updateArticleCategorySchema = createArticleCategorySchema
  .partial()
  .refine(hasChanges, NO_CHANGES);

export const listHelpArticlesSchema = z.strictObject({
  q: q.optional(),
  /** The slug of a category. */
  category: z.string().min(1).max(60).optional(),
  page: pageNumber,
  limit: pageLimit,
});
export const articleFeedbackSchema = z.strictObject({
  helpful: z.boolean(),
  comment: z.string().trim().max(500, 'Enter at most 500 characters.').optional(),
});

export const listArticleCommentsSchema = z.strictObject({
  cursor: z.string().max(200).optional(),
  limit: cursorLimit,
});

export type ListArticlesQuery = z.infer<typeof listArticlesSchema>;
export type CreateArticleInput = z.infer<typeof createArticleSchema>;
export type UpdateArticleInput = z.infer<typeof updateArticleSchema>;
export type CreateArticleCategoryInput = z.infer<typeof createArticleCategorySchema>;
export type UpdateArticleCategoryInput = z.infer<typeof updateArticleCategorySchema>;
export type ListHelpArticlesQuery = z.infer<typeof listHelpArticlesSchema>;
export type ListArticleCommentsQuery = z.infer<typeof listArticleCommentsSchema>;
export type ArticleFeedbackInput = z.infer<typeof articleFeedbackSchema>;

export interface ArticleCategory {
  id: string;
  name: string;
  slug: string;
  order: number;
}

export interface ArticleSummary {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  category: { id: string; name: string };
  status: ArticleStatus;
  visibility: ArticleVisibility;
  /** The first time. It stays when the article becomes a draft again. */
  publishedAt: string | null;
  updatedAt: string;
  viewCount: number;
  helpfulCount: number;
  notHelpfulCount: number;
}
export interface Article extends ArticleSummary {
  body: string;
}

/** What a reader missed in an article that did not help. Nobody learns who wrote it. */
export interface ArticleComment {
  id: string;
  comment: string;
  createdAt: string;
}

/** What anybody sees in the help center. */
export interface HelpCategory {
  name: string;
  slug: string;
  articleCount: number;
}
export interface HelpArticleSummary {
  title: string;
  slug: string;
  excerpt: string | null;
  category: { name: string; slug: string };
  updatedAt: string;
}
export interface HelpArticle extends HelpArticleSummary {
  body: string;
}
