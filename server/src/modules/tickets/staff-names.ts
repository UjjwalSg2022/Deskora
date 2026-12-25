import type { PersonRef } from '@deskora/shared';
import type { TenantScope } from '../../tenancy/tenant-context';
import * as memberships from '../memberships/membership.service';
import * as users from '../users/user.service';

/** Names of staff members, also of those who left. */
export async function findStaffNames(
  tenant: TenantScope,
  membershipIds: string[],
): Promise<Map<string, PersonRef>> {
  const found = await memberships.findByIds(tenant, membershipIds);
  const names = await users.findNames(found.map((member) => member.userId.toString()));
  return new Map(
    found.map(({ id, userId }) => [id, { id, name: names.get(userId.toString()) ?? 'Unknown' }]),
  );
}
