# Deskora

Deskora is a multi-tenant customer support platform: tickets, real-time conversations, SLAs, a knowledge base and reports, with strict separation between organizations.

**Status: Phase 9 of 12, analytics and reports.** People can sign up, create a workspace, invite colleagues, and work on tickets in the browser: reply, write internal notes, and see new messages, typing and changes live. Every ticket has deadlines that the server watches, and people get notifications in the app and by email. Each workspace's data stays apart. Customers have a portal with a help center, where they send requests, add files, follow the answers and rate them. Owners and admins see reports on speed, promises and satisfaction, and the owner has an audit log. The full plan is in [docs/blueprint](docs/blueprint/00-overview.md).

## Stack

| Part      | Technology                                                                                                           |
| --------- | -------------------------------------------------------------------------------------------------------------------- |
| `client/` | React 19, Vite, Tailwind CSS 4, Redux Toolkit with RTK Query, React Router, React Hook Form, Radix, Motion, Recharts |
| `server/` | Node.js 24, Express 5, Socket.io, MongoDB with Mongoose, Redis, BullMQ, Luxon, Zod, Argon2id, Pino                   |
| `shared/` | Input rules, permission matrix, error codes and response types used by both                                          |
| `e2e/`    | Browser tests with Playwright and axe                                                                                |
| Tests     | Vitest, Supertest, React Testing Library, MSW                                                                        |

## Run it locally

You need [Node.js 24](https://nodejs.org), pnpm 12 (`npm install -g pnpm@12`) and [Docker Desktop](https://www.docker.com/products/docker-desktop/), which must be running.

```sh
pnpm install
cp server/.env.example server/.env
pnpm services:up
pnpm dev
```

| Address                                   | What you see                                                     |
| ----------------------------------------- | ---------------------------------------------------------------- |
| http://localhost:5173                     | The app. Start with "Create your workspace"                      |
| http://localhost:4000/api/v1/health/ready | `{"data":{"status":"ok"}}`                                       |
| http://localhost:8025                     | Mailpit, the local inbox. Every email Deskora sends arrives here |

**Try it:** sign up at http://localhost:5173 with any address, such as `you@example.com`. Open the confirmation email in Mailpit, create a workspace, invite a second address, and open that invitation in a private window. No real email is sent.

**Be the customer:** open `http://localhost:5173/portal/<workspace address>` in a private window, for example `/portal/acme`. Create an account there with another address, open the email in Mailpit, and send a request with a file. It appears in the first window at once. Answer it, write an internal note that the customer never sees, resolve it, and rate the answer as the customer.

**Try a deadline:** `pnpm demo:sla` creates a ticket, moves its clock back by an hour and waits for the job. After at most about a minute you see the breach, the higher priority and the notification, and the email in Mailpit.

**See the reports:** `pnpm demo:reports` creates a workspace with a few months of invented tickets, and prints a login for it.

The demos show the API without the screens. Keep `pnpm dev` running and run `pnpm demo:tickets` in a second terminal. That takes one ticket from creation to closing, tries the mistakes that Deskora refuses, and prints each request with its answer. `pnpm demo:conversations` shows a conversation from both sides, `pnpm demo:workspaces` does the same for two companies that cannot reach each other, and `pnpm demo:auth` for sign-up, sessions and passwords.

## Commands

| Command                                | What it does                                                                                                   |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                             | Runs the API and client, and reloads on changes                                                                |
| `pnpm test`                            | Runs all tests. Needs `pnpm services:up` first                                                                 |
| `pnpm e2e:install`                     | Downloads the browsers for the browser tests. Needed once                                                      |
| `pnpm e2e`                             | Runs the browser tests in Chromium, Firefox and WebKit. Needs `pnpm services:up` first                         |
| `pnpm demo:auth`                       | Walks through the authentication API and prints every step                                                     |
| `pnpm demo:workspaces`                 | Walks through workspaces, invitations, roles and isolation                                                     |
| `pnpm demo:tickets`                    | Walks through the life of a ticket                                                                             |
| `pnpm demo:conversations`              | Walks through replies, notes and live updates, from both sides                                                 |
| `pnpm demo:sla`                        | Lets a ticket miss its deadline, and shows what happens                                                        |
| `pnpm demo:reports`                    | Creates a workspace full of invented tickets, to look at the reports                                           |
| `pnpm migrate:categories`              | Adds starter categories to workspaces from before Phase 4                                                      |
| `pnpm migrate:sla`                     | Adds the default SLA policy to workspaces from before Phase 7                                                  |
| `pnpm dev:worker`, `pnpm start:worker` | Runs the background jobs in a process of their own. Needs `RUN_WORKER_IN_API=false`                            |
| `pnpm check`                           | Format, lint, types, tests and build: the same checks as CI, except the browser tests and the dependency audit |
| `pnpm format`                          | Formats every file                                                                                             |
| `pnpm build` then `pnpm start`         | Runs the built API                                                                                             |
| `pnpm services:down`                   | Stops MongoDB, Redis and Mailpit, and keeps their data                                                         |

Tests use the `deskora_test` database and Redis index 1, so they never touch development data. The browser tests use `deskora_e2e` and index 2.

## Environment variables

The server checks these at startup and stops with a list of problems if any are wrong.

| Variable                                                               | Required      | Meaning                                                                            |
| ---------------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------- |
| `NODE_ENV`                                                             | Yes           | `development`, `test` or `production`                                              |
| `PORT`                                                                 | No, 4000      | API port                                                                           |
| `LOG_LEVEL`                                                            | No, `info`    | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`                     |
| `ALLOWED_ORIGINS`                                                      | Yes           | Comma-separated websites that may call the API from a browser                      |
| `MONGODB_URI`                                                          | Yes           | Must point to a replica set, because transactions need one                         |
| `REDIS_URL`                                                            | Yes           | `redis://` or `rediss://`                                                          |
| `APP_URL`                                                              | Yes           | Address of the web app. Links in emails start with it                              |
| `RUN_WORKER_IN_API`                                                    | No, `true`    | `false` if you start the worker as a process of its own                            |
| `JWT_STAFF_SECRET`                                                     | Yes           | Signs access tokens. At least 32 characters; production refuses the example value  |
| `JWT_PORTAL_SECRET`                                                    | Yes           | Signs the access tokens of customers. Same rules, and it must be a different value |
| `SMTP_HOST`                                                            | Yes           | Mail server                                                                        |
| `SMTP_PORT`                                                            | No, 587       | Mail server port                                                                   |
| `SMTP_USER`, `SMTP_PASS`                                               | No            | Mail server login. Set both or neither                                             |
| `MAIL_FROM`                                                            | Yes           | Sender, such as `Deskora <no-reply@example.com>`                                   |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | In production | File storage. Set all three or none                                                |
| `FILES_DIR`                                                            | No, `.files`  | Folder for uploaded files when Cloudinary is not set                               |
| `VITE_API_URL`                                                         | No            | Client only. Leave empty to use the same origin                                    |
| `VITE_SOCKET_URL`                                                      | No            | Client only. Where live updates connect to. Leave empty to use `VITE_API_URL`      |

`.env` files are ignored by Git. Only the `.env.example` files are committed, and they hold no secrets.

## Documentation

- [Architecture as built](docs/architecture.md)
- [Authentication](docs/authentication.md): how sign-in works and why
- [Workspaces and tenant isolation](docs/workspaces.md): how companies are kept apart, and how to add a tenant collection
- [Tickets](docs/tickets.md): lifecycle, assignment, visibility and history
- [Conversations and live updates](docs/conversations.md): messages, notes, sockets, unread, typing and presence
- [Customer portal](docs/portal.md): customer accounts, what customers see, notifications and ratings
- [Knowledge base](docs/knowledge-base.md): articles, the help center and votes
- [Attachments](docs/attachments.md): uploads, checks, private downloads and Cloudinary
- [SLA](docs/sla.md): policies, business hours, clocks and breaches
- [Background jobs and notifications](docs/background-jobs.md): queues, the worker, emails and what happens without Redis
- [Reports and the audit log](docs/analytics.md): what each number means, who sees it and how it is counted
- [Frontend](docs/frontend.md): how the screens are built, sessions, roles and shortcuts
- [Blueprint](docs/blueprint/00-overview.md): requirements, permissions, database, API and delivery plan
- [Decisions](docs/decisions)

## Git workflow

Work on a short branch such as `feat/auth-login`, open a pull request, wait for CI, then squash-merge. Commit messages follow [Conventional Commits](https://www.conventionalcommits.org), for example `feat(auth): rotate refresh tokens`.

## Troubleshooting

| Problem                                  | Fix                                                                |
| ---------------------------------------- | ------------------------------------------------------------------ |
| `Invalid environment variables`          | Copy the missing lines from `server/.env.example` to `server/.env` |
| `429 RATE_LIMITED` while testing by hand | `docker compose exec redis redis-cli flushdb`                      |
| `Startup failed` with a connection error | Start Docker Desktop, then run `pnpm services:up`                  |
| Port already in use                      | Stop the other program using 4000, 5173, 6379, 27017, 1025 or 8025 |
