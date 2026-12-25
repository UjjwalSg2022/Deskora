/** Writing the help center. What visitors do is in help-center.service.ts. */
import {
  hasPermission,
  type ApiCursorPage,
  type ApiPage,
  type Article,
  type ArticleCategory,
  type ArticleComment,
  type ArticleStatus,
  type ArticleSummary,
  type CreateArticleCategoryInput,
  type CreateArticleInput,
  type ListArticleCommentsQuery,
  type ListArticlesQuery,
  type UpdateArticleCategoryInput,
  type UpdateArticleInput,
} from '@deskora/shared';
import { runInTransaction } from '../../config/database';
import { toId } from '../../tenancy/scoped';
import type { TenantContext, TenantScope } from '../../tenancy/tenant-context';
import { AppError } from '../../utils/app-error';
import { decodeCursor, toCursorPage } from '../../utils/cursor';
import { isDuplicateKey } from '../../utils/mongo-errors';
import { toSlug } from '../../utils/slug';
import * as audit from '../audit-logs/audit-log.service';
import type { ArticleCategoryDocument } from './article-category.model';
import type { ArticleDocument } from './article.model';
import * as repository from './article.repository';

const canManage = (tenant: TenantContext) => hasPermission(tenant, 'articles.manage');
const noArticle = () => new AppError('NOT_FOUND', 'This article does not exist.');
const noCategory = () => new AppError('NOT_FOUND', 'This category does not exist.');

const toCategory = ({ id, name, slug, order }: ArticleCategoryDocument): ArticleCategory => ({
  id,
  name,
  slug,
  order,
});

function toSummary(article: ArticleDocument, categoryNames: Map<string, string>): ArticleSummary {
  const categoryId = article.categoryId.toString();
  return {
    id: article.id,
    title: article.title,
    slug: article.slug,
    excerpt: article.excerpt || null,
    category: { id: categoryId, name: categoryNames.get(categoryId) ?? 'Unknown' },
    status: article.status,
    visibility: article.visibility,
    publishedAt: article.publishedAt?.toISOString() ?? null,
    updatedAt: article.updatedAt.toISOString(),
    viewCount: article.viewCount,
    helpfulCount: article.helpfulCount,
    notHelpfulCount: article.notHelpfulCount,
  };
}

const namesOf = async (tenant: TenantScope) =>
  new Map((await repository.listCategories(tenant)).map(({ id, name }) => [id, name]));

const toArticle = async (tenant: TenantScope, article: ArticleDocument): Promise<Article> => ({
  ...toSummary(article, await namesOf(tenant)),
  body: article.body,
});

/** Agents read what is published, including articles for staff only. Drafts are not ready. */
export async function list(
  tenant: TenantContext,
  { page, limit, ...filter }: ListArticlesQuery,
): Promise<ApiPage<ArticleSummary>> {
  const status = canManage(tenant) ? filter.status : 'published';
  // An agent who asks for drafts gets an empty list, like for anything else that has no match.
  const isHidden = status !== filter.status && filter.status === 'draft';
  const [{ found, total }, names] = await Promise.all([
    isHidden
      ? { found: [], total: 0 }
      : repository.listPage(tenant, { ...filter, status }, { page, limit }),
    namesOf(tenant),
  ]);
  return {
    data: found.map((article) => toSummary(article, names)),
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function get(tenant: TenantContext, id: string): Promise<Article> {
  const article = await repository.findArticle(tenant, id);
  if (!article || (article.status === 'draft' && !canManage(tenant))) throw noArticle();
  return toArticle(tenant, article);
}

/** Adds a number if another article already has this address. */
async function freeSlug(tenant: TenantScope, title: string, exceptId?: string): Promise<string> {
  const slug = toSlug(title, { fallback: 'article' });
  for (let number = 1; ; number += 1) {
    const candidate = number === 1 ? slug : `${slug}-${number}`;
    if (!(await repository.hasSlug(tenant, candidate, exceptId))) return candidate;
  }
}

async function requireCategory(tenant: TenantScope, id: string): Promise<void> {
  if (await repository.claimCategory(tenant, id)) return;
  const details = [{ path: 'categoryId', message: 'Choose a category from the list.' }];
  throw new AppError('VALIDATION_ERROR', 'Choose a category from the list.', details);
}

/** Runs once more if someone took the same address between looking and saving. */
async function withFreeSlug<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await runInTransaction(work);
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    return runInTransaction(work);
  }
}

export async function create(tenant: TenantContext, input: CreateArticleInput): Promise<Article> {
  const author = toId(tenant.membershipId);
  const article = await withFreeSlug(async () => {
    await requireCategory(tenant, input.categoryId);
    return repository.createArticle(tenant, {
      ...input,
      categoryId: toId(input.categoryId),
      slug: await freeSlug(tenant, input.title),
      authorId: author,
      updatedBy: author,
    });
  });
  return toArticle(tenant, article);
}

export async function update(
  tenant: TenantContext,
  id: string,
  { categoryId, ...changes }: UpdateArticleInput,
): Promise<Article> {
  const article = await withFreeSlug(async () => {
    const before = await repository.findArticle(tenant, id);
    if (!before) throw noArticle();
    if (categoryId) await requireCategory(tenant, categoryId);
    const hasNewSlug = changes.title !== undefined && !before.publishedAt;
    const after = await repository.updateArticle(tenant, id, {
      ...changes,
      ...(categoryId && { categoryId: toId(categoryId) }),
      ...(hasNewSlug && { slug: await freeSlug(tenant, changes.title!, id) }),
      updatedBy: toId(tenant.membershipId),
    });
    if (!after) throw noArticle();
    return after;
  });
  return toArticle(tenant, article);
}

const targetOf = ({ id, title }: ArticleDocument) => ({
  type: 'article' as const,
  id: id,
  label: title,
});

/** Doing it twice changes nothing the second time. */
export async function setStatus(
  tenant: TenantContext,
  id: string,
  status: ArticleStatus,
): Promise<Article> {
  const article = await runInTransaction(async () => {
    const before = await repository.findArticle(tenant, id);
    if (!before) throw noArticle();
    if (before.status === status) return before;
    const after = await repository.updateArticle(tenant, id, {
      status,
      ...(status === 'published' && { publishedAt: before.publishedAt ?? new Date() }),
      updatedBy: toId(tenant.membershipId),
    });
    if (!after) throw noArticle();
    const action = status === 'published' ? 'article.published' : 'article.unpublished';
    await audit.record(tenant, { action, target: targetOf(after) });
    return after;
  });
  return toArticle(tenant, article);
}

export const remove = (tenant: TenantContext, id: string): Promise<void> =>
  runInTransaction(async () => {
    const article = await repository.findArticle(tenant, id);
    if (!article || !(await repository.deleteArticle(tenant, id))) throw noArticle();
    await audit.record(tenant, { action: 'article.deleted', target: targetOf(article) });
  });

export async function listComments(
  tenant: TenantContext,
  id: string,
  { cursor, limit }: ListArticleCommentsQuery,
): Promise<ApiCursorPage<ArticleComment>> {
  if (!(await repository.findArticle(tenant, id))) throw noArticle();
  const found = await repository.listComments(tenant, id, {
    ...(cursor && { after: decodeCursor(cursor) }),
    limit: limit + 1,
  });
  const { items, meta } = toCursorPage(found, limit);
  const data = items.map((item) => ({
    id: item.id,
    comment: item.comment ?? '',
    createdAt: item.createdAt.toISOString(),
  }));
  return { data, meta };
}

// --- Categories ---

const categorySlug = (name: string) => toSlug(name, { fallback: 'category', max: 60 });

/** Two names that differ only in signs or accents count as the same. */
async function savingName<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    throw new AppError('NAME_TAKEN', 'This name is already used.');
  }
}

export const listCategories = async (tenant: TenantScope): Promise<ArticleCategory[]> =>
  (await repository.listCategories(tenant)).map(toCategory);

export async function createCategory(
  tenant: TenantContext,
  { name, order }: CreateArticleCategoryInput,
): Promise<ArticleCategory> {
  const last = (await repository.listCategories(tenant)).at(-1);
  const place = order ?? (last ? last.order + 1 : 0);
  const fields = { name, slug: categorySlug(name), order: place };
  return toCategory(await savingName(() => repository.createCategory(tenant, fields)));
}

export async function updateCategory(
  tenant: TenantContext,
  id: string,
  changes: UpdateArticleCategoryInput,
): Promise<ArticleCategory> {
  const slug = changes.name && categorySlug(changes.name);
  const category = await savingName(() =>
    repository.updateCategory(tenant, id, { ...changes, ...(slug && { slug }) }),
  );
  if (!category) throw noCategory();
  return toCategory(category);
}

export const removeCategory = (tenant: TenantContext, id: string): Promise<void> =>
  runInTransaction(async () => {
    const category = await repository.findCategory(tenant, id);
    if (!category) throw noCategory();
    if (await repository.hasArticles(tenant, id)) {
      throw new AppError('CATEGORY_IN_USE', 'Move or delete the articles in this category first.');
    }
    if (!(await repository.deleteCategory(tenant, id))) throw noCategory();
    await audit.record(tenant, {
      action: 'article_category.deleted',
      target: { type: 'article_category', id, label: category.name },
    });
  });
