import type { SlaTarget, TicketActivity, TicketPriority, TicketStatus } from '@deskora/shared';
import { PRIORITY_LABELS, STATUS_LABELS } from '../../utils/labels';
import { PROMISE_LABELS } from '../sla/ticket-clocks';

/** Turns the IDs in the history into names. */
export interface Names {
  person: (id: string) => string;
  team: (id: string) => string;
  category: (id: string) => string;
  tag: (id: string) => string;
}

const status = (value: unknown) => STATUS_LABELS[value as TicketStatus] ?? 'another status';
const priority = (value: unknown) => PRIORITY_LABELS[value as TicketPriority] ?? 'another priority';
const promise = (value: unknown) =>
  (PROMISE_LABELS[value as SlaTarget] ?? 'A promise').toLowerCase();
const ids = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];

/** What happened, as the end of a sentence that starts with a name. */
export function describeActivity({ type, changes }: TicketActivity, names: Names): string {
  const change = (field: string) => changes.find((item) => item.field === field);
  const agent = change('assignedAgentId');
  const team = change('assignedTeamId');
  const agentText =
    agent && (agent.to ? `assigned it to ${names.person(agent.to as string)}` : 'unassigned it');
  // An assignment can move the status back to Open, and reopening can change the team.
  const statusText = change('status') && `the status became ${status(change('status')?.to)}`;

  switch (type) {
    case 'created':
      return 'created the ticket';
    case 'status_changed':
      return `changed the status from ${status(change('status')?.from)} to ${status(change('status')?.to)}`;
    case 'reopened':
      return 'reopened the ticket';
    case 'assigned':
      return [agentText, statusText].filter(Boolean).join(', and ');
    case 'transferred': {
      const move = `moved it to the team ${names.team(team?.to as string)}`;
      return [move, agentText, statusText].filter(Boolean).join(', and ');
    }
    case 'priority_changed':
      return `changed the priority from ${priority(change('priority')?.from)} to ${priority(change('priority')?.to)}`;
    case 'category_changed': {
      const to = change('categoryId')?.to;
      return to ? `set the category to ${names.category(to as string)}` : 'removed the category';
    }
    case 'tags_changed': {
      const before = ids(change('tagIds')?.from);
      const after = ids(change('tagIds')?.to);
      const added = after.filter((id) => !before.includes(id)).map(names.tag);
      const removed = before.filter((id) => !after.includes(id)).map(names.tag);
      return [
        added.length > 0 && `added the tag ${added.join(', ')}`,
        removed.length > 0 && `removed the tag ${removed.join(', ')}`,
      ]
        .filter(Boolean)
        .join(' and ');
    }
    case 'details_edited': {
      const subject = change('subject');
      const parts = [
        subject && `changed the subject to "${subject.to as string}"`,
        change('description') && 'edited the description',
      ];
      return parts.filter(Boolean).join(' and ');
    }
    case 'rated':
      return `rated the answer ${String(change('score')?.to)} out of 5`;
    case 'deleted':
      return 'deleted the ticket';
    case 'restored':
      return 'restored the ticket';
    case 'sla_warned':
      return `warned that the ${promise(change('target')?.to)} is due soon`;
    case 'sla_breached':
      return `noted that the ${promise(change('target')?.to)} is overdue`;
    case 'escalated':
      return `raised the priority from ${priority(change('priority')?.from)} to ${priority(change('priority')?.to)}, because a deadline was missed`;
  }
}
