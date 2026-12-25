import { z } from 'zod';
import { hasChanges, NO_CHANGES, objectId } from './fields';

/** Names of design tokens, not colour values, so the look can change without the data. */
export const TAG_COLORS = [
  'gray',
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'violet',
] as const;
export type TagColor = (typeof TAG_COLORS)[number];

const categoryName = z
  .string()
  .trim()
  .min(2, 'Enter at least 2 characters.')
  .max(50, 'Enter at most 50 characters.');
const tagName = z.string().trim().min(1, 'Enter a name.').max(30, 'Enter at most 30 characters.');

export const listCategoriesSchema = z.strictObject({
  includeArchived: z.enum(['true', 'false']).default('false'),
});
export const createCategorySchema = z.strictObject({
  name: categoryName,
  defaultTeamId: objectId.optional(),
  /** Without one, tickets get the default policy. */
  slaPolicyId: objectId.optional(),
  visibleInPortal: z.boolean().optional(),
});
export const updateCategorySchema = z
  .strictObject({
    name: categoryName.optional(),
    /** Null sends new tickets to the default team of the workspace. */
    defaultTeamId: objectId.nullable().optional(),
    slaPolicyId: objectId.nullable().optional(),
    visibleInPortal: z.boolean().optional(),
    archived: z.boolean().optional(),
  })
  .refine(hasChanges, NO_CHANGES);

export const listTagsSchema = z.strictObject({
  search: z.string().trim().min(1).max(30).optional(),
});
export const createTagSchema = z.strictObject({ name: tagName, color: z.enum(TAG_COLORS) });
export const updateTagSchema = z
  .strictObject({ name: tagName.optional(), color: z.enum(TAG_COLORS).optional() })
  .refine(hasChanges, NO_CHANGES);

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type CreateTagInput = z.infer<typeof createTagSchema>;
export type UpdateTagInput = z.infer<typeof updateTagSchema>;

export interface CategoryRef {
  id: string;
  name: string;
}

export interface Category extends CategoryRef {
  defaultTeamId: string | null;
  slaPolicyId: string | null;
  visibleInPortal: boolean;
  archivedAt: string | null;
}

export interface Tag {
  id: string;
  name: string;
  color: TagColor;
}
