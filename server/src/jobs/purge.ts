import type { Logger } from 'pino';
import { publish } from '../events/domain-events';
import * as attachments from '../modules/attachments/attachment-records.service';
import * as authTokens from '../modules/auth/auth-token.service';
import * as sessions from '../modules/auth/session.service';
import * as messages from '../modules/conversations/message-records.service';
import * as notifications from '../modules/notifications/notification.service';
import * as organizations from '../modules/organizations/organization.service';
import { purgeDeleted } from '../modules/tickets/ticket-jobs.service';
import type { FileStorage } from '../storage/file-storage';
import { tenantModels } from './tenant-data';

/** Tickets that were deleted 30 days ago, with everything that belongs to them. */
export const purgeTickets = (logger: Logger): Promise<number> =>
  purgeDeleted(
    async (ticket) => {
      await messages.deleteForTicket(ticket, ticket.ticketId);
      // Another job deletes the files, because that cannot be undone if this fails.
      await attachments.giveUpTicket(ticket, ticket.ticketId);
      await notifications.deleteForTicket(ticket, ticket.ticketId);
    },
    (error, ticket) => logger.error({ err: error, ...ticket }, 'A ticket could not be erased'),
  );

/**
 * Workspaces whose 30 days are over. It is too much for one transaction, so the workspace is
 * closed for good first and its own record goes last. A purge that stopped halfway is
 * continued by the next run.
 */
export async function purgeWorkspaces(logger: Logger, storage: FileStorage): Promise<number> {
  const now = new Date();
  let erased = 0;
  for (const organizationId of await organizations.listToPurge(now)) {
    const tenant = { organizationId };
    try {
      if (!(await organizations.startPurge(tenant, now))) continue;
      publish('workspace.access_changed', tenant);
      // Before the records, which are the only place that knows the names of the files.
      await attachments.eraseAll(tenant, storage);
      for (const model of tenantModels()) await model.deleteMany({ organizationId }).exec();
      await sessions.deleteForOrganization(organizationId);
      await authTokens.deleteForOrganization(organizationId);
      await organizations.erase(tenant);
      erased += 1;
      logger.info({ organizationId }, 'A deleted workspace was erased');
    } catch (error) {
      logger.error({ err: error, organizationId }, 'A workspace could not be erased');
    }
  }
  return erased;
}
