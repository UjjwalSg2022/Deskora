# 1. The shared package is TypeScript source

**Decision:** `@deskora/shared` exports its `.ts` files directly and has no build step. Vite bundles it into the client, and tsup bundles it into the server.

**Why:** a change to an error code or schema is visible on both sides at once. There is no stale build to debug.

**Cost:** the package cannot be published to npm as it is. We do not plan to.
