# 4. Tenant isolation in the application, with a guard in Mongoose

**Decision:** all organizations share one database and its collections. Repositories go through `scoped()`, and a Mongoose plugin throws an error for any query on tenant data without exactly one `organizationId`.

**Why not one database per organization:** every organization would need its own connections, indexes and migrations. That is expensive for many small customers, and switching workspaces becomes harder.

**Why a guard as well:** MongoDB has no row-level security. A forgotten filter would return everybody's data and no one would notice. With the guard, the same mistake is an error in the first test that runs the query.

**Cost:** `$lookup` and similar stages are refused on tenant collections, so related records are loaded with a second scoped query. If a report in Phase 9 needs `$lookup`, the guard must first learn to check the inner pipeline.

**Limit:** the guard does not see queries that use the MongoDB driver directly through `Model.collection`. Application code must not do that. Tests do, to look at the data from outside.
