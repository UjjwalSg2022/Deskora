/** Categories and tags for other modules. The rules for changing them are in taxonomy.service.ts. */
import type { TenantScope } from '../../tenancy/tenant-context';
import * as repository from './taxonomy.repository';

export {
  clearPolicy,
  findCategories,
  findCategory,
  findTags,
  replaceDefaultTeam,
} from './taxonomy.repository';

/** What a customer can choose from. */
export const listPortalCategories = async (tenant: TenantScope) =>
  (await repository.listCategories(tenant, { includeArchived: false })).filter(
    ({ visibleInPortal }) => visibleInPortal,
  );

const STARTER_CATEGORIES = [
  'General question',
  'Technical problem',
  'Billing',
  'Feature request',
] as const;

export const createStarterCategories = (tenant: TenantScope) =>
  repository.createCategories(tenant, STARTER_CATEGORIES);

/** For workspaces from before categories existed. Categories are archived, never deleted. */
export async function addMissingStarterCategories(tenant: TenantScope): Promise<boolean> {
  const existing = await repository.listCategories(tenant, { includeArchived: true });
  if (existing.length > 0) return false;
  await createStarterCategories(tenant);
  return true;
}
