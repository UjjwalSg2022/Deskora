/** What Deskora does to tickets by itself, when the time has come. */
import { runInTransaction } from '../../config/database';
import type { TenantScope } from '../../tenancy/tenant-context';
import * as repository from './ticket.repository';
import { addActivity, checkClocks, save, tellCustomer } from './ticket-writer';

const PAGE = 100;
const DAY_MS = 24 * 60 * 60 * 1000;
const DELETED_FOR_MS = 30 * DAY_MS;

export interface DueTicket extends TenantScope {
  ticketId: string;
}
export type OnFailure = (error: unknown, ticket: DueTicket) => void;

/**
 * Handles all tickets that are due, one by one. A ticket that fails is reported and left for
 * the next run, so it never holds up the others.
 */
export async function forEachDue(
  find: (page: { limit: number; except: string[] }) => Promise<DueTicket[]>,
  handle: (ticket: DueTicket) => Promise<void>,
  onFailure: OnFailure,
): Promise<number> {
  const failed: string[] = [];
  let handled = 0;
  for (;;) {
    const page = await find({ limit: PAGE, except: failed });
    for (const ticket of page) {
      try {
        await handle(ticket);
        handled += 1;
      } catch (error) {
        failed.push(ticket.ticketId);
        onFailure(error, ticket);
      }
    }
    if (page.length < PAGE) return handled;
  }
}

/** Records warnings and breaches. Reads each ticket again, because it may have changed. */
export function sweepSla(onFailure: OnFailure): Promise<number> {
  const now = new Date();
  return forEachDue(
    (page) => repository.listSlaDue(now, page),
    (due) =>
      runInTransaction(async () => {
        const [ticket] = await repository.findByIds(due, [due.ticketId]);
        if (ticket) await checkClocks(due, ticket);
      }),
    onFailure,
  );
}

/** Closes tickets that stayed resolved for as long as the workspace asks. */
export function closeResolved(onFailure: OnFailure): Promise<number> {
  const now = new Date();
  return forEachDue(
    (page) => repository.listToClose(now, page),
    (due) =>
      runInTransaction(async () => {
        const [ticket] = await repository.findByIds(due, [due.ticketId]);
        // The customer may have answered a moment ago.
        const isDue = ticket?.status === 'resolved' && !ticket.deletedAt;
        if (!isDue || !ticket.autoCloseAt || ticket.autoCloseAt > now) return;
        const closed = await save(due, ticket, {
          status: 'closed',
          closedAt: new Date(),
          autoCloseAt: null,
        });
        await addActivity(due, { kind: 'system' }, ticket, 'status_changed', [
          { field: 'status', from: 'resolved', to: 'closed' },
        ]);
        tellCustomer(due, closed);
      }),
    onFailure,
  );
}

/** Erases tickets that were deleted 30 days ago. `eraseRelated` runs in the same transaction. */
export function purgeDeleted(
  eraseRelated: (ticket: DueTicket) => Promise<void>,
  onFailure: OnFailure,
): Promise<number> {
  const before = new Date(Date.now() - DELETED_FOR_MS);
  return forEachDue(
    (page) => repository.listDeletedBefore(before, page),
    (due) =>
      runInTransaction(async () => {
        // Does nothing if it was restored a moment ago.
        if (await repository.erase(due, due.ticketId, before)) await eraseRelated(due);
      }),
    onFailure,
  );
}
