# 4. Technical architecture

Deskora is a modular monolith: one codebase that runs as two processes, an API and a worker. MongoDB holds the truth. Redis only carries things that can be rebuilt.

## System architecture



```mermaid
flowchart TB
    subgraph Browser
        SPA[Staff app and customer portal<br/>React single-page app]
    end
    Vercel[Vercel<br/>static files, forwards /api]
    subgraph Server[Node.js, one codebase]
        API[API process<br/>Express and Socket.io]
        Worker[Worker process<br/>BullMQ processors]
    end
    Mongo[(MongoDB Atlas<br/>source of truth)]
    Redis[(Redis<br/>queues, presence, limits, cache)]
    Cloud[Cloudinary<br/>private files]
    Mail[Email provider over SMTP]
    SPA -->|HTTPS| Vercel
    Vercel -->|/api/v1| API
    SPA -->|WebSocket, direct| API
    API --> Mongo
    API --> Redis
    API --> Cloud
    Redis --> Worker
    Worker --> Mongo
    Worker --> Mail
    Worker --> Cloud
    Worker -->|events through Redis| API
```

**Simple Hinglish mein:** API process user ki request ka turant jawab deta hai. Jo kaam slow hai ya time par hona chahiye, jaise email bhejna ya SLA check karna, woh Worker karta hai. Dono ek hi code use karte hain, isliye business rules do jagah nahi likhne padte.

## Stack decisions

Versions were checked against the npm registry on 24 December 2026. Exact versions get locked in Phase 1.

| Area | Choice | Why |
| --- | --- | --- |
| Runtime | Node.js 24 LTS | Mature LTS line. Several packages need Node 22 or newer |
| Language | TypeScript 6.0, not 7 | [typescript-eslint supports versions below 6.1](https://typescript-eslint.io/users/dependency-versions). Move to 7 when it does |
| API | Express 5 | Rejected promises in handlers reach the error handler without wrappers |
| Database | MongoDB 8 with Mongoose 9 | As requested. Transactions need a replica set, also in local Docker |
| Validation | Zod 4 in a shared package | One schema gives runtime checks and types to both sides |
| Client state | Redux Toolkit and RTK Query | RTK Query owns server data; slices hold the session (with the access token) and short messages |
| Interface parts | Radix and Motion | Correct focus handling in dialogs and menus; short transitions. See decision 5 |
| Password hashing | Argon2id | Follows the [OWASP minimum](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html): 19 MiB memory, 2 iterations, 1 lane |
| Tokens | `jose` library, HS256 | Small, maintained, and forces an explicit algorithm list |
| Queue | BullMQ with ioredis | As requested |
| Dates | Luxon, server only | Business-hour maths across daylight-saving changes |
| Unit and API tests | Vitest and Supertest | Same transform pipeline as Vite, so one test setup |
| End-to-end tests | Playwright and axe, in `e2e/` | Three browser engines, and automatic accessibility checks |
| Logging | Pino | Structured JSON with built-in redaction of secrets |
| Workspace | pnpm workspaces | Lets `client`, `server` and `shared` live in one repository |

The only addition to your structure is `shared/`. It holds Zod schemas, the permission matrix, ticket transitions, error codes and socket event types. Without it, client and server would each keep a copy.

## Backend structure

```text
server/src/
  config/          env parsing with Zod, database, redis, logger
  modules/
    auth/  users/  organizations/  memberships/  teams/
    customers/  taxonomy/  tickets/  conversations/  attachments/
    sla/  notifications/  knowledge-base/  analytics/  audit-logs/
    portal/        customer-facing routes that call the same services
  middlewares/     request id, auth, tenant, permission, validate, limits, errors
  tenancy/         tenant context, scoped repository, Mongoose guard
  sockets/         handshake, rooms, presence, event serializers
  queues/          queue names, connections, job payload schemas
  jobs/            processors run by the worker
  utils/
  app.ts           builds the Express app, used by tests
  server.ts        starts API and sockets
  worker.ts        starts job processors
```

A module normally has routes, controller, service, repository, model and tests. Small modules skip the files they do not need. `subscriptions/` is created in Phase 12, not as an empty folder now.

**Layer rules**

- Route: declares middleware, permission and schema.
- Controller: reads validated input, calls one service method, shapes the response.
- Service: business rules and transactions. It knows nothing about Express.
- Repository: the only place that touches a Mongoose model.
- A module may call another module’s service, never its repository or model. A lint rule enforces this.
- The portal and staff routes share services but have different serializers.

## Frontend structure

```text
client/src/
  app/             store, router, providers, error boundary
  components/ui/   buttons, inputs, dialog, drawer, table, badge, toast
  components/shared/
  features/        auth, workspace, dashboard, tickets, conversations, customers,
                   teams, agents, notifications, knowledge-base, analytics,
                   settings, portal
  layouts/         AuthLayout, StaffLayout, PortalLayout
  services/        base API with refresh handling, socket client
  hooks/  schemas/  types/  utils/  assets/
```

- One React app serves both audiences. Staff and portal routes are lazy-loaded, so customers never download the staff bundle.
- Socket events update or invalidate the RTK Query cache. After a reconnect, open queries refetch, so missed events do no harm.
- List filters live in the URL. Forms use React Hook Form with the shared Zod schemas.

## Authentication flow

| Token | Lifetime | Where it lives | Purpose |
| --- | --- | --- | --- |
| Access token (JWT) | 15 minutes | JavaScript memory only | Sent as a Bearer header and in the socket handshake |
| Refresh token (random, opaque) | 7 days idle, 30 days maximum | HTTP-only, Secure, SameSite=Lax cookie | Gets a new access token |

The access token carries user or customer ID, session ID, organization ID, and an audience of `staff` or `portal`. It carries no role. Only a SHA-256 hash of the refresh token is stored.



```mermaid
sequenceDiagram
    participant B as Browser
    participant A as API
    participant D as MongoDB
    B->>A: POST /auth/login
    A->>D: find user, verify Argon2id hash
    A->>D: create session with refresh token hash
    A-->>B: access token, plus refresh cookie
    Note over B,A: 15 minutes later
    B->>A: POST /auth/refresh with cookie
    A->>D: match hash, save new hash, keep the old one as previous
    alt token is current
        A-->>B: new access token and new cookie
    else previous token, used within 10 seconds
        A-->>B: new access token only
    else older token is reused
        A->>D: revoke the session
        A-->>B: 401 REFRESH_REUSED
    end
```

**Why the 10-second window:** two tabs may refresh together, and the slower one then holds a token that was just replaced. Without the window, a normal user would be logged out as a suspected thief. The client also uses the browser’s Web Locks API so that one tab refreshes at a time.

**Simple Hinglish mein:** Access token ek short-time gate pass hai. Refresh token ghar ki chaabi hai, isliye use JavaScript padh hi nahi sakta. Har refresh par chaabi badal jaati hai. Agar purani chaabi dobara use hui, toh hum maan lete hain ki chori hui hai aur session band kar dete hain.

**Email ownership.** Staff confirm their email by opening the link and entering the password they registered with. Customers choose their password only after opening the link. Both rules stop someone from registering another person’s email and waiting for them to confirm it.

**CSRF.** Normal API calls use a Bearer header, which browsers never attach on their own. Only refresh and logout rely on the cookie. Those check the `Origin` header and require a custom `X-Deskora-Client` header.

**Cookies.** The staff cookie is limited to `/api/v1/auth`. Portal cookies are limited to `/api/v1/portal/{orgSlug}/auth`, so one browser can be signed in to several portals.

## Multi-tenant request flow



```mermaid
flowchart TB
    R[Request with Bearer token] --> V{Token valid, audience is staff?}
    V -->|no| E1[401]
    V -->|yes| S{Session active?}
    S -->|no| E1
    S -->|yes| M{Active membership for user and organization?}
    M -->|no| E2[403 WORKSPACE_ACCESS_DENIED]
    M -->|yes| C[Build context: organization, membership, role, teams]
    C --> P{Role has the permission?}
    P -->|no| E3[403 FORBIDDEN]
    P -->|yes| Z{Body and query valid?}
    Z -->|no| E4[422]
    Z -->|yes| Q[Scoped repository adds organizationId to every query]
    Q --> F{Record found in scope?}
    F -->|no| E5[404]
    F -->|yes| OK[Service runs, serializer shapes response]
```

Isolation has four layers, so one mistake does not become a leak:

1. **Context:** built only by middleware. Services receive it as their first argument.
2. **Scoped repository:** adds `organizationId` to every filter and insert, and refuses a filter that carries a different one.
3. **Mongoose guard:** a plugin on every tenant model throws if a query, update, count or aggregation has no `organizationId`.
4. **Tests:** a suite runs every tenant route as organization B against organization A’s records.

A few system tasks must look across tenants. Each one has a named scope, and the guard rejects any name not on this list:

| System scope | Used by | What it may read |
| --- | --- | --- |
| `own-memberships` | Workspace list and switching | Memberships of the signed-in user |
| `invitation-token` | Invitation preview and accept | One invitation by token hash |
| `sla-sweeper` | SLA job | Ticket and organization IDs that are due |
| `ticket-autoclose` | Auto-close job | Ticket and organization IDs that are due |
| `file-cleanup` | File cleanup job | Files that were never sent and are too old |
| `retention-purge` | Cleanup job | Expired records and organizations past the grace period |

**Workspace switching.** `POST /auth/switch-workspace` checks the membership and returns a new access token. Each tab keeps its own token and names its workspace when it refreshes. The server treats that name as a request and verifies the membership again.

**Simple Hinglish mein:** Socho ek building mein bahut saari companies hain. Token batata hai ki aap kis floor ke liye aaye ho, lekin guard har baar register mein check karta hai ki aap abhi bhi us company mein ho ya nahi. Isi register check ko hum membership lookup kehte hain.

## Real-time architecture

Messages are written through the REST API and saved first. The socket only announces what was already saved. So there is one write path, one set of permission checks, and nothing is lost when a socket drops.



```mermaid
sequenceDiagram
    participant C as Customer
    participant A as API
    participant D as MongoDB
    participant G as Agent
    C->>A: POST message with clientMessageId
    A->>A: check customer owns the ticket
    A->>D: transaction: message, ticket, SLA, activity
    A-->>C: 201 saved message
    A-->>G: socket event message.created to staff room
    A-->>C: socket event message.created to customer room
    A->>A: queue notification job
```

**Handshake:** the client sends the access token in the socket `auth` field. The server runs the same token, session and membership checks as HTTP. The client sends a fresh token before expiry, and the server disconnects sockets whose token has expired.

**Namespaces:** staff connect to `/staff` and customers to `/portal`. They share nothing, so a room of one never reaches the other.

**Rooms:** clients can ask only to open or leave a ticket. The server authorizes that and builds every room name itself.

| Room | Members |
| --- | --- |
| `org:{id}:staff`, `org:{id}:customers` | Everyone of that kind who is connected |
| `org:{id}:admins` | Owner and admins |
| `org:{id}:team:{teamId}` | Agents in the team |
| `org:{id}:member:{membershipId}` | All tabs of one staff member |
| `org:{id}:customer:{customerId}` | All tabs of one customer |
| `org:{id}:ticket:{ticketId}` in `/staff` | Staff viewing the ticket; receives notes |
| `org:{id}:ticket:{ticketId}` in `/portal` | The ticket’s customer, while viewing it; never receives notes |

| Event | Direction | Sent to |
| --- | --- | --- |
| `ticket.created`, `ticket.updated` | Server to client | Admins, team and assignee rooms |
| `ticket.removed` | Server to client | Old team or assignee after a transfer or deletion |
| `ticket.status_changed` | Server to client | Customer room, customer-safe fields only |
| `message.created` | Server to client | Ticket staff room; customer room too if public |
| `notification.created`, `notifications.read`, `ticket.read` | Server to client | Member or customer room |
| `presence.changed` | Server to client | For staff: all staff. For a customer: the ticket staff room |
| `typing.changed` | Server to client | Other people in the ticket |
| `ticket.open`, `ticket.leave` | Client to server | Joins or leaves after authorization |
| `typing.start`, `typing.stop` | Client to server | Not stored; rate limited |
| `auth.refresh` | Client to server | Replaces the socket’s token |

Typing in the note composer is shown to staff only. Presence uses Redis keys that expire after 60 seconds unless a heartbeat renews them. When someone’s role or teams change, the server closes their sockets, and they reconnect with new rooms.

## Background jobs

| Queue | Job | Trigger | Safe to run twice because |
| --- | --- | --- | --- |
| `events` | Create notifications | After a ticket, message or SLA breach is saved | Unique key of event and recipient |
| `email` | Send one email | Notification or account action | An email of a notification is marked as sent; the job ID is the notification ID |
| `sla` | Sweep due tickets, then evaluate each | Every minute | Update matches only if not yet warned or breached |
| `maintenance` | Auto-close resolved tickets | Every 15 minutes | Update matches only Resolved tickets |
| `maintenance` | Delete files that were never sent | Every hour | Deleting twice has no effect |
| `maintenance` | Purge expired data | Daily | Deleting twice has no effect |

- **SLA uses a sweeper, not one timer per ticket.** Due times are stored on the ticket, and a job checks an indexed field every minute. If Redis is wiped, the next sweep catches up. Precision is about one minute, which suits targets measured in minutes and hours.
- Jobs carry IDs, never message text or tokens. Email links are the exception: the raw one-time token is passed to the email job, which is removed at once on success or final failure.
- Failed jobs retry 5 times with exponential backoff. They then raise an error log and, unless they carry a token, stay in the failed set for 14 days.
- Schedules live in Redis. The worker checks them every minute and puts missing ones back.
- A worker in its own process passes live updates to the API through Redis publish and subscribe.
- Redis must use `noeviction`, and workers must close cleanly on shutdown, as the [BullMQ production guide](https://docs.bullmq.io/guide/going-to-production) requires.

**Known limit:** jobs are queued just after the database commit. If the process dies in between, a notification can be lost, but the message and ticket are safe. A transactional outbox would close this gap. It is left out of the MVP as extra complexity.

## SLA clock calculation

Each ticket has two clocks, first response and resolution. Each stores its target, the business minutes already used, and when it last started running.

```text
dueAt  = addBusinessMinutes(runningSince, targetMinutes - consumedMinutes)
warnAt = addBusinessMinutes(runningSince, targetMinutes * 0.8 - consumedMinutes)
```

| Event | Effect |
| --- | --- |
| Ticket created | Policy is copied to the ticket and both clocks start |
| First public staff reply | First response clock is met |
| Status becomes Pending | Running clocks add their used minutes and stop |
| Status leaves Pending | Unmet clocks start again |
| Status becomes Resolved | Resolution clock is met; the first response clock stops |
| Ticket reopened | Resolution clock continues from the minutes already used |
| Priority changed | Target changes, used minutes stay, due time is recalculated |

## File storage

1. The browser sends the file to the API with its Bearer token.
2. The API checks size, count, allowed type, and the real type from the file’s first bytes.
3. It uploads to Cloudinary with delivery type `authenticated`, under `deskora/{env}/{organizationId}/{attachmentId}/{file name}`. Without Cloudinary, which only development and tests may do, it saves the file in a local folder.
4. The message request then links the attachment ID. The file takes on the message’s visibility.
5. To download, the API checks access to the ticket and returns a signed link that expires after 5 minutes.

- Limits are 10 MB per file and 5 files per message. Allowed types are PNG, JPEG, WebP, GIF, PDF, TXT, CSV, DOCX and XLSX. HTML, SVG, archives and programs are refused.
- [Cloudinary’s `authenticated` type](https://cloudinary.com/documentation/control_access_to_media.md) requires a signature for the original and for every resized version. The `private` type leaves resized versions public by default.
- Uploads pass through the API rather than going straight to Cloudinary, because only then can the API check the real file type first. The cost is API memory, so parallel uploads are capped.
- Malware scanning is not included in the MVP. Files are always downloaded, never opened inside Deskora’s own pages.

## Error handling

Services throw typed errors with a code and status. One error handler turns them into the standard response. Unknown errors return `500 INTERNAL_ERROR` with a request ID, and the stack trace goes only to the log.
