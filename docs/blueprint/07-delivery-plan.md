# 7. Delivery plan

The work runs through your 12 phases in order. Each phase ends with a review gate, and the next one starts only after your approval.

## Phases and gates

| Phase | Delivers | Gate to pass |
| --- | --- | --- |
| 1. Foundation | Repository with `client`, `server`, `shared`; env validation; MongoDB, Redis and Mailpit in Docker Compose; errors, logging, security middleware; a basic CI check | Health check passes; lint, types and tests run on every push |
| 2. Authentication | Staff auth API, sessions, email through a mailer interface | Rotation, reuse and reset tests pass |
| 3. Workspaces | Organizations, memberships, invitations, teams, tenant layer, audit log writing | Isolation suite passes on every route so far; every matrix cell is tested |
| 4. Ticket backend | Customers, categories, tags, tickets, lifecycle, assignment, bulk, activity | Every allowed and refused transition is tested; claim race is tested |
| 5. Frontend foundation | Design system, auth screens, workspace, members, teams, ticket list and detail, first dashboard | E2E: sign up, invite, create and assign a ticket |
| 6. Conversations | Messages, notes, sockets, rooms, typing, presence, unread | Note leakage tests pass on API and socket |
| 7. SLA and jobs | Worker, SLA engine, business hours, notifications, email queue | Clock tests pass, including daylight saving; a wiped Redis recovers |
| 8. Portal and knowledge base | Customer accounts and screens, attachments, help center, articles, ratings | Full nine-step E2E scenario passes |
| 9. Analytics | Reports, charts, team lead view, audit log screen | Results match a hand-checked data set |
| 10. Hardening | Load test, index review, security review, accessibility pass | Targets in the requirements tab are met, or gaps are recorded |
| 11. Deployment | Production images, deploy pipeline, monitoring, backups, runbook | E2E smoke test passes on production; a restore has been rehearsed |
| 12. Advanced | Canned responses, exports, branding, billing, AI | Planned separately |



```mermaid
flowchart LR
    P1[1 Foundation] --> P2[2 Auth] --> P3[3 Workspaces] --> P4[4 Ticket backend]
    P4 --> P5[5 Frontend] --> P6[6 Conversations] --> P7[7 SLA and jobs]
    P7 --> P8[8 Portal and KB] --> P9[9 Analytics] --> P10[10 Hardening]
    P10 --> P11[11 Deployment] --> P12[12 Advanced]
    P3 -.tenant layer.-> P8
    P4 -.ticket data.-> P9
    P6 -.messages.-> P8
```

## Testing strategy

| Level | Tool | Covers | Runs |
| --- | --- | --- | --- |
| Unit | Vitest | Transitions, permissions, SLA maths, serializers | Every push |
| API integration | Vitest, Supertest, real MongoDB replica set and Redis | Routes with validation, authorization and database effects | Every push |
| Tenant isolation | Same setup, generated from the route list | Every tenant route and socket event as another organization | Every push |
| Component | React Testing Library, MSW | Forms, protected routes, role-based controls, error and empty states | Every push |
| End to end | Playwright | Main user journeys in three browser engines | Pull requests to `main` |
| Load | k6 | Ticket list, detail and message sending | Phase 10 and before releases |

**How the isolation suite works.** It creates organizations A and B with the same kinds of records. For each route it calls as B, using A’s IDs in the path, query and body. It expects 404 or 422, checks that A’s data did not change, and checks that no A value appears in the response. A test fails if a new route is not registered in the suite.

**The nine-step E2E scenario**

| Step | Check |
| --- | --- |
| 1. Organization registers | Verification email arrives in Mailpit; login works |
| 2. Workspace is created | Default team, categories and policy exist |
| 3. Agent is invited | Email contains a working link |
| 4. Agent joins | Agent sees the default team’s queue |
| 5. Customer creates a ticket | Ticket has a number and SLA clocks |
| 6. Agent receives and is assigned | Ticket appears without a refresh; claim succeeds |
| 7. Messages are exchanged | Both sides see them live; an internal note never reaches the customer |
| 8. Agent resolves | Transition is recorded in activity |
| 9. Customer sees the status | Resolved is shown and rating is offered |
| Extra | A second organization gets 404 for the ticket, messages, file and customer |

## Security strategy

| Threat | Main defence | Proven by |
| --- | --- | --- |
| Reading another tenant’s data | Four isolation layers in the architecture tab | Isolation suite |
| Gaining a higher role | Permission check on every route; role read from the database | Matrix tests |
| Internal note reaching a customer | Separate rooms, routes and allow-list serializers | Leakage tests |
| Stolen refresh token | HTTP-only cookie, rotation, reuse detection | Session tests |
| Script injection in messages or articles | Markdown rendered without raw HTML, then sanitized; Content Security Policy | Tests with known payloads |
| Request forgery | Bearer tokens; `Origin` and custom header on cookie routes | Integration tests |
| NoSQL injection | Strict Zod schemas; Mongoose `sanitizeFilter`; no raw filters from input | Operator payload tests |
| Password guessing | Rate limits by account and IP; Argon2id | Rate limit tests |
| Finding out who has an account | Same reply and similar timing for register and reset | Response comparison tests |
| Dangerous uploads | Type from file content, size limits, download only | Upload tests |
| Secrets leaking | Env validation, log redaction, secret scanning in CI | Redaction test and scan |
| Vulnerable packages | Lockfile, Dependabot, audit in CI | CI |

## Pages and navigation

**Public and account pages:** landing, `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password`, `/invite`, `/workspaces` and `/workspaces/new`.

**Staff app**, under `/app/:orgSlug`

| Page | Path | Owner | Admin | Agent |
| --- | --- | --- | --- | --- |
| Dashboard | `/dashboard` | Workspace | Workspace | Personal |
| Tickets | `/tickets` | All | All | In scope |
| Ticket detail | `/tickets/:number` | Yes | Yes | In scope |
| Customers | `/customers`, `/customers/:id` | Yes | Yes | In scope |
| Knowledge base | `/articles`, `/articles/new`, `/articles/:id`, `/articles/:id/edit` | Yes | Yes | Read only |
| Reports | `/reports/:type` | Yes | Yes | Team leads: team report |
| Notifications | `/notifications` | Yes | Yes | Yes |
| Members and teams | `/settings/members`, `/settings/teams` | Yes | Yes | Hidden |
| Categories and tags | `/settings/taxonomy` | Yes | Yes | Hidden |
| SLA and hours | `/settings/sla` | Yes | If allowed | Hidden |
| Workspace settings | `/settings/general` | Yes | Hidden | Hidden |
| Audit log | `/settings/audit-log` | Yes | Hidden | Hidden |
| My account | `/account` | Yes | Yes | Yes |

**Portal**, under `/portal/:orgSlug`: help center home, `/articles/:articleSlug`, `/login`, `/register`, `/activate`, `/forgot-password`, `/reset-password`, `/tickets`, `/tickets/new`, `/tickets/:id`, `/notifications` and `/account`.

**Ticket screen layout.** From 1280 px it has three columns: queue, conversation, and details with customer, SLA and properties. Under 1280 px the queue is a separate page. Under 1024 px the details become a drawer.

**Design direction**

| Token | Choice |
| --- | --- |
| Accent | Indigo-violet, for primary actions, selection and focus only |
| Neutrals | Cool grey scale; white surfaces on a light grey canvas |
| Status | Colour plus icon plus text, never colour alone |
| Type | Inter; 14 px body in the staff app, 16 px in the portal |
| Spacing | 4 px base |
| Shape | 6 px controls, 10 px cards, one soft shadow level for overlays |
| Motion | 120 to 200 ms, only for change of state; respects reduced-motion settings |

- Dark mode is not in the MVP. Tokens are CSS variables, so it can be added without rewriting components.
- Every data screen must have loading, empty, error and no-permission states before it counts as done.
- Keyboard shortcuts cover the queue: move, open, reply, note and assign to me.

## Deployment strategy

| Part | Service | Notes |
| --- | --- | --- |
| Frontend | Vercel | Forwards `/api` to the API host, so the refresh cookie is first-party |
| API and sockets | Render web service | Browser opens sockets directly to this host |
| Worker | Render background worker | Same image, different start command |
| Redis | Render Key Value, paid tier | Needs saving to disk and `noeviction` |
| Database | MongoDB Atlas | Free for a demo; a paid tier with backups for real customers |
| Files | Cloudinary | Separate folders for each environment |
| Email | Any SMTP provider through Nodemailer | Needs a domain you control. [Resend’s free plan](https://resend.com/pricing.md) includes SMTP and 100 emails a day |

**Two ways to run it**

|  | Demo | Always on |
| --- | --- | --- |
| Hosting cost | $0 | About $24 a month on Render |
| API | [Free service, sleeps after 15 idle minutes](https://render.com/docs/free) and takes about a minute to wake | $7 a month |
| Worker | Runs inside the API process, because free workers are not offered | $7 a month |
| Redis | Free, but loses its data on restart | $10 a month, saved to disk |
| Effect on SLA | Checks stop while asleep and catch up on waking | Runs every minute |

Prices come from the [Render price list](https://render.com/pricing.md), read on 24 December 2026, before tax. Atlas, Cloudinary and email are assumed to stay in their free tiers. A setting, `RUN_WORKER_IN_API`, switches between the two.

- [Atlas free clusters](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations.md) allow 0.5 GB and 100 operations a second. That suits a demo, but not the load test.
- [Upstash recommends a fixed plan for BullMQ](https://upstash.com/docs/redis/integrations/bullmq), because BullMQ polls Redis even when idle and pay-per-request costs add up.
- Check Vercel’s plan terms before charging customers. The free plan may not cover commercial use.

**Environments:** local with Docker Compose, preview for pull requests (frontend only, with a shared staging API), staging, and production. Each has its own database, Redis, Cloudinary folder and secrets.

**Pipeline**

1. A pull request runs lint, types, unit, integration, isolation, component tests and the build.
2. Merging to `main` deploys staging and runs the E2E suite there.
3. A manual approval deploys production, then runs a smoke test.
4. Database migrations are scripts that run before the new version starts. They must work with both the old and new code, so a rollback stays possible.

**Operations:** Pino logs with request IDs, error tracking, uptime checks on `/health/ready`, and alerts for failed jobs and SLA sweep delay.

### Environment variables

| Used by | Variables |
| --- | --- |
| Server, general | `NODE_ENV`, `PORT`, `APP_URL`, `ALLOWED_ORIGINS`, `LOG_LEVEL`, `RUN_WORKER_IN_API` |
| Data | `MONGODB_URI`, `REDIS_URL` |
| Tokens | `JWT_STAFF_SECRET`, `JWT_PORTAL_SECRET` |
| Proxy | `ORIGIN_SECRET`, which proves a forwarded client IP came through Vercel |
| Files | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` |
| Email | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` |
| Client, public | `VITE_API_URL`, `VITE_SOCKET_URL` |

Anything starting with `VITE_` is visible to every visitor, so it must never hold a secret.

## Git and documentation

- Trunk-based work: short branches such as `feat/ticket-assignment`, a pull request, green checks, then a squash merge.
- Commits follow Conventional Commits, for example `feat(tickets): validate status transitions`.
- `docs/` in the repository will hold these seven documents. A change in behaviour and its documentation go in the same pull request.
- Decisions are recorded as short numbered files in `docs/decisions/`.

## Definition of Done

A feature is done when every line is true and the evidence is in the pull request:

1. Backend works and is covered by integration tests.
2. Frontend is connected, with loading, empty, error and no-permission states.
3. Input is validated on the server with the shared schema.
4. Permission is enforced and tested for each role.
5. The route or event is registered in the isolation suite and passes.
6. Errors use the standard format and codes.
7. Tests were run, and the output was seen.
8. Edge cases are listed and tested: conflicts, retries, limits and empty data.
9. Documentation is updated.
10. The full test suite still passes.

| Label | Meaning |
| --- | --- |
| Implemented | Code is written |
| Tested | Automated tests ran and passed |
| Verified | Also checked by hand in the running app |
| Pending | Not started, or incomplete |
| Known limitation | Works, with a documented limit |
