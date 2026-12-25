import type { AuditLogEntry } from '@deskora/shared';
import { screen, waitFor } from '@testing-library/react';
import { http } from 'msw';
import { describe, expect, it } from 'vitest';
import { describeChanges, type AuditNames } from '../src/features/audit-log/describe-audit';
import { apiServer } from './api-server';
import { ASHA, idOf, me, ok, openApp, signIn, url } from './support';

const PAGE = '/app/acme/settings/audit-log';
const entry = (changes: Partial<AuditLogEntry> = {}): AuditLogEntry => ({
  id: idOf(301),
  action: 'member.role_changed',
  actor: { id: ASHA.id, name: ASHA.name },
  target: { type: 'membership', id: idOf(12), label: 'Ravi Kumar' },
  changes: [{ field: 'role', from: 'agent', to: 'admin' }],
  ip: '203.0.113.7',
  userAgent: null,
  createdAt: '2026-12-24T08:00:00.000Z',
  ...changes,
});

describe('a change in the audit log', () => {
  const names: AuditNames = {
    person: () => 'Ravi Kumar',
    team: (id) => (id === idOf(21) ? 'Billing' : 'another team'),
    policy: () => 'Standard',
  };
  it.each([
    [{ field: 'role', from: 'agent', to: 'admin' }, 'Role: Agent → Admin'],
    [{ field: 'name', from: null, to: 'Billing' }, 'Name: Billing'],
    [{ field: 'portalEnabled', from: true, to: false }, 'Customer portal: on → off'],
    [
      { field: 'teamIds', from: [], to: [idOf(21), idOf(22)] },
      'Teams: none → Billing, another team',
    ],
    [{ field: 'leadMembershipId', from: null, to: idOf(12) }, 'Team lead: Ravi Kumar'],
    [{ field: 'targets', from: { low: 1 }, to: { low: 2 } }, 'Targets changed'],
    [{ field: 'somethingNew', from: 1, to: 2 }, 'somethingNew: 1 → 2'],
  ])('%j reads as "%s"', (change, text) => {
    expect(describeChanges(entry({ changes: [change] }), names)).toEqual([text]);
  });
});

describe('the audit log', () => {
  it('says who did what, and loads earlier entries', async () => {
    signIn();
    apiServer.use(
      http.get(url('/audit-logs'), ({ request }) =>
        new URL(request.url).searchParams.get('cursor')
          ? ok(
              [entry({ id: idOf(300), action: 'team.created', actor: { id: null, name: null } })],
              { nextCursor: null, hasMore: false },
            )
          : ok([entry()], { nextCursor: 'more', hasMore: true }),
      ),
    );
    const { user } = openApp(PAGE);
    expect(await screen.findByText('Role: Agent → Admin')).toBeVisible();
    expect(screen.getByRole('listitem')).toHaveTextContent(
      'Asha Rao changed the role of Ravi Kumar',
    );
    await user.click(screen.getByRole('button', { name: 'Show earlier entries' }));
    expect(await screen.findByText('A former member')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Show earlier entries' })).not.toBeInTheDocument();
  });

  it('can be filtered, and keeps the filter in the address', async () => {
    signIn();
    const asked: string[] = [];
    apiServer.use(
      http.get(url('/audit-logs'), ({ request }) => {
        asked.push(new URL(request.url).search);
        return ok([], { nextCursor: null, hasMore: false });
      }),
    );
    const { user, router } = openApp(`${PAGE}?actor=mistyped`);
    expect(await screen.findByText('Nothing found')).toBeVisible();
    await user.selectOptions(screen.getByLabelText('What happened'), 'Role changed');
    await waitFor(() =>
      expect(asked).toEqual(['?limit=50', '?action=member.role_changed&limit=50']),
    );
    expect(router.state.location.search).toContain('action=member.role_changed');
  });

  it('is only for owners', async () => {
    signIn(me('admin'));
    openApp(PAGE);
    expect(await screen.findByText('Your role cannot open this page')).toBeVisible();
  });
});
