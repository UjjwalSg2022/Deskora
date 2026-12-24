# 3. API tests use real MongoDB and Redis

**Decision:** server tests connect to the services in `docker-compose.yml`, locally and in CI. They are not mocked.

**Why:** tenant isolation, unique indexes, transactions and rate limits depend on how the database really behaves. A mock would pass while production fails.

**Cost:** Docker must be running before `pnpm test`.
