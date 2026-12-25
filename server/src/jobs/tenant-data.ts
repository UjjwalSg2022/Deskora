/**
 * Loads every collection that belongs to a workspace, so that tenantModels() is complete in
 * any process. A test fails if a new one is missing here.
 */
import '../modules/articles/article-category.model';
import '../modules/articles/article-feedback.model';
import '../modules/articles/article.model';
import '../modules/attachments/attachment.model';
import '../modules/audit-logs/audit-log.model';
import '../modules/conversations/message.model';
import '../modules/conversations/ticket-read.model';
import '../modules/customers/customer.model';
import '../modules/invitations/invitation.model';
import '../modules/memberships/membership.model';
import '../modules/notifications/notification.model';
import '../modules/sla/sla-policy.model';
import '../modules/taxonomy/category.model';
import '../modules/taxonomy/tag.model';
import '../modules/teams/team.model';
import '../modules/tickets/counter.model';
import '../modules/tickets/ticket-activity.model';
import '../modules/tickets/ticket-rating.model';
import '../modules/tickets/ticket.model';

export { tenantModels } from '../tenancy/tenant-guard';
