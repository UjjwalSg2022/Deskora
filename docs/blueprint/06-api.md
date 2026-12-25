# 6. API specification

The API is REST over JSON at `/api/v1`. Staff routes and customer portal routes are separate, use different tokens, and return different fields.

## How to read the tables

The Access column states the authentication, the permission and the tenant rule together:

| Access | Authentication | Tenant rule |
| --- | --- | --- |
| Public | None | No tenant data, or only what a one-time token unlocks |
| Cookie | Refresh cookie, `Origin` check and `X-Deskora-Client` header | Session decides |
| User | Staff Bearer token; no workspace needed | Own account only |
| A permission, such as `tickets.read` | Staff Bearer token with an active membership | Organization from the token, plus agent scope where the matrix says Scoped |
| Portal public | None | Organization found by `orgSlug`; public data only |
| Portal cookie | Portal refresh cookie, with the same checks | Session must belong to `orgSlug` |
| Customer | Customer Bearer token | Token organization must match `orgSlug`; own records only |

Field rules such as lengths and formats are in the database tab, and the same Zod schemas enforce them. Unknown body fields are rejected. In the Request column, `?` marks an optional field.

## Conventions

**Success**

```json
{ "data": { "id": "665f...", "number": 1042 } }
```

**List with pages**, for tickets, customers, members and articles:

```json
{ "data": [], "meta": { "page": 1, "limit": 25, "total": 312, "totalPages": 13 } }
```

**List with a cursor**, for messages, activity, notifications and audit logs, where new items keep arriving:

```json
{ "data": [], "meta": { "nextCursor": "b3BhcXVl", "hasMore": true } }
```

**Error**

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some fields need attention.",
    "details": [{ "path": "subject", "message": "Enter at least 3 characters." }],
    "requestId": "req_8f2c"
  }
}
```

- `page` starts at 1. `limit` defaults to 25 and cannot exceed 100. Cursor lists use `cursor` and `limit`.
- `sort` takes one allowed field, with `-` for descending, such as `-updatedAt`.
- Repeated filters are comma-separated: `status=open,pending`.
- Dates are ISO 8601 in UTC. IDs are 24-character strings.
- `PATCH` on a ticket must send the `version` it was read with.
- All API responses send `Cache-Control: private, no-store`. This matters because [Vercel caches forwarded responses](https://vercel.com/docs/routing/rewrites) when their headers allow it.

### Errors any endpoint can return

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | `MALFORMED_REQUEST` | Body is not valid JSON |
| 401 | `UNAUTHENTICATED` | Token missing, expired or revoked. The client refreshes once and retries |
| 403 | `FORBIDDEN` | Permission missing |
| 403 | `WORKSPACE_ACCESS_DENIED` | No active membership in the token’s organization |
| 403 | `WORKSPACE_READ_ONLY` | Organization is suspended |
| 404 | `NOT_FOUND` | Does not exist, or is not visible to the caller |
| 413 | `PAYLOAD_TOO_LARGE` | Body is larger than the route allows (100 KB for JSON) |
| 422 | `VALIDATION_ERROR` | Input breaks a rule; `details` lists the fields |
| 429 | `RATE_LIMITED` | Too many requests; includes `Retry-After` |
| 500 | `INTERNAL_ERROR` | Unexpected failure |
| 503 | `SERVICE_UNAVAILABLE` | MongoDB or Redis is not usable; returned by the readiness check |

The tables below list only additional errors.

### Main response shapes

```text
TicketSummary  id, number, subject, status, priority, category, tags, team, assignee,
               customer { id, name }, unreadCount, sla { policyName, hoursMode, firstResponse, resolution } or null,
               lastMessageAt, createdAt, updatedAt, version
TicketDetail   TicketSummary + description, customer { id, name, email, company },
               channel, attachments, rating, resolvedAt, closedAt, reopenCount,
               allowedTransitions
SlaClock       targetMinutes, state, warnAt, dueAt, metAt, breachedAt, remainingMinutes
Notification   id, type, ticket { id, number, subject }, target, readAt, createdAt
Message        id, ticketId, type, author { kind, id, name }, body, attachments,
               clientMessageId, createdAt
Attachment     id, fileName, mimeType, sizeBytes
Member         id, name, email, role, teams, status, presence, joinedAt
Article        id, title, slug, excerpt, body, category, status, visibility,
               publishedAt, updatedAt, viewCount, helpfulCount, notHelpfulCount

PortalTicket   id, number, subject, description, status, category, agentName,
               unreadCount, attachments, rating, canReply, canRate,
               createdAt, lastMessageAt (not updatedAt, which internal notes also move)
PortalMessage  id, ticketId, author { kind, name }, body, attachments, clientMessageId, createdAt
```

Agents who call the member list get only `id`, `name`, `teams` and `presence`. The portal shapes are built from an allow-list, so a new internal field cannot reach customers by accident.

## Authentication (staff)

| Endpoint | Access | Request | Success | Extra errors |
| --- | --- | --- | --- | --- |
| POST `/auth/register` | Public | `name`, `email`, `password` | 202, same answer if the email exists | None |
| POST `/auth/verify-email` | Public | `token`, `password` | 200, signed in | 400 `TOKEN_INVALID`, 401 `INVALID_CREDENTIALS` |
| POST `/auth/resend-verification` | Public | `email` | 202 | None |
| POST `/auth/login` | Public | `email`, `password` | 200 `accessToken`, `user`, `workspaces`, `activeWorkspaceId` | 401 `INVALID_CREDENTIALS`, 403 `EMAIL_NOT_VERIFIED` |
| POST `/auth/refresh` | Cookie | `organizationId?` | 200 `accessToken`, `activeWorkspaceId` | 401 `REFRESH_INVALID`, 401 `REFRESH_REUSED` |
| POST `/auth/logout` | Cookie | None | 204 | None |
| POST `/auth/forgot-password` | Public | `email` | 202, same answer always | None |
| POST `/auth/reset-password` | Public | `token`, `password` | 204; ends all sessions | 400 `TOKEN_INVALID` |
| POST `/auth/switch-workspace` | User | `organizationId` | 200 `accessToken`, `activeWorkspaceId` | 404 if not an active member |
| GET `/auth/me` | User | None | 200 user, workspaces, permissions | None |
| PATCH `/auth/me` | User | `name?`, `timezone?` | 200 user | None |
| POST `/auth/change-password` | User | `currentPassword`, `newPassword` | 204; ends other sessions | 401 `INVALID_CREDENTIALS` |
| GET `/auth/sessions` | User | None | 200 list, current one marked | None |
| DELETE `/auth/sessions/:sessionId` | User | None | 204 | None |
| DELETE `/auth/sessions` | User | None | 204; ends all but the current one | None |

- Passwords are 10 to 128 characters and are checked against a list of common passwords.
- `/auth/me` returns `user`, `workspaces`, `activeWorkspaceId` and `permissions`. Each workspace has the caller’s `role` and `membershipId`. `/auth/verify-email` returns the same as login.
- Login opens the workspace used last, or else the oldest one that is active. `/auth/refresh` with an `organizationId` that is no longer available answers 200 with `activeWorkspaceId: null`, and never picks another workspace.
- Answers with status 202 have the body `{ "data": null }`.
- `/auth/refresh` and `/auth/logout` return 403 `FORBIDDEN` without the right `Origin` and `X-Deskora-Client` headers.
- `EMAIL_NOT_VERIFIED` is returned only after a correct password, so it does not reveal which emails exist.

## Workspaces, members and invitations

For every `/workspaces/:id/...` route, `:id` must equal the organization in the token. Otherwise the answer is 404.

| Endpoint | Access | Request | Success | Extra errors |
| --- | --- | --- | --- | --- |
| POST `/workspaces` | User | `name`, `slug`, `timezone` | 201 workspace; the client then switches to it | 409 `SLUG_TAKEN` |
| GET `/workspaces` | User | None | 200 own workspaces with role | None |
| GET `/workspaces/slug-availability` | User | Query `slug` | 200 `available` | None |
| GET `/workspaces/:id` | `org.read` | None | 200 workspace | None |
| PATCH `/workspaces/:id` | `org.update` | `name?`, `timezone?`, `settings?` | 200 workspace | None |
| PUT `/workspaces/:id/business-hours` | `sla.manage` | `businessHours` | 200; affects future calculations | None |
| DELETE `/workspaces/:id` | `org.delete` | `confirmSlug`, `password` | 202 `purgeAt` | 401 `INVALID_CREDENTIALS` |
| POST `/workspaces/:id/restore` | `org.delete` | None | 200 workspace | 409 `NOT_PENDING_DELETION` |
| POST `/workspaces/:id/transfer-ownership` | `org.transfer` | `membershipId`, `password` | 200; the old owner becomes admin | 401 `INVALID_CREDENTIALS` |
| GET `/workspaces/:id/members` | `members.read` | Query `search?`, `role?`, `teamId?`, `status?`, `page?`, `limit?` | 200 Member list | None |
| PATCH `/workspaces/:id/members/:membershipId` | `members.manage` | `role?`, `teamIds?`, `status?` | 200 Member | 409 `OWNER_PROTECTED`, 409 `CANNOT_CHANGE_SELF`, 409 `AGENT_NEEDS_TEAM` |
| DELETE `/workspaces/:id/members/:membershipId` | `members.manage` | None | 204; their unresolved tickets become unassigned | Same as above |
| POST `/workspaces/:id/leave` | `org.read` | None | 204 | 409 `OWNER_PROTECTED` |
| GET `/workspaces/:id/invitations` | `members.invite` | Query `status?` | 200 list | None |
| POST `/workspaces/:id/invitations` | `members.invite` | `email`, `role`, `teamIds?` | 201 invitation | 409 `ALREADY_MEMBER`, 409 `INVITATION_PENDING` |
| POST `/workspaces/:id/invitations/:invitationId/resend` | `members.invite` | None | 200, with a new link and expiry | 409 `INVITATION_NOT_PENDING` |
| DELETE `/workspaces/:id/invitations/:invitationId` | `members.invite` | None | 204 | 409 `INVITATION_NOT_PENDING` |
| POST `/invitations/preview` | Public | `token` | 200 workspace name, email, role, `accountExists` | 400 `TOKEN_INVALID` |
| POST `/invitations/accept` | Public or User | `token`; new users add `name`, `password` | 200 `accessToken` | 400 `TOKEN_INVALID`, 401 `LOGIN_REQUIRED`, 409 `EMAIL_MISMATCH` |

- Changing, inviting or removing an admin also needs `members.manage_admins`.
- When the invited email already has an account, that person must be signed in to accept.
- Accepting returns the same body as login, opened in the new workspace. New people also get the refresh cookie.
- The member list leaves out removed members unless `status=removed` is asked for.
- An ID in a body that is not in this workspace returns 422, whether or not it exists elsewhere.
- An admin who becomes an agent and has no team is put in the default team.
- One-time tokens are sent in the body, so they do not end up in server logs.

## Teams, categories and tags

| Endpoint | Access | Request | Success | Extra errors |
| --- | --- | --- | --- | --- |
| GET `/teams` | `teams.read` | Query `includeArchived?` | 200 teams with member counts | None |
| POST `/teams` | `teams.manage` | `name`, `description?`, `membershipIds?`, `leadMembershipId?` | 201 team | 409 `NAME_TAKEN`, 409 `LEAD_NOT_IN_TEAM` |
| GET `/teams/:id` | `teams.read` | None | 200 team with members | None |
| PATCH `/teams/:id` | `teams.manage` | `name?`, `description?`, `leadMembershipId?` | 200 team | 409 `NAME_TAKEN`, 409 `LEAD_NOT_IN_TEAM` |
| PUT `/teams/:id/members` | `teams.manage` | `membershipIds` | 200 team | 409 `AGENT_NEEDS_TEAM` |
| POST `/teams/:id/archive` | `teams.manage` | `moveTicketsToTeamId` | 200 team | 409 `DEFAULT_TEAM`, 409 `AGENT_NEEDS_TEAM` |
| GET `/categories` | `taxonomy.read` | Query `includeArchived?` | 200 list | None |
| POST `/categories` | `taxonomy.manage` | `name`, `defaultTeamId?`, `visibleInPortal?`; `slaPolicyId?` | 201 category | 409 `NAME_TAKEN` |
| PATCH `/categories/:id` | `taxonomy.manage` | Any of the above, `archived?` | 200 category | 409 `NAME_TAKEN` |
| GET `/tags` | `taxonomy.read` | Query `search?` | 200 list | None |
| POST `/tags` | `taxonomy.manage` | `name`, `color` | 201 tag | 409 `NAME_TAKEN` |
| PATCH `/tags/:id` | `taxonomy.manage` | `name?`, `color?` | 200 tag | 409 `NAME_TAKEN` |
| DELETE `/tags/:id` | `taxonomy.manage` | None | 204; removed from tickets in the background | None |

## Customers

| Endpoint | Access | Request | Success | Extra errors |
| --- | --- | --- | --- | --- |
| GET `/customers` | `customers.read` | Query `search?`, `status?`, `page?`, `limit?`, `sort?` | 200 list | None |
| POST `/customers` | `customers.write` | `name`, `email`, `phone?`, `company?` | 201 customer | 409 `EMAIL_TAKEN` |
| GET `/customers/:id` | `customers.read` | None | 200 customer with ticket counts | None |
| PATCH `/customers/:id` | `customers.write` | `name?`, `phone?`, `company?` | 200 customer | None |
| POST `/customers/:id/block` | `customers.block` | `reason?` | 200; ends portal sessions | None |
| POST `/customers/:id/unblock` | `customers.block` | None | 200 customer | None |
| DELETE `/customers/:id` | `customers.delete` | None | 204; personal data anonymised | None |

Staff cannot change a customer’s email, because that would hand the account to another inbox. Search matches the start of a name or email.

## Tickets

| Endpoint | Access | Request | Success | Extra errors |
| --- | --- | --- | --- | --- |
| GET `/tickets` | `tickets.read` | Filters below | 200 TicketSummary list | None |
| GET `/tickets/counts` | `tickets.read` | None | 200 counts for mine, unassigned and overdue (unresolved only) and each status | None |
| POST `/tickets` | `tickets.create` | `subject`, `description`, `customerId` or `customer { name, email }`, `categoryId?`, `tagIds?`, `priority?`, `assignedTeamId?`, `assignedAgentId?`, `attachmentIds?` | 201 TicketDetail | 409 `INVALID_ASSIGNEE`, 409 `CUSTOMER_BLOCKED`, 409 `ATTACHMENT_INVALID` |
| GET `/tickets/:id` | `tickets.read` | None | 200 TicketDetail | None |
| PATCH `/tickets/:id` | `tickets.update` | `version`, `subject?`, `description?`, `categoryId?`, `tagIds?`, `priority?` | 200 TicketDetail | 409 `VERSION_CONFLICT`, 409 `TICKET_CLOSED` |
| PATCH `/tickets/:id/assign` | `tickets.assign` | `version`, `assignedTeamId?`, `assignedAgentId?` (null unassigns) | 200 TicketDetail | 409 `VERSION_CONFLICT`, 409 `INVALID_ASSIGNEE`, 409 `TICKET_CLOSED` |
| PATCH `/tickets/:id/status` | `tickets.change_status` | `version`, `status` | 200 TicketDetail | 409 `VERSION_CONFLICT`, 409 `INVALID_TRANSITION`, 409 `ASSIGNEE_REQUIRED` |
| POST `/tickets/bulk` | `tickets.bulk` | `ticketIds` (1 to 100), `action` | 200 result per ticket | Reported per ticket |
| DELETE `/tickets/:id` | `tickets.delete` | None | 204; can be restored for 30 days | None |
| POST `/tickets/:id/restore` | `tickets.delete` | None | 200 TicketDetail | 409 `NOT_DELETED` |
| GET `/tickets/:id/activity` | `tickets.read` | `cursor?`, `limit?` | 200 activity list | None |
| POST `/tickets/:id/read` | `messages.read` | None | 204 | None |

**Filters for `GET /tickets`**

| Parameter | Values |
| --- | --- |
| `status`, `priority` | One or more values, separated by commas |
| `assignedAgentId` | Membership ID, `me` or `unassigned` |
| `assignedTeamId`, `categoryId`, `tagId`, `customerId` | IDs |
| `createdFrom`, `createdTo` | Times with an offset, such as `2026-12-24T00:00:00+05:30` |
| `sla` | `due_soon`: past the warning. `breached`: a broken promise that is still open. Both unresolved only |
| `deleted` | `true`; needs `tickets.delete` |
| `q` | 2 to 100 characters; `#1042` finds a number directly |
| `sort` | `updatedAt`, `createdAt`, `priorityRank`; default `-updatedAt`. `dueAt` puts the next deadline first |

**Bulk `action`** is one of `{ type: "assign", assignedTeamId?, assignedAgentId? }`, `{ type: "status", status }`, `{ type: "priority", priority }`, `{ type: "add_tags", tagIds }` or `{ type: "delete" }`. Each ticket is checked like a single request, including the matching single-ticket permission. One failure does not undo the others.

## Conversations and attachments

| Endpoint | Access | Request | Success | Extra errors |
| --- | --- | --- | --- | --- |
| GET `/tickets/:id/messages` | `messages.read` | `cursor?`, `limit?` | 200 Message list, newest first | None |
| POST `/tickets/:id/messages` | `messages.reply` for `public`, `messages.note` for `internal_note` | `type`, `body`, `clientMessageId`, `attachmentIds?` | 201; or 200 with the saved message on a repeat | 409 `TICKET_CLOSED`, 409 `ATTACHMENT_INVALID` |
| POST `/attachments` | `attachments.upload` | Multipart `file` | 201 Attachment | 413 `FILE_TOO_LARGE`, 415 `FILE_TYPE_NOT_ALLOWED` |
| GET `/attachments/:id/download` | `attachments.read` | None | 200 `url`, `expiresAt` | None |
| DELETE `/attachments/:id` | `attachments.upload` | None | 204; only own files not yet linked | 409 `ATTACHMENT_IN_USE` |

## SLA, notifications and audit log

| Endpoint | Access | Request | Success | Extra errors |
| --- | --- | --- | --- | --- |
| GET `/sla-policies` | `sla.read` | None | 200 list | None |
| GET `/sla-policies/:id` | `sla.read` | None | 200 policy | None |
| POST `/sla-policies` | `sla.manage` | `name`, `hoursMode`, `targets`, `escalation` | 201 policy | 409 `NAME_TAKEN` |
| PATCH `/sla-policies/:id` | `sla.manage` | Any of the above | 200; affects new tickets only | 409 `NAME_TAKEN` |
| POST `/sla-policies/:id/make-default` | `sla.manage` | None | 200 policy | None |
| DELETE `/sla-policies/:id` | `sla.manage` | None | 204; archived | 409 `DEFAULT_POLICY` |
| GET `/notifications` | `notifications.self` | `unread?`, `cursor?`, `limit?` | 200 list | None |
| GET `/notifications/unread-count` | `notifications.self` | None | 200 `count` | None |
| PATCH `/notifications/:id/read` | `notifications.self` | None | 200 notification | None |
| POST `/notifications/read-all` | `notifications.self` | None | 204 | None |
| GET `/notification-preferences` | `notifications.self` | None | 200 preferences | None |
| PUT `/notification-preferences` | `notifications.self` | Map of type to `inApp`, `email` | 200 preferences | None |
| GET `/audit-logs` | `audit.read` | `action?`, `actorId?`, `from?`, `to?`, `cursor?`, `limit?` | 200 list | None |

## Knowledge base (staff)

| Endpoint | Access | Request | Success | Extra errors |
| --- | --- | --- | --- | --- |
| GET `/articles` | `articles.read` | `q?`, `status?`, `visibility?`, `categoryId?`, `page?`, `limit?` | 200 list; agents get published only | None |
| GET `/articles/:id` | `articles.read` | None | 200 Article | None |
| POST `/articles` | `articles.manage` | `title`, `body`, `categoryId`, `excerpt?`, `visibility?` | 201 draft | None |
| PATCH `/articles/:id` | `articles.manage` | Any of the above | 200 Article | None |
| POST `/articles/:id/publish` | `articles.manage` | None | 200 Article | None |
| POST `/articles/:id/unpublish` | `articles.manage` | None | 200 Article | None |
| DELETE `/articles/:id` | `articles.manage` | None | 204 | None |
| GET `/articles/:id/comments` | `articles.manage` | `cursor?`, `limit?` | 200 list of comments with a "No", newest first | None |
| GET `/article-categories` | `articles.read` | None | 200 list | None |
| POST `/article-categories` | `articles.manage` | `name`, `order?` | 201 category | 409 `NAME_TAKEN` |
| PATCH `/article-categories/:id` | `articles.manage` | `name?`, `order?` | 200 category | 409 `NAME_TAKEN` |
| DELETE `/article-categories/:id` | `articles.manage` | None | 204 | 409 `CATEGORY_IN_USE` |

## Analytics

All reports take `from`, `to`, and optional `teamId`. The range is at most 366 days and uses the workspace timezone. `tickets` and `csat` also take `interval` (`day`, `week` or `month`).

| Endpoint | Access | Success |
| --- | --- | --- |
| GET `/analytics/overview` | `analytics.org` | Totals by status, median and average response and resolution time, SLA compliance, CSAT, change from the previous period |
| GET `/analytics/tickets` | `analytics.org` | Created and resolved per day, week or month (`interval`), split by priority and category |
| GET `/analytics/agents` | `analytics.org` | Per agent: assigned, resolved, response and resolution time, SLA, CSAT |
| GET `/analytics/teams` | `analytics.team` | The same per team; team leads get only teams they lead, and 403 for another one |
| GET `/analytics/sla` | `analytics.org` | Met and breached, by priority and target |
| GET `/analytics/csat` | `analytics.org` | Score spread, trend and recent comments |
| GET `/analytics/me` | `analytics.self` | Own numbers |

| Metric | Definition |
| --- | --- |
| Total tickets | Created in the range, not deleted |
| Open, pending, resolved | Current status of those tickets; In Progress and Closed are shown separately |
| First response time | Creation to first public staff reply, elapsed time, for tickets created in the range |
| Resolution time | Creation to latest resolution, elapsed time, for tickets resolved in the range |
| SLA compliance | For tickets created in the range: clocks met on time, divided by clocks met or breached |
| CSAT | Ratings of 4 or 5, divided by all ratings in the range |
| Agent credit | The agent assigned when the ticket was last resolved, stored as resolvedAgentId. Created tickets, first replies and SLA count for the agent who has the ticket now |

## Customer portal

Every path starts with `/portal/:orgSlug`. An unknown slug or a disabled portal returns 404.

| Endpoint | Access | Request | Success | Extra errors |
| --- | --- | --- | --- | --- |
| GET `/` | Portal public | None | 200 `name`, `slug` | None |
| POST `/auth/register` | Portal public | `name`, `email` | 202, same answer if the email exists | None |
| POST `/auth/activate` | Portal public | `token`, `password` | 200, signed in | 400 `TOKEN_INVALID` |
| POST `/auth/login` | Portal public | `email`, `password` | 200 `accessToken`, `customer` | 401 `INVALID_CREDENTIALS`, 403 `ACCOUNT_BLOCKED` |
| POST `/auth/refresh` | Portal cookie | None | 200 `accessToken` | 401 `REFRESH_INVALID`, 401 `REFRESH_REUSED` |
| POST `/auth/logout` | Portal cookie | None | 204 | None |
| POST `/auth/forgot-password` | Portal public | `email` | 202, same answer always | None |
| POST `/auth/reset-password` | Portal public | `token`, `password` | 204; ends all sessions | 400 `TOKEN_INVALID` |
| GET `/me` | Customer | None | 200 profile | None |
| PATCH `/me` | Customer | `name?`, `phone?`, `company?`, `emailNotifications?` | 200 profile | None |
| POST `/me/change-password` | Customer | `currentPassword`, `newPassword` | 204; ends other sessions | 401 `INVALID_CREDENTIALS` |
| GET `/categories` | Customer | None | 200 categories visible in the portal | None |
| GET `/tickets` | Customer | `status?`, `page?`, `limit?` | 200 PortalTicket list | None |
| POST `/tickets` | Customer | `subject`, `description`, `categoryId?`, `attachmentIds?` | 201 PortalTicket | 409 `ATTACHMENT_INVALID` |
| GET `/tickets/:id` | Customer | None | 200 PortalTicket | None |
| GET `/tickets/:id/messages` | Customer | `cursor?`, `limit?` | 200 PortalMessage list | None |
| POST `/tickets/:id/messages` | Customer | `body`, `clientMessageId`, `attachmentIds?` | 201; or 200 on a repeat | 409 `TICKET_CLOSED`, 409 `ATTACHMENT_INVALID` |
| POST `/tickets/:id/read` | Customer | None | 204 | None |
| POST `/tickets/:id/rating` | Customer | `score`, `comment?` | 201 rating | 409 `NOT_RESOLVED`, 409 `ALREADY_RATED` |
| POST `/attachments` | Customer | Multipart `file` | 201 Attachment | 413 `FILE_TOO_LARGE`, 415 `FILE_TYPE_NOT_ALLOWED` |
| GET `/attachments/:id/download` | Customer | None | 200 `url`, `expiresAt` | None |
| DELETE `/attachments/:id` | Customer | None | 204; only own files not yet linked | 409 `ATTACHMENT_IN_USE` |
| GET `/notifications` | Customer | `unread?`, `cursor?`, `limit?` | 200 list | None |
| GET `/notifications/unread-count` | Customer | None | 200 `count` | None |
| PATCH `/notifications/:id/read` | Customer | None | 200 notification | None |
| POST `/notifications/read-all` | Customer | None | 204 | None |
| GET `/article-categories` | Portal public | None | 200 categories with public articles | None |
| GET `/articles` | Portal public | `q?`, `category?`, `page?`, `limit?` | 200 list | None |
| GET `/articles/:articleSlug` | Portal public | None | 200 article; adds a view | None |
| POST `/articles/:articleSlug/feedback` | Portal public | `helpful`, `comment?` | 204 | None |

The `type` field is not accepted when a customer posts a message. The server always saves it as `public`.

## Health checks

| Endpoint | Access | Success |
| --- | --- | --- |
| GET `/health/live` | Public | 200 while the process runs |
| GET `/health/ready` | Public | 200 when MongoDB and Redis respond, otherwise 503; no details in the body |

## Rate limits

Counters live in Redis. If Redis is down, normal routes continue, and login and password routes fall back to an in-memory limit.

| Routes | Limit |
| --- | --- |
| Login | 5 failures per account and IP in 15 minutes; a password reset clears it |
| Login, verify email, reset password | 20 failures per IP in 15 minutes, counted together |
| Change password, delete workspace, transfer ownership | 5 failures per person in 15 minutes, counted together |
| Register, forgot password, resend | 5 per IP per hour on each route; 3 per email per hour over all of them |
| Refresh | 30 per session per 15 minutes |
| Authenticated API | 300 per minute per person |
| Everything except health checks | 1,000 per minute per IP, because an office can share one address |
| Posting messages | 30 per minute per person |
| Uploads | 20 per 10 minutes per person |
| New tickets of a customer | 20 per hour |
| Public articles | 120 per minute per IP |
| Invitations and resends | 50 per workspace per day; 5 per invited person in one workspace per day |
| Opening or accepting an invitation | 20 failures per IP in 15 minutes |
| Creating workspaces | 10 per person per day |

Phase 12 adds `/canned-responses`, `/exports` and `/billing`. They are not specified yet, so that they can reflect what the MVP teaches us.
