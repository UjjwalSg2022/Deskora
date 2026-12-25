# 5. Database design

The model has 24 collections: 4 global and 20 tenant-owned. Every tenant-owned document has a required, immutable `organizationId`, and every index that serves a tenant query starts with it.

## Collection ownership

| Ownership | Collections |
| --- | --- |
| Global | `users`, `organizations`, `sessions`, `authTokens` |
| Tenant-owned, people | `memberships`, `invitations`, `teams`, `customers` |
| Tenant-owned, tickets | `tickets`, `ticketActivities`, `messages`, `ticketReads`, `attachments`, `ticketRatings`, `categories`, `tags`, `counters` |
| Tenant-owned, operations | `slaPolicies`, `notifications`, `auditLogs`, `cannedResponses` (Phase 12) |
| Tenant-owned, knowledge base | `articles`, `articleCategories`, `articleFeedback` |

`organizations` is the tenant itself, so it has no `organizationId`. `sessions` and `authTokens` serve both staff and customers, and rows for customers must carry `organizationId`.

Nine of these were not in your list of potential collections: `invitations`, `authTokens`, `ticketActivities`, `ticketReads`, `ticketRatings`, `categories`, `counters`, `articleCategories` and `articleFeedback`. Each one backs a feature you asked for. `sessions` was optional in your list and is needed for token rotation and revocation.

## Entity relationships



```mermaid
erDiagram
    USERS ||--o{ MEMBERSHIPS : holds
    ORGANIZATIONS ||--o{ MEMBERSHIPS : has
    ORGANIZATIONS ||--o{ INVITATIONS : sends
    ORGANIZATIONS ||--o{ TEAMS : has
    ORGANIZATIONS ||--o{ CUSTOMERS : serves
    ORGANIZATIONS ||--o{ TICKETS : owns
    ORGANIZATIONS ||--o{ SLA_POLICIES : defines
    ORGANIZATIONS ||--o{ CATEGORIES : defines
    ORGANIZATIONS ||--o{ TAGS : defines
    ORGANIZATIONS ||--o{ ARTICLES : publishes
    ORGANIZATIONS ||--o{ AUDIT_LOGS : records
    ORGANIZATIONS ||--o{ COUNTERS : numbers
    ORGANIZATIONS ||--o{ CANNED_RESPONSES : saves
    USERS ||--o{ SESSIONS : opens
    CUSTOMERS ||--o{ SESSIONS : opens
    USERS ||--o{ AUTH_TOKENS : requests
    CUSTOMERS ||--o{ AUTH_TOKENS : requests
    MEMBERSHIPS }o--o{ TEAMS : "belongs to"
    CUSTOMERS ||--o{ TICKETS : raises
    TEAMS ||--o{ TICKETS : handles
    MEMBERSHIPS |o--o{ TICKETS : "assigned to"
    CATEGORIES |o--o{ TICKETS : classifies
    TAGS }o--o{ TICKETS : labels
    SLA_POLICIES |o--o{ CATEGORIES : "overrides default"
    TICKETS ||--o{ MESSAGES : contains
    TICKETS ||--o{ TICKET_ACTIVITIES : logs
    TICKETS ||--o{ TICKET_READS : tracks
    TICKETS |o--o{ ATTACHMENTS : has
    MESSAGES |o--o{ ATTACHMENTS : has
    TICKETS ||--o| TICKET_RATINGS : "rated by"
    MEMBERSHIPS |o--o{ NOTIFICATIONS : receives
    CUSTOMERS |o--o{ NOTIFICATIONS : receives
    ARTICLE_CATEGORIES ||--o{ ARTICLES : groups
    ARTICLES ||--o{ ARTICLE_FEEDBACK : receives
```

## Modelling rules

- All collections have `_id` and `createdAt`. Records that can change also have `updatedAt`. These are not repeated below.
- Staff references in tenant data point to `memberships`, not `users`. A membership belongs to one organization, so assigning a ticket to someone from another tenant fails the scoped lookup.
- An actor is stored as `{ kind, id }`, where `kind` is `staff`, `customer` or `system`.
- MongoDB has no foreign keys. Services check that references exist in the same organization, and indexes enforce uniqueness.
- Embedded data is used only when it is small and read with its parent, such as SLA clocks on a ticket. Messages and activity can grow without limit, so they get their own collections.
- Emails are trimmed and lowercased before saving and searching.
- Multi-document changes use transactions. These are email verification, password reset and change, workspace creation, invitation acceptance, ownership transfer, posting a message, and status or assignment changes.

## Global collections

### users

One login identity for a staff person, across all workspaces.

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | String | Yes | 2 to 80 characters |
| `email` | String | Yes | Valid email, lowercase |
| `passwordHash` | String | Yes | Argon2id; never selected by default |
| `emailVerifiedAt` | Date | No | Login needs it |
| `timezone` | String | No | IANA name |
| `passwordChangedAt` | Date | Yes | Set on create and change |
| `status` | `active`, `disabled` | Yes | Default `active` |
| `purgeAt` | Date | Until verified | 30 days after sign-up; removed when the email is verified |

- **Indexes:** unique `{ email }`; TTL on `{ purgeAt }`.
- **Lifecycle:** unverified accounts are deleted after 30 days by the TTL index. Signing up again replaces an unverified account. Self-service account deletion is outside the MVP.

### organizations

The tenant.

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | String | Yes | 2 to 80 characters |
| `slug` | String | Yes | 3 to 40 of a-z, 0-9 and hyphen; not reserved; cannot change |
| `timezone` | String | Yes | IANA name |
| `status` | `active`, `suspended`, `pending_deletion` | Yes | Default `active` |
| `purgeAt` | Date | No | Set to 30 days after a delete request |
| `purgeStartedAt` | Date | No | Set when erasing begins. From then on nobody can restore it |
| `defaultTeamId` | ObjectId, `teams` | Yes | Set in the creation transaction |
| `businessHours` | List of `{ weekday, start, end }` | Yes | Default Monday to Friday, 09:00 to 18:00; no overlaps. `weekday` is 1 for Monday to 7 for Sunday |
| `settings.adminsCanManageSla` | Boolean | Yes | Default true |
| `settings.portalEnabled` | Boolean | Yes | Default true |
| `settings.autoCloseDays` | Number | Yes | 1 to 30, default 7 |

- **Indexes:** unique `{ slug }`; partial `{ purgeAt }`.
- **Lifecycle:** deletion waits 30 days, then a job removes files and all tenant documents, then the organization.

### sessions

One signed-in browser, for staff or a customer.

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `principalType` | `user`, `customer` | Yes |  |
| `principalId` | ObjectId | Yes | `users` or `customers` |
| `organizationId` | ObjectId | For customers | Empty for staff |
| `lastOrganizationId` | ObjectId | No | Staff only; the default workspace at next login |
| `tokenHash` | String | Yes | SHA-256 of the current refresh token |
| `previousTokenHash` | String | No | Used for reuse detection |
| `rotatedAt` | Date | Yes | Start of the 10-second window |
| `userAgent`, `ip` | String | No | Shown in the session list |
| `lastUsedAt` | Date | Yes |  |
| `expiresAt` | Date | Yes | 7 days after last use, never past `absoluteExpiresAt` |
| `absoluteExpiresAt` | Date | Yes | 30 days after login |
| `revokedAt`, `revokedReason` | Date, String | No |  |

- **Indexes:** unique `{ tokenHash }`; sparse `{ previousTokenHash }`; `{ principalType, principalId, revokedAt }`; TTL on `{ expiresAt }`.
- **IDs are random**, not normal ObjectIds. A predictable ID would let a stranger send a fake old token and log someone out.
- **Reuse detection:** the raw refresh token is `sessionId.secret`, so a much older token still finds its session and revokes it.

### authTokens

Single-use links for email verification, customer activation and password reset.

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `purpose` | `verify_email`, `activate_customer`, `reset_password` | Yes |  |
| `principalType`, `principalId` | String, ObjectId | Yes | `user` or `customer` |
| `organizationId` | ObjectId | For customers |  |
| `tokenHash` | String | Yes | SHA-256 of 32 random bytes |
| `usedAt` | Date | No | Set atomically on use |
| `expiresAt` | Date | Yes | 24 hours; 1 hour for a password reset |

- **Indexes:** unique `{ tokenHash }`; `{ principalType, principalId, purpose }`; TTL on `{ expiresAt }`.
- **Lifecycle:** a new link invalidates earlier ones for the same purpose.

## People

Every collection from here on also has `organizationId`: ObjectId, required and immutable.

### memberships

A user’s role and teams in one organization.

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `userId` | ObjectId, `users` | Yes |  |
| `role` | `owner`, `admin`, `agent` | Yes |  |
| `teamIds` | List of ObjectId, `teams` | Yes | Agents need at least one |
| `status` | `active`, `suspended`, `removed` | Yes | Default `active` |
| `notificationPreferences` | Map of type to `{ inApp, email }` | Yes | Defaults per type |
| `joinedAt`, `removedAt` | Date | Joined only |  |

- **Indexes:** unique `{ organizationId, userId }`; `{ userId, status }`; `{ organizationId, teamIds, status }`; unique `{ organizationId }` where `role` is `owner`, which guarantees one owner.
- **Lifecycle:** never hard-deleted before the organization, because old messages point to it. A returning person gets the same record reactivated.

### invitations

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `email` | String | Yes | Lowercase |
| `role` | `admin`, `agent` | Yes | Never `owner` |
| `teamIds` | List of ObjectId, `teams` | Yes | Default team if none chosen |
| `invitedBy` | ObjectId, `memberships` | Yes |  |
| `tokenHash` | String | Yes | Replaced on resend |
| `status` | `pending`, `accepted`, `revoked` | Yes | Expiry is judged by `expiresAt` |
| `expiresAt` | Date | Yes | 7 days |

- **Indexes:** unique `{ tokenHash }`; unique `{ organizationId, email }` where `status` is `pending`; `{ organizationId, status, createdAt }`; TTL on `{ expiresAt }`, one year later.
- **Lifecycle:** deleted by a TTL index one year after `expiresAt`. Inviting again over an expired invitation renews the same record.

### teams

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | String | Yes | 2 to 50 characters |
| `nameKey` | String | Yes | Lowercase name, for uniqueness |
| `description` | String | No | Up to 200 characters |
| `leadMembershipId` | ObjectId, `memberships` | No | Must belong to the team |
| `archivedAt` | Date | No | Default team cannot be archived |

- **Indexes:** unique `{ organizationId, nameKey }` where `archivedAt` is null.
- **Lifecycle:** archived, not deleted. Archiving moves unresolved tickets to a chosen team.
- Team members are stored once, in `memberships.teamIds`, because that is read on every request.

### customers

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | String | Yes | 2 to 80 characters |
| `email` | String | Yes | Lowercase |
| `phone`, `company` | String | No | Phone up to 20, company up to 80 characters |
| `passwordHash` | String | No | Empty until the customer activates the account |
| `emailVerifiedAt` | Date | No |  |
| `status` | `active`, `blocked`, `anonymised` | Yes | Default `active` |
| `source` | `portal`, `staff` | Yes |  |
| `emailNotifications` | Boolean | Yes | Default true |
| `lastSeenAt` | Date | No |  |

- **Indexes:** unique `{ organizationId, email }`; `{ organizationId, createdAt }`; `{ organizationId, name }`.
- **Lifecycle:** deleting replaces name, email, phone and company with placeholders and ends sessions. Tickets remain so that reports stay correct.

## Tickets

### tickets

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `number` | Number | Yes | From `counters`; starts at 1001 |
| `subject` | String | Yes | 3 to 150 characters |
| `description` | String | Yes | 1 to 10,000 characters |
| `customerId` | ObjectId, `customers` | Yes | Cannot change |
| `assignedTeamId` | ObjectId, `teams` | Yes |  |
| `assignedAgentId` | ObjectId, `memberships` | No | Must be a valid assignee |
| `categoryId` | ObjectId, `categories` | No |  |
| `tagIds` | List of ObjectId, `tags` | Yes | Up to 10 |
| `priority` | `low`, `medium`, `high`, `urgent` | Yes | Default `medium` |
| `priorityRank` | Number, 1 to 4 | Yes | Set with priority, so sorting is correct |
| `status` | `open`, `in_progress`, `pending`, `resolved`, `closed` | Yes | Default `open` |
| `channel` | `portal`, `staff` | Yes |  |
| `createdBy` | Actor | Yes |  |
| `lastMessageAt`, `lastMessageBy` | Date, actor kind | No | Public messages only |
| `firstRespondedAt`, `resolvedAt`, `closedAt` | Date | No | `resolvedAt` is cleared on reopening |
| `autoCloseAt` | Date | No | Set while Resolved |
| `reopenCount` | Number | Yes | Default 0 |
| `metrics.firstResponseMinutes`, `metrics.resolutionMinutes` | Number | No | Elapsed time, for reports |
| `sla.policyId` | ObjectId, `slaPolicies` | No |  |
| `sla.policySnapshot` | Object | No | Targets, hours mode and escalation at creation |
| `sla.firstResponse`, `sla.resolution` | SLA clock | No | See below |
| `sla.nextCheckAt` | Date | No | Earliest unhandled warning or due time |
| `sla.dueRank` | Number | No | Sorts by the next deadline, with tickets that have none at the end |
| `sla.escalatedAt` | Date | No | When the priority was raised. It happens once |
| `version` | Number | Yes | Raised on every change, to detect conflicts |
| `deletedAt`, `deletedBy` | Date, ObjectId | No | Soft delete |

**SLA clock:** `targetMinutes`, `consumedMinutes`, `runningSince`, `warnAt`, `dueAt`, `warnedAt`, `breachedAt`, `metAt`. `warnAt` and `dueAt` are empty while the clock is stopped.

| Index | Serves |
| --- | --- |
| Unique `{ organizationId, number }` | Lookup by number |
| `{ organizationId, updatedAt }` | Default list with no filter |
| `{ organizationId, status, updatedAt }` | List filtered by status |
| `{ organizationId, assignedAgentId, status, updatedAt }` | “Assigned to me” |
| `{ organizationId, assignedTeamId, status, updatedAt }` | Team queue |
| `{ organizationId, customerId, createdAt }` | Portal list and customer page |
| `{ organizationId, tagIds }` | Tag filter and tag removal |
| `{ organizationId, createdAt }` | Trends and default reports |
| `{ organizationId, resolvedAt }` | Resolution reports |
| Text `{ organizationId, subject, description }` | Search inside one tenant |
| `{ organizationId, sla.dueRank }` | List by next deadline |
| Partial `{ sla.nextCheckAt }` | SLA sweeper, across tenants |
| Partial `{ autoCloseAt }` | Auto-close job, across tenants |
| Partial `{ deletedAt }` | Purge job, across tenants |

`resolvedAgentId` and `resolvedTeamId` are also stored, as optional references set at each resolution. Reports credit them, so a later reassignment does not change past results.

- **Lifecycle:** a deleted ticket can be restored for 30 days, then it is purged with its messages, activity, reads, rating and files.
- MongoDB text search matches whole words, not parts of words. Its language is `none`, because tickets can be in any language, so `invoice` does not find `invoices`. That is enough for the MVP, and Atlas Search can replace it later behind the same API.

### ticketActivities

History shown to staff on the ticket. It cannot be edited.

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `ticketId` | ObjectId, `tickets` | Yes |  |
| `type` | String | Yes | `created`, `status_changed`, `assigned`, `transferred`, `priority_changed`, `category_changed`, `tags_changed`, `details_edited`, `reopened`, `sla_warned`, `sla_breached`, `escalated`, `rated`, `deleted`, `restored` |
| `actor` | Actor | Yes |  |
| `changes` | `{ field, from, to }` list | No | IDs and short values only |

- **Indexes:** `{ organizationId, ticketId, createdAt }`.
- **Lifecycle:** removed with the ticket.

### messages

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `ticketId` | ObjectId, `tickets` | Yes |  |
| `type` | `public`, `internal_note` | Yes | Customers can only write `public` |
| `author` | Actor | Yes |  |
| `body` | String | Yes | 1 to 10,000 characters of Markdown; raw HTML is not rendered |
| `attachmentIds` | List of ObjectId | Yes | Up to 5 |
| `clientMessageId` | String (UUID) | Yes | Makes retries safe |

- **Indexes:** `{ organizationId, ticketId, createdAt, _id }`; `{ organizationId, ticketId, type, createdAt }`; unique `{ organizationId, ticketId, author.id, clientMessageId }`.
- **Lifecycle:** cannot be edited or deleted in the MVP. Removed with the ticket.

### ticketReads

How far each person has read. Unread count is the number of newer messages by other people. Customers count public messages only.

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `ticketId` | ObjectId, `tickets` | Yes |  |
| `reader` | Actor | Yes |  |
| `lastReadAt` | Date | Yes | `createdAt` of the newest message that was read; only moves forward |

- **Indexes:** unique `{ organizationId, ticketId, reader.kind, reader.id }`; `{ organizationId, reader.id }`.

### attachments

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `ticketId` | ObjectId, `tickets` | No | Set when linked |
| `messageId` | ObjectId, `messages` | No | Empty when attached to the ticket description |
| `uploadedBy` | Actor | Yes | Only the uploader can link it |
| `visibility` | `public`, `internal` | No | Copied from the message when linked |
| `expiresAt` | Date | No | 24 hours after the upload; empty as soon as it is linked |
| `fileName` | String | Yes | Cleaned, up to 200 characters |
| `mimeType`, `sizeBytes` | String, Number | Yes | Detected type; up to 10 MB |
| `storageKey` | String | Yes | Where the storage keeps it; never sent to clients |

- **Indexes:** `{ organizationId, ticketId }`; `{ organizationId, messageId }`; partial `{ expiresAt }` for cleanup.
- **Lifecycle:** files not linked within 24 hours are deleted from the storage and MongoDB.

### ticketRatings

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `ticketId` | ObjectId, `tickets` | Yes |  |
| `customerId` | ObjectId, `customers` | Yes |  |
| `agentId`, `teamId` | ObjectId | Team only | Who held the ticket when it was rated |
| `score` | Number | Yes | Whole number, 1 to 5 |
| `comment` | String | No | Up to 1,000 characters |

- **Indexes:** unique `{ organizationId, ticketId }`; `{ organizationId, createdAt }`; `{ organizationId, agentId, createdAt }`.

### categories

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name`, `nameKey` | String | Yes | 2 to 50 characters |
| `defaultTeamId` | ObjectId, `teams` | No | Routes new tickets |
| `slaPolicyId` | ObjectId, `slaPolicies` | No | Overrides the default policy |
| `visibleInPortal` | Boolean | Yes | Default true |
| `archivedAt` | Date | No |  |

- **Indexes:** unique `{ organizationId, nameKey }` where `archivedAt` is null.

### tags

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name`, `nameKey` | String | Yes | 1 to 30 characters |
| `color` | String | Yes | One of 8 design tokens |

- **Indexes:** unique `{ organizationId, nameKey }`. Ticket index `{ organizationId, tagIds }` supports filtering and removal.
- **Lifecycle:** deleting a tag removes it from tickets in a background job.

### counters

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `key` | String | Yes | `ticket` |
| `value` | Number | Yes | Raised atomically |

- **Indexes:** unique `{ organizationId, key }`.
- The number is taken before the ticket transaction starts, so creation does not queue behind a lock. A failed creation can leave a gap in numbering.

## Operations

### slaPolicies

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name`, `nameKey` | String | Yes | 2 to 60 characters |
| `isDefault` | Boolean | Yes | Exactly one default |
| `hoursMode` | `business`, `calendar` | Yes | Default `business` |
| `targets.{priority}` | `{ firstResponseMinutes, resolutionMinutes }` | Yes, all four | 5 to 43,200; resolution not below first response |
| `escalation.notifyTeamLead` | Boolean | Yes | Default true |
| `escalation.notifyAdmins` | Boolean | Yes | Default true |
| `escalation.raisePriority` | Boolean | Yes | Default false |
| `archivedAt` | Date | No | Default policy cannot be archived |

Starter targets, in business hours:

| Priority | First response | Resolution |
| --- | --- | --- |
| Urgent | 30 minutes | 4 hours |
| High | 1 hour | 8 hours |
| Medium | 4 hours | 24 hours |
| Low | 8 hours | 48 hours |

- **Indexes:** unique `{ organizationId, nameKey }` where `archivedAt` is null; unique `{ organizationId }` where `isDefault` is true.
- Raising priority happens once per ticket and does not change that ticket’s SLA targets. Otherwise a breach would immediately cause a second breach.

### notifications

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `recipient` | Actor | Yes | `staff` or `customer` |
| `type` | String | Yes | `ticket_created`, `ticket_assigned`, `customer_replied`, `agent_replied`, `status_changed`, `sla_warning`, `sla_breached` |
| `ticketId` | ObjectId, `tickets` | Yes |  |
| `data` | Object | Yes | Ticket number and subject for display, and which target for the SLA types |
| `inApp` | Boolean | Yes | False for someone who wants only the email. Then it is not listed |
| `eventKey` | String | Yes | Prevents duplicates |
| `readAt`, `emailedAt` | Date | No |  |
| `expiresAt` | Date | Yes | 90 days |

- **Indexes:** `{ organizationId, recipient.kind, recipient.id, createdAt }`; partial on `{ organizationId, recipient.kind, recipient.id, ticketId }` where `readAt` is null; `{ organizationId, ticketId }`; unique `{ organizationId, eventKey, recipient.kind, recipient.id }`; TTL on `{ expiresAt }`.

### auditLogs

Security and administration events, separate from ticket history.

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `actor` | Actor | Yes |  |
| `action` | String | Yes | For example `member.role_changed` |
| `target` | `{ type, id, label }` | Yes |  |
| `changes` | `{ field, from, to }` list | No | Secrets are never included |
| `ip`, `userAgent`, `requestId` | String | No |  |
| `expiresAt` | Date | Yes | One year |

- **Indexes:** `{ organizationId, createdAt }`; `{ organizationId, action, createdAt }`; TTL on `{ expiresAt }`.
- **Lifecycle:** the repository offers create and read only.

### cannedResponses (Phase 12)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `title` | String | Yes | 2 to 80 characters |
| `shortcut` | String | No | Unique in the organization |
| `body` | String | Yes | Up to 5,000 characters |
| `teamId` | ObjectId, `teams` | No | Empty means everyone |

- **Indexes:** partial unique `{ organizationId, shortcut }`; `{ organizationId, title }`.

## Knowledge base

### articles

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `title` | String | Yes | 3 to 150 characters |
| `slug` | String | Yes | Generated from the title; fixed after first publishing |
| `body` | String | Yes | Markdown, up to 50,000 characters |
| `excerpt` | String | No | Up to 300 characters |
| `categoryId` | ObjectId, `articleCategories` | Yes |  |
| `status` | `draft`, `published` | Yes | Default `draft` |
| `visibility` | `public`, `internal` | Yes | Default `public` |
| `authorId`, `updatedBy` | ObjectId, `memberships` | Yes |  |
| `publishedAt` | Date | No |  |
| `viewCount`, `helpfulCount`, `notHelpfulCount` | Number | Yes | Default 0 |

- **Indexes:** unique `{ organizationId, slug }`; `{ organizationId, status, visibility, categoryId }`; text `{ organizationId, title, body }`.
- **Lifecycle:** deletion is permanent, asks for confirmation and is audited.

### articleCategories

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name`, `slug` | String | Yes | 2 to 50 characters |
| `order` | Number | Yes | Display order |

- **Indexes:** unique `{ organizationId, slug }`. A category that still has articles cannot be deleted.

### articleFeedback

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `articleId` | ObjectId, `articles` | Yes |  |
| `voterKey` | String | Yes | Customer ID, or a random browser cookie ID for visitors |
| `helpful` | Boolean | Yes |  |
| `comment` | String | No | Up to 500 characters |

- **Indexes:** unique `{ organizationId, articleId, voterKey }`; `{ organizationId, articleId, createdAt }` for the comments.
- Voting again changes the earlier vote. A visitor who clears cookies can vote again, which is acceptable for a helpfulness signal.

## Data lifecycle

| Data | Kept for | Removed by |
| --- | --- | --- |
| Unverified accounts | 30 days | TTL index |
| Expired sessions and one-time tokens | Until expiry | MongoDB TTL index |
| Notifications | 90 days | TTL index |
| Audit logs | 1 year | TTL index |
| Deleted tickets | 30 days | Daily purge |
| Files never linked | 24 hours | Hourly cleanup |
| Deleted organization | 30 days | Daily purge across all 20 tenant collections, then its customer sessions and tokens |
| Analytics cache | 60 seconds | Redis expiry |

The organization purge reads the list of tenant models from one registry. A test fails if a model with `organizationId` is missing from it, so new collections cannot be forgotten.
