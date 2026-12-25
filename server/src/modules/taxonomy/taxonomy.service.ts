import type {
  Category,
  CreateCategoryInput,
  CreateTagInput,
  Tag,
  UpdateCategoryInput,
  UpdateTagInput,
} from '@deskora/shared';
import { runInTransaction } from '../../config/database';
import type { TenantContext } from '../../tenancy/tenant-context';
import { AppError } from '../../utils/app-error';
import { changesBetween } from '../../utils/changes';
import { isDuplicateKey } from '../../utils/mongo-errors';
import * as audit from '../audit-logs/audit-log.service';
import * as sla from '../sla/sla-records.service';
import * as teams from '../teams/team-records.service';
import * as tickets from '../tickets/ticket-records.service';
import type { CategoryDocument } from './category.model';
import type { TagDocument } from './tag.model';
import * as repository from './taxonomy.repository';

export const toCategory = (category: CategoryDocument): Category => ({
  id: category.id,
  name: category.name,
  defaultTeamId: category.defaultTeamId?.toString() ?? null,
  slaPolicyId: category.slaPolicyId?.toString() ?? null,
  visibleInPortal: category.visibleInPortal,
  archivedAt: category.archivedAt?.toISOString() ?? null,
});

const toTag = (tag: TagDocument): Tag => ({ id: tag.id, name: tag.name, color: tag.color });

/** Saves a change with its audit entry, and explains a name that is already used. */
async function save<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await runInTransaction(work);
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    throw new AppError('NAME_TAKEN', 'This name is already used.');
  }
}

export async function listCategories(
  tenant: TenantContext,
  options: { includeArchived: boolean },
): Promise<Category[]> {
  return (await repository.listCategories(tenant, options)).map(toCategory);
}

export const createCategory = (
  tenant: TenantContext,
  input: CreateCategoryInput,
): Promise<Category> =>
  save(async () => {
    if (input.defaultTeamId)
      await teams.requireTeams(tenant, [input.defaultTeamId], 'defaultTeamId');
    if (input.slaPolicyId) await sla.requirePolicy(tenant, input.slaPolicyId, 'slaPolicyId');
    const category = await repository.createCategory(tenant, input);
    await audit.record(tenant, {
      action: 'category.created',
      target: { type: 'category', id: category.id, label: category.name },
    });
    return toCategory(category);
  });

export const updateCategory = (
  tenant: TenantContext,
  id: string,
  { archived, ...changes }: UpdateCategoryInput,
): Promise<Category> =>
  save(async () => {
    const before = await repository.findCategory(tenant, id);
    if (!before) throw new AppError('NOT_FOUND', 'This category does not exist.');
    if (changes.defaultTeamId) {
      await teams.requireTeams(tenant, [changes.defaultTeamId], 'defaultTeamId');
    }
    if (changes.slaPolicyId) await sla.requirePolicy(tenant, changes.slaPolicyId, 'slaPolicyId');
    const isArchived = before.archivedAt !== null;
    const after = await repository.updateCategory(tenant, id, {
      ...changes,
      ...(archived !== undefined &&
        archived !== isArchived && { archivedAt: archived ? new Date() : null }),
    });
    if (!after) throw new AppError('NOT_FOUND', 'This category does not exist.');
    await audit.record(tenant, {
      action: 'category.updated',
      target: { type: 'category', id, label: after.name },
      changes: changesBetween({ ...toCategory(before) }, { ...toCategory(after) }),
    });
    return toCategory(after);
  });

export async function listTags(tenant: TenantContext, search?: string): Promise<Tag[]> {
  return (await repository.listTags(tenant, search)).map(toTag);
}

export const createTag = (tenant: TenantContext, input: CreateTagInput): Promise<Tag> =>
  save(async () => {
    const tag = await repository.createTag(tenant, input);
    await audit.record(tenant, {
      action: 'tag.created',
      target: { type: 'tag', id: tag.id, label: tag.name },
    });
    return toTag(tag);
  });

export const updateTag = (
  tenant: TenantContext,
  id: string,
  changes: UpdateTagInput,
): Promise<Tag> =>
  save(async () => {
    const before = await repository.findTag(tenant, id);
    const after = before && (await repository.updateTag(tenant, id, changes));
    if (!after) throw new AppError('NOT_FOUND', 'This tag does not exist.');
    await audit.record(tenant, {
      action: 'tag.updated',
      target: { type: 'tag', id, label: after.name },
      changes: changesBetween({ ...toTag(before) }, { ...toTag(after) }),
    });
    return toTag(after);
  });

/** Returns the work that takes the tag off its tickets, which can run after the answer. */
export async function deleteTag(tenant: TenantContext, id: string): Promise<() => Promise<void>> {
  await runInTransaction(async () => {
    const tag = await repository.findTag(tenant, id);
    if (!tag || !(await repository.deleteTag(tenant, id))) {
      throw new AppError('NOT_FOUND', 'This tag does not exist.');
    }
    await audit.record(tenant, {
      action: 'tag.deleted',
      target: { type: 'tag', id, label: tag.name },
    });
  });
  return () => tickets.removeTag(tenant, id);
}
