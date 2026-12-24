import {
  createCategorySchema,
  createTagSchema,
  listCategoriesSchema,
  listTagsSchema,
  updateCategorySchema,
  updateTagSchema,
  type ApiSuccess,
  type Category,
  type CreateCategoryInput,
  type CreateTagInput,
  type Tag,
  type UpdateCategoryInput,
  type UpdateTagInput,
} from '@deskora/shared';
import { Router, type RequestHandler } from 'express';
import type { Guards } from '../../middlewares/guards';
import { parseInput, validateBody } from '../../middlewares/validate';
import { tenantOf } from '../../tenancy/tenant-context';
import type { Background } from '../../utils/background';
import { pathId } from '../../utils/object-id';
import * as taxonomy from './taxonomy.service';

type Params = Record<string, string>;
type Body<T> = RequestHandler<Params, unknown, T>;

const listCategories: RequestHandler = async (req, res) => {
  const { includeArchived } = parseInput(listCategoriesSchema, req.query);
  const found = await taxonomy.listCategories(tenantOf(req), {
    includeArchived: includeArchived === 'true',
  });
  res.json({ data: found } satisfies ApiSuccess<Category[]>);
};
const createCategory: Body<CreateCategoryInput> = async (req, res) => {
  const created = await taxonomy.createCategory(tenantOf(req), req.body);
  res.status(201).json({ data: created } satisfies ApiSuccess<Category>);
};
const updateCategory: Body<UpdateCategoryInput> = async (req, res) => {
  const id = pathId(req.params.categoryId);
  const updated = await taxonomy.updateCategory(tenantOf(req), id, req.body);
  res.json({ data: updated } satisfies ApiSuccess<Category>);
};

export function categoryRoutes({ guards: { inWorkspace } }: { guards: Guards }): Router {
  const router = Router();
  const manage = inWorkspace('taxonomy.manage');
  router.get('/', inWorkspace('taxonomy.read'), listCategories);
  router.post('/', manage, validateBody(createCategorySchema), createCategory);
  router.patch('/:categoryId', manage, validateBody(updateCategorySchema), updateCategory);
  return router;
}

const listTags: RequestHandler = async (req, res) => {
  const { search } = parseInput(listTagsSchema, req.query);
  const found = await taxonomy.listTags(tenantOf(req), search);
  res.json({ data: found } satisfies ApiSuccess<Tag[]>);
};
const createTag: Body<CreateTagInput> = async (req, res) => {
  const created = await taxonomy.createTag(tenantOf(req), req.body);
  res.status(201).json({ data: created } satisfies ApiSuccess<Tag>);
};
const updateTag: Body<UpdateTagInput> = async (req, res) => {
  const updated = await taxonomy.updateTag(tenantOf(req), pathId(req.params.tagId), req.body);
  res.json({ data: updated } satisfies ApiSuccess<Tag>);
};

export function tagRoutes(dependencies: { guards: Guards; background: Background }): Router {
  const { inWorkspace } = dependencies.guards;
  const deleteTag: RequestHandler<Params> = async (req, res) => {
    const removeFromTickets = await taxonomy.deleteTag(tenantOf(req), pathId(req.params.tagId));
    // Thousands of tickets can carry the tag. Until this ends, they show it no more anyway.
    dependencies.background.run('remove tag from tickets', removeFromTickets);
    res.status(204).end();
  };

  const router = Router();
  const manage = inWorkspace('taxonomy.manage');
  router.get('/', inWorkspace('taxonomy.read'), listTags);
  router.post('/', manage, validateBody(createTagSchema), createTag);
  router.patch('/:tagId', manage, validateBody(updateTagSchema), updateTag);
  router.delete('/:tagId', manage, deleteTag);
  return router;
}
