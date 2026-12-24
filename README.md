# Deskora

Deskora is a multi-tenant customer support platform: tickets, real-time conversations, SLAs, a knowledge base and reports, with strict separation between organizations.

**Status: Phase 4 of 12, ticket backend.** The API covers accounts and sessions, workspaces with roles and teams, and tickets with customers, categories, tags, assignment, a status lifecycle, search, bulk actions and history. It keeps every workspace's data apart. The screens come in Phase 5, so for now you try it with `pnpm demo:tickets`. The full plan is in [docs/blueprint](docs/blueprint/00-overview.md).

## Stack

| Part      | Technology                                                                  |
| --------- | --------------------------------------------------------------------------- |
| `client/` | React 19, Vite, Tailwind CSS 4, Redux Toolkit with RTK Query, React Router  |
| `server/` | Node.js 24, Express 5, MongoDB with Mongoose, Redis, Zod, Argon2id, Pino    |
| `shared/` | Input rules, permission matrix, error codes and response types used by both |
| Tests     | Vitest, Supertest, React Testing Library, MSW                               |

## Run it locally

You need [Node.js 24](https://nodejs.org), pnpm 12 (`npm install -g pnpm@12`) and [Docker Desktop](https://www.docker.com/products/docker-desktop/), which must be running.

```sh
pnpm install
cp server/.env.example server/.env
pnpm services:up
pnpm dev
```

| Address                                   | What you see                                                         |
| ----------------------------------------- | -------------------------------------------------------------------- |
| http://localhost:5173                     | Client. System status should say "API, database and Redis are ready" |
| http://localhost:4000/api/v1/health/ready | `{"data":{"status":"ok"}}`                                           |
| http://localhost:8025                     | Mailpit, the local inbox. Every email Deskora sends arrives here     |

To see it work, keep `pnpm dev` running and run `pnpm demo:tickets` in a second terminal. It takes one ticket from creation to closing, tries the mistakes that Deskora refuses, and prints each request with its answer. `pnpm demo:workspaces` does the same for two companies that cannot reach each other, and `pnpm demo:auth` for sign-up, sessions and passwords.

## Commands

| Command                        | What it does                                                                             |
| ------------------------------ | ---------------------------------------------------------------------------------------- |
| `pnpm dev`                     | Runs the API and client, and reloads on changes                                          |
| `pnpm test`                    | Runs all tests. Needs `pnpm services:up` first                                           |
| `pnpm demo:auth`               | Walks through the authentication API and prints every step                               |
| `pnpm demo:workspaces`         | Walks through workspaces, invitations, roles and isolation                               |
| `pnpm demo:tickets`            | Walks through the life of a ticket                                                       |
| `pnpm migrate:categories`      | Adds starter categories to workspaces from before Phase 4                                |
| `pnpm check`                   | Format, lint, types, tests and build: the same checks as CI, except the dependency audit |
| `pnpm format`                  | Formats every file                                                                       |
| `pnpm build` then `pnpm start` | Runs the built API                                                                       |
| `pnpm services:down`           | Stops MongoDB, Redis and Mailpit, and keeps their data                                   |

Tests use the `deskora_test` database and Redis index 1, so they never touch development data.

## Environment variables

The server checks these at startup and stops with a list of problems if any are wrong.

| Variable                 | Required   | Meaning                                                                           |
| ------------------------ | ---------- | --------------------------------------------------------------------------------- |
| `NODE_ENV`               | Yes        | `development`, `test` or `production`                                             |
| `PORT`                   | No, 4000   | API port                                                                          |
| `LOG_LEVEL`              | No, `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`                    |
| `ALLOWED_ORIGINS`        | Yes        | Comma-separated websites that may call the API from a browser                     |
| `MONGODB_URI`            | Yes        | Must point to a replica set, because transactions need one                        |
| `REDIS_URL`              | Yes        | `redis://` or `rediss://`                                                         |
| `APP_URL`                | Yes        | Address of the web app. Links in emails start with it                             |
| `JWT_STAFF_SECRET`       | Yes        | Signs access tokens. At least 32 characters; production refuses the example value |
| `SMTP_HOST`              | Yes        | Mail server                                                                       |
| `SMTP_PORT`              | No, 587    | Mail server port                                                                  |
| `SMTP_USER`, `SMTP_PASS` | No         | Mail server login. Set both or neither                                            |
| `MAIL_FROM`              | Yes        | Sender, such as `Deskora <no-reply@example.com>`                                  |
| `VITE_API_URL`           | No         | Client only. Leave empty to use the same origin                                   |

`.env` files are ignored by Git. Only the `.env.example` files are committed, and they hold no secrets.

## Documentation

- [Architecture as built](docs/architecture.md)
- [Authentication](docs/authentication.md): how sign-in works and why
- [Workspaces and tenant isolation](docs/workspaces.md): how companies are kept apart, and how to add a tenant collection
- [Tickets](docs/tickets.md): lifecycle, assignment, visibility and history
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
