# Architecture as built

This page describes the code that exists today. The target design is in [blueprint/04-architecture.md](blueprint/04-architecture.md).

## Request path

`server/src/app.ts` runs these steps in order. The order is deliberate.

| Step                                         | File                            | Why it is here                                        |
| -------------------------------------------- | ------------------------------- | ----------------------------------------------------- |
| 1. Request ID and log                        | `middlewares/request-logger.ts` | First, so every later failure has an ID               |
| 2. Security headers, CORS, no caching        | `middlewares/security.ts`       | Applies to errors too                                 |
| 3. Health checks                             | `modules/health`                | Before the rate limit, so monitoring is never blocked |
| 4. Rate limit                                | `middlewares/rate-limit.ts`     | Before parsing, so a flood costs little               |
| 5. JSON body, up to 100 KB (articles 300 KB) | `express.json`                  |                                                       |
| 6. Feature routes                            | `modules/*`                     | Each route adds its own limits, checks and validation |
| 7. Not found, then the error handler         | `middlewares/errors.ts`         | One place writes every error response                 |

## Errors

Code throws `new AppError('NOT_FOUND', 'message')`. The code decides the HTTP status through `shared/src/error-codes.ts`, and the message is shown to the user. Any other error becomes `INTERNAL_ERROR`: the client gets a request ID, and the stack trace goes to the log only.

## Startup, outages and shutdown

- **Startup:** the environment is validated, then MongoDB and Redis must both connect within 10 seconds. Otherwise the process exits with code 1.
- **Redis goes down later:** requests continue without the general rate limit. Login, password and email routes count in memory instead. `/health/ready` returns 503, and the connection is retried until it works.
- **Background jobs** run in the API or in a worker of their own, see [background-jobs.md](background-jobs.md). They wait while Redis is down, and emails are then sent directly.
- **MongoDB goes down later:** `/health/ready` returns 503 within 2 seconds, and the driver reconnects by itself.
- **Indexes:** they are created at startup, and startup fails if one cannot be built, because unique indexes enforce our rules.
- **SIGTERM or SIGINT:** the server ends the live connections, finishes running requests, jobs and emails, closes its connections and exits. It is forced to stop after 10 seconds.

## Logging

Logs are JSON, or readable text in development. Headers, bodies and query strings are not logged. Fields named `password` or `token`, and similar, are redacted as a second barrier. Successful and failed health checks have no request line, but a failed readiness check logs which part failed.

## Authentication

See [authentication.md](authentication.md).

## Workspaces and tenant isolation

See [workspaces.md](workspaces.md). `middlewares/guards.ts` holds the two checks that protect routes: `signedIn` and `inWorkspace(permission)`.

## Tickets

See [tickets.md](tickets.md).

## Conversations and live updates

See [conversations.md](conversations.md). The live connection shares the port of the API, at `/api/v1/socket`. `sockets/` holds the connection code, and `events/domain-events.ts` carries news from the services to it.

## Portal, knowledge base and files

See [portal.md](portal.md), [knowledge-base.md](knowledge-base.md) and [attachments.md](attachments.md). `modules/portal/` holds only routes and the login for customers. `storage/` holds the two places where files can be.

## SLA, background jobs and notifications

See [sla.md](sla.md) and [background-jobs.md](background-jobs.md). `jobs/` holds what the worker does, and `queues/` how work gets there.

## Reports and the audit log

See [analytics.md](analytics.md). `modules/analytics/` decides what a report shows, and the modules that own the data count it.

## Frontend

See [frontend.md](frontend.md).

## Module boundaries

A module may import another module's service, never its model or repository. ESLint enforces this through `no-restricted-imports`.

Services must not import each other in a circle. Where two modules need each other, the records and the rules are separate files:

| Records, needed by others                   | Rules, which need others                         |
| ------------------------------------------- | ------------------------------------------------ |
| `memberships/membership.service.ts`         | `memberships/member.service.ts`                  |
| `audit-logs/audit-log.service.ts`           | `audit-logs/audit-log-reader.service.ts`         |
| `organizations/organization.service.ts`     | `organizations/workspace.service.ts`             |
| `invitations/invitation-records.service.ts` | `invitations/invitation.service.ts`              |
| `teams/team-records.service.ts`             | `teams/team.service.ts`                          |
| `customers/customer-records.service.ts`     | `customers/customer.service.ts`                  |
| `taxonomy/taxonomy-records.service.ts`      | `taxonomy/taxonomy.service.ts`                   |
| `sla/sla-records.service.ts`                | `sla/sla-policy.service.ts`                      |
| `notifications/notification.service.ts`     | `notifications/notification-delivery.service.ts` |
| `tickets/ticket-records.service.ts`         | `tickets/ticket.service.ts`                      |
| `conversations/message-records.service.ts`  | `conversations/conversation.service.ts`          |
| `attachments/attachment-records.service.ts` | `attachments/attachment.service.ts`              |

`organizations/workspace-access.service.ts` answers one question for everyone: which workspaces can this person open?

## Known limitations

- The API must run as one process, because live updates are handed out from its memory. See [decision 6](decisions/0006-live-updates.md).
- Behind a proxy, every visitor would share the proxy's IP. Phase 11 adds the trusted client IP through `ORIGIN_SECRET`. Do not deploy publicly before that.
- A job is queued just after its change is saved. If the process dies in between, that notification or email is lost, but the change is safe.
