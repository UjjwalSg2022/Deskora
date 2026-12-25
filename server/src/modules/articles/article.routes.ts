import {
  createArticleCategorySchema,
  createArticleSchema,
  listArticleCommentsSchema,
  listArticlesSchema,
  updateArticleCategorySchema,
  updateArticleSchema,
  type ApiSuccess,
  type Article,
  type ArticleCategory,
  type ArticleStatus,
  type CreateArticleCategoryInput,
  type CreateArticleInput,
  type UpdateArticleCategoryInput,
  type UpdateArticleInput,
} from '@deskora/shared';
import { Router, type RequestHandler } from 'express';
import type { Guards } from '../../middlewares/guards';
import { parseInput, validateBody } from '../../middlewares/validate';
import { tenantOf } from '../../tenancy/tenant-context';
import { pathId } from '../../utils/object-id';
import * as articles from './article.service';

type Params = Record<string, string>;
type Body<T> = RequestHandler<Params, unknown, T>;

const list: RequestHandler = async (req, res) => {
  const query = parseInput(listArticlesSchema, req.query);
  res.json(await articles.list(tenantOf(req), query));
};
const get: RequestHandler<Params> = async (req, res) => {
  const article = await articles.get(tenantOf(req), pathId(req.params.articleId));
  res.json({ data: article } satisfies ApiSuccess<Article>);
};
const create: Body<CreateArticleInput> = async (req, res) => {
  const article = await articles.create(tenantOf(req), req.body);
  res.status(201).json({ data: article } satisfies ApiSuccess<Article>);
};
const update: Body<UpdateArticleInput> = async (req, res) => {
  const article = await articles.update(tenantOf(req), pathId(req.params.articleId), req.body);
  res.json({ data: article } satisfies ApiSuccess<Article>);
};
const setStatus =
  (status: ArticleStatus): RequestHandler<Params> =>
  async (req, res) => {
    const article = await articles.setStatus(tenantOf(req), pathId(req.params.articleId), status);
    res.json({ data: article } satisfies ApiSuccess<Article>);
  };
const remove: RequestHandler<Params> = async (req, res) => {
  await articles.remove(tenantOf(req), pathId(req.params.articleId));
  res.status(204).end();
};

const listComments: RequestHandler<Params> = async (req, res) => {
  const query = parseInput(listArticleCommentsSchema, req.query);
  res.json(await articles.listComments(tenantOf(req), pathId(req.params.articleId), query));
};

/** Mounted at /articles. */
export function articleRoutes({ guards: { inWorkspace } }: { guards: Guards }): Router {
  const router = Router();
  const read = inWorkspace('articles.read');
  const manage = inWorkspace('articles.manage');
  router.get('/', read, list);
  router.get('/:articleId', read, get);
  router.get('/:articleId/comments', manage, listComments);
  // An article can be larger than the 100 KB that other requests may have: see app.ts.
  router.post('/', manage, validateBody(createArticleSchema), create);
  router.patch('/:articleId', manage, validateBody(updateArticleSchema), update);
  router.post('/:articleId/publish', manage, setStatus('published'));
  router.post('/:articleId/unpublish', manage, setStatus('draft'));
  router.delete('/:articleId', manage, remove);
  return router;
}

const listCategories: RequestHandler = async (req, res) => {
  const categories = await articles.listCategories(tenantOf(req));
  res.json({ data: categories } satisfies ApiSuccess<ArticleCategory[]>);
};
const createCategory: Body<CreateArticleCategoryInput> = async (req, res) => {
  const category = await articles.createCategory(tenantOf(req), req.body);
  res.status(201).json({ data: category } satisfies ApiSuccess<ArticleCategory>);
};
const updateCategory: Body<UpdateArticleCategoryInput> = async (req, res) => {
  const id = pathId(req.params.categoryId);
  const category = await articles.updateCategory(tenantOf(req), id, req.body);
  res.json({ data: category } satisfies ApiSuccess<ArticleCategory>);
};
const removeCategory: RequestHandler<Params> = async (req, res) => {
  await articles.removeCategory(tenantOf(req), pathId(req.params.categoryId));
  res.status(204).end();
};

/** Mounted at /article-categories. */
export function articleCategoryRoutes({ guards: { inWorkspace } }: { guards: Guards }): Router {
  const router = Router();
  const manage = inWorkspace('articles.manage');
  router.get('/', inWorkspace('articles.read'), listCategories);
  router.post('/', manage, validateBody(createArticleCategorySchema), createCategory);
  router.patch('/:categoryId', manage, validateBody(updateArticleCategorySchema), updateCategory);
  router.delete('/:categoryId', manage, removeCategory);
  return router;
}
