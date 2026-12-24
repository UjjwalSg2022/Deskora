# Workspaces and tenant isolation

How several companies share one Deskora without seeing each other, as built in Phase 3. The endpoints are listed in [blueprint/06-api.md](blueprint/06-api.md) and the permission matrix is in [blueprint/03-permissions.md](blueprint/03-permissions.md).

"Workspace" is the word in the interface and the API. In the database the same thing is an `organization`, and everything it owns carries its `organizationId`.

## What happens on a request

`GET /api/v1/teams` with a Bearer token goes through these steps:

| Step                                                                 | File                                           | If it fails                         |
| -------------------------------------------------------------------- | ---------------------------------------------- | ----------------------------------- |
| 1. The token is valid and its session is active                      | `middlewares/authenticate.ts`                  | 401 `UNAUTHENTICATED`               |
| 2. The person has an active membership in the workspace of the token | `middlewares/guards.ts`                        | 403 `WORKSPACE_ACCESS_DENIED`       |
| 3. A workspace ID in the path equals the one in the token            | `middlewares/guards.ts`                        | 404 `NOT_FOUND`                     |
| 4. The workspace is active, or the request only reads                | `middlewares/guards.ts`                        | 403 `WORKSPACE_READ_ONLY`           |
| 5. The role has the permission                                       | `tenancy/tenant-context.ts`                    | 403 `FORBIDDEN`                     |
| 6. The input is valid                                                | `middlewares/validate.ts`                      | 422 `VALIDATION_ERROR`              |
| 7. The query runs inside this organization                           | `tenancy/scoped.ts`, `tenancy/tenant-guard.ts` | 404, as if the record did not exist |

Steps 2 to 4 read the database on every request. So a removed member, a changed role or a closed workspace counts on the very next request, although the token is still valid.

**Simple Hinglish mein:** Token ek visitor pass hai jis par company ka naam likha hai. Lekin guard sirf pass dekh kar andar nahi jaane deta. Woh har baar register mein check karta hai ki aap abhi bhi us company mein ho ya nahi, aur aapka role kya hai. Isliye kisi ko hataate hi uska access usi second band ho jaata hai.

## Four layers of isolation

One forgotten line must not become a data leak, so the layers do not depend on each other.

1. **Context.** Only the guard builds a `TenantContext`, from the database. Services take it as their first argument.
2. **Scoped access.** Repositories use `scoped(Model, tenant)`, which adds `organizationId` to every filter and every new document.
3. **Mongoose guard.** Every tenant schema has the `tenantGuard` plugin. A query without exactly one organization throws an error, and so does an aggregation that reaches into another collection.
4. **Tests.** `tests/isolation.test.ts` calls every tenant route as organization B with the IDs of organization A. It fails if a new route is not added to it.

**Simple Hinglish mein:** Agar developer query mein `organizationId` lagana bhool jaaye, toh layer 2 khud laga deti hai. Agar koi layer 2 ko bypass kare, toh layer 3 query ko error de kar rok deti hai. Galti ka result "error" hota hai, "dusri company ka data" nahi.

Two queries must work without knowing the organization first: listing your own memberships, and opening an invitation link. Each uses a named system scope, and the guard refuses any other name.

### Adding a tenant collection

1. Spread `tenantField` into the schema and add `schema.plugin(tenantGuard)`. A test fails if one of the two is missing.
2. Use `scoped()` in its repository.
3. Protect its routes with `inWorkspace('permission')`.
4. Add the routes to `tests/isolation.test.ts`.

## Rules worth knowing

- **One owner, always.** A unique index in MongoDB allows one membership with the role `owner` per organization. Transferring ownership first makes the old owner an admin and then promotes the new one, in one transaction.
- **Each tab has its own workspace.** The access token names the workspace, and each tab names its own when it refreshes. If a tab's workspace is gone, it gets no workspace. It never moves to another one by itself, because the person would act on the wrong company's data.
- **Invitations prove the email.** A new person sets a name and password and is verified at once. An existing account must be signed in, because a forwarded email should not open someone's account.
- **Invitations end with their sender's power.** Removing, suspending or demoting someone revokes the open invitations they sent.
- **The same answer for "not yours" and "does not exist".** Otherwise IDs could be tested to learn about other companies.
- **Agents see names and teams of colleagues only.** They cannot filter by role or status, or search by email, because the filter would reveal what the list hides.
- **Every agent has a team.** The API refuses to take away the last one, even when two requests remove two teams at the same moment.
- **Changes and their audit entries are saved together.** `audit.record()` runs in the same transaction. There is no code to edit or delete an entry. The screen to read them comes in Phase 9.
- **The workspace name appears in emails to strangers.** So it cannot contain a web address, it is escaped, and invitations are limited to 50 a day per workspace.

## Known limitations

- There are no screens yet. The link in an invitation email opens "Page not found" until Phase 5.
- A workspace is closed for 30 days after a delete request, but nothing erases it afterwards until the cleanup job of Phase 7. Until then the owner can still restore it after 30 days.
- New workspaces do not get starter categories and an SLA policy yet. Phases 4 and 7 add them, also to workspaces that already exist.
- `portalEnabled`, `autoCloseDays` and business hours are saved, but nothing uses them before Phases 4, 7 and 8.
- Only the operator can suspend a workspace, directly in the database.
