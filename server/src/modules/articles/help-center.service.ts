/** The help center that everybody can read. Only published, public articles exist here. */
import type {
  ApiPage,
  ArticleFeedbackInput,
  HelpArticle,
  HelpArticleSummary,
  HelpCategory,
  ListHelpArticlesQuery,
} from '@deskora/shared';
import { runInTransaction } from '../../config/database';
import type { TenantScope } from '../../tenancy/tenant-context';
import { AppError } from '../../utils/app-error';
import { isDuplicateKey } from '../../utils/mongo-errors';
import type { ArticleCategoryDocument } from './article-category.model';
import type { ArticleDocument } from './article.model';
import * as repository from './article.repository';

const noArticle = () => new AppError('NOT_FOUND', 'This article does not exist.');

function toHelpSummary(
  { title, slug, excerpt, categoryId, updatedAt }: ArticleDocument,
  categories: ArticleCategoryDocument[],
): HelpArticleSummary {
  const category = categories.find(({ id }) => id === categoryId.toString());
  return {
    title,
    slug,
    excerpt: excerpt || null,
    category: { name: category?.name ?? 'Articles', slug: category?.slug ?? '' },
    updatedAt: updatedAt.toISOString(),
  };
}

/** Categories without a public article are left out, because their names may be internal. */
export async function listCategories(portal: TenantScope): Promise<HelpCategory[]> {
  const [categories, counts] = await Promise.all([
    repository.listCategories(portal),
    repository.countPublic(portal),
  ]);
  return categories.flatMap(({ id, name, slug }) => {
    const articleCount = counts.get(id);
    return articleCount ? [{ name, slug, articleCount }] : [];
  });
}

export async function list(
  portal: TenantScope,
  { q, category: categorySlug, page, limit }: ListHelpArticlesQuery,
): Promise<ApiPage<HelpArticleSummary>> {
  const categories = await repository.listCategories(portal);
  const category = categories.find(({ slug }) => slug === categorySlug);
  const { found, total } =
    categorySlug && !category
      ? { found: [], total: 0 }
      : await repository.listPublicPage(portal, { q, categoryId: category?.id }, { page, limit });
  return {
    data: found.map((article) => toHelpSummary(article, categories)),
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function read(portal: TenantScope, slug: string): Promise<HelpArticle> {
  const article = await repository.readPublic(portal, slug);
  if (!article) throw noArticle();
  const categories = await repository.listCategories(portal);
  return { ...toHelpSummary(article, categories), body: article.body };
}

/** Voting again changes the earlier vote. */
export async function vote(
  portal: TenantScope,
  slug: string,
  voterKey: string,
  input: ArticleFeedbackInput,
): Promise<void> {
  const save = () =>
    runInTransaction(async () => {
      const article = await repository.findPublic(portal, slug);
      if (!article) throw noArticle();
      await repository.vote(portal, article._id, { voterKey, ...input });
    });
  try {
    await save();
  } catch (error) {
    // Two first votes at the same moment. Now one of them is there and can be changed.
    if (!isDuplicateKey(error)) throw error;
    await save();
  }
}
