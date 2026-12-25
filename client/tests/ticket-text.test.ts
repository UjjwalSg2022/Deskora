import { TICKET_ACTIVITY_TYPES, type TicketActivity } from '@deskora/shared';
import { describe, expect, it } from 'vitest';
import { describeActivity, type Names } from '../src/features/tickets/describe-activity';
import {
  hasFilters,
  readFilters,
  toApiParams,
  writeFilters,
} from '../src/features/tickets/ticket-filters';
import { idOf } from './support';

const read = (query: string) => readFilters(new URLSearchParams(query));

describe('filters in the address', () => {
  it('survive a round trip', () => {
    const query = `view=all&q=lamp&status=open%2Cclosed&priority=high&team=${idOf(1)}&from=2026-12-01&sort=createdAt&page=3`;
    expect(writeFilters(read(query)).toString()).toBe(query);
  });

  it('leave a clean address when nothing is chosen', () => {
    expect(writeFilters(read('')).toString()).toBe('');
    expect(hasFilters(read('view=mine&page=2'))).toBe(false);
  });

  it('ignore what makes no sense', () => {
    const odd =
      'view=toString&status=lost&priority=x&agent=1&team=%24ne&from=2026-99-99&sort=bad&page=-4';
    expect(read(odd)).toEqual(read(''));
  });

  it('turn calendar days into the first and last moment of the day here', () => {
    const { createdFrom, createdTo } = toApiParams(read('from=2026-12-01&to=2026-12-01'));
    expect(createdFrom).toBe(new Date(2026, 11, 1).toISOString());
    expect(createdTo).toBe(new Date(2026, 11, 1, 23, 59, 59, 999).toISOString());
  });

  it('show overdue tickets, with the next deadline first', () => {
    expect(toApiParams(read('view=overdue&sort=dueAt'))).toMatchObject({
      sla: 'breached',
      sort: 'dueAt',
    });
  });

  it('do not send a search that is too short', () => {
    expect(toApiParams(read('q=a'))).not.toHaveProperty('q');
    expect(toApiParams(read('q=ab'))).toMatchObject({ q: 'ab' });
  });

  it('cannot move someone out of the "Assigned to me" view', () => {
    expect(toApiParams(read(`view=mine&agent=${idOf(9)}`)).assignedAgentId).toBe('me');
  });
});

describe('history', () => {
  const names: Names = {
    person: () => 'Ravi',
    team: () => 'Billing',
    category: () => 'Refunds',
    tag: (id) => `tag ${id}`,
  };
  const text = (type: TicketActivity['type'], ...changes: [string, unknown, unknown][]) =>
    describeActivity(
      {
        id: '1',
        type,
        actor: { kind: 'staff', id: '1', name: 'Asha' },
        changes: changes.map(([field, from, to]) => ({ field, from, to })),
        createdAt: '2026-12-24T08:00:00.000Z',
      },
      names,
    );

  it.each([
    [text('created'), 'created the ticket'],
    [
      text('status_changed', ['status', 'open', 'in_progress']),
      'changed the status from Open to In progress',
    ],
    [text('assigned', ['assignedAgentId', null, 'x']), 'assigned it to Ravi'],
    [
      text('assigned', ['assignedAgentId', 'x', null], ['status', 'in_progress', 'open']),
      'unassigned it, and the status became Open',
    ],
    [
      text('transferred', ['assignedTeamId', 'a', 'b'], ['assignedAgentId', 'x', null]),
      'moved it to the team Billing, and unassigned it',
    ],
    [
      text('tags_changed', ['tagIds', ['a', 'b'], ['b', 'c']]),
      'added the tag tag c and removed the tag tag a',
    ],
    [
      text('sla_warned', ['target', null, 'first_response']),
      'warned that the first reply is due soon',
    ],
    [text('sla_breached', ['target', null, 'resolution']), 'noted that the resolution is overdue'],
    [
      text('escalated', ['priority', 'medium', 'high']),
      'raised the priority from Medium to High, because a deadline was missed',
    ],
    [text('category_changed', ['categoryId', 'a', null]), 'removed the category'],
  ])('says "%s"', (actual, expected) => {
    expect(actual).toBe(expected);
  });

  it('has words for every kind of event', () => {
    for (const type of TICKET_ACTIVITY_TYPES) {
      expect(() => text(type)).not.toThrow();
    }
  });
});
