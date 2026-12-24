import { readFileSync } from 'node:fs';
import { PERMISSIONS, ROLE_PERMISSIONS, ROLES, type Permission } from '@deskora/shared';
import { describe, expect, it } from 'vitest';
import { requirePermission, type TenantContext } from '../src/tenancy/tenant-context';
import { AppError } from '../src/utils/app-error';

const doc = readFileSync(
  new URL('../../docs/blueprint/03-permissions.md', import.meta.url),
  'utf8',
);

/** Rows such as "| `org.read` | Yes | Yes | Scoped |". */
const rows = [...doc.matchAll(/^\| `([\w.]+)`[^|]*\| ([^|]+) \| ([^|]+) \| ([^|]+) \|$/gm)].map(
  ([, name, ...cells]) => ({ name: name as Permission, cells }),
);

const accessOf = (cell: string) => (cell === 'Yes' ? 'full' : cell === 'No' ? 'none' : 'limited');

describe('permission matrix', () => {
  it('has the same permissions as the document', () => {
    expect(rows.map((row) => row.name).sort()).toEqual([...PERMISSIONS].sort());
  });

  const cells = rows.flatMap(({ name, cells: values }) =>
    ROLES.map((role, index) => [name, role, values[index]?.trim() ?? ''] as const),
  );

  it.each(cells)('%s for %s: %s', (permission, role, cell) => {
    expect(ROLE_PERMISSIONS[permission][role]).toBe(accessOf(cell));

    const tenant = { role, adminsCanManageSla: true } as TenantContext;
    const check = () => requirePermission(tenant, permission);
    if (cell === 'No') expect(check).toThrow(AppError);
    else expect(check).not.toThrow();
  });

  it('lets admins manage SLA only while the owner allows it', () => {
    const holder = (role: 'owner' | 'admin') =>
      ({ role, adminsCanManageSla: false }) as TenantContext;
    expect(() => requirePermission(holder('admin'), 'sla.manage')).toThrow(AppError);
    expect(() => requirePermission(holder('owner'), 'sla.manage')).not.toThrow();
  });
});
