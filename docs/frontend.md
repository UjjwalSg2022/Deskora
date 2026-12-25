# Frontend

The React app in `client/`. It covers sign-up and login, workspaces, members, teams, categories, tags, customers, tickets with their conversation and deadlines, SLA policies, business hours, notifications, articles, a dashboard, [reports](analytics.md), the audit log, and the [customer portal](portal.md).

## Structure

| Folder               | Holds                                                                                                                                                                 |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/`               | Routes, the store, and the providers around every page                                                                                                                |
| `features/`          | One folder for each subject, with its pages, its parts and its API calls (`ticket-api.ts`)                                                                            |
| `layouts/`           | The frame around pages: `AuthLayout` for login, `StaffLayout` with the navigation, `SettingsLayout` and `ReportsLayout` with their tabs, `PortalLayout` for customers |
| `components/ui/`     | Buttons, fields, dialogs, menus. They know nothing about Deskora's data                                                                                               |
| `components/shared/` | Page frames, forms, and the loading, empty and error states                                                                                                           |
| `services/`          | The one place that talks to the API                                                                                                                                   |

Pages load when someone opens them. Colours, shadows and corner sizes are CSS variables in `index.css`.

## What lives where

| Data                         | Place                                           | Why                                                            |
| ---------------------------- | ----------------------------------------------- | -------------------------------------------------------------- |
| Tickets, members and so on   | RTK Query cache                                 | It loads, shares and refreshes them, so pages keep no own copy |
| Access token                 | `session` slice, in memory only                 | Never in `localStorage`, where any script could read it        |
| Refresh token                | HTTP-only cookie                                | JavaScript cannot read it at all                               |
| Workspace and ticket filters | The address, such as `?view=mine&priority=high` | Reload, back button and shared links work                      |
| Period and team of a report  | The address, such as `?period=7d`               | The same, and they stay from one report to the next            |
| Unfinished messages          | `drafts` slice, in memory only                  | A look at another ticket does not lose them                    |
| The live connection          | `features/live/`, one for each tab              | See [conversations.md](conversations.md)                       |
| What someone types           | React Hook Form, with the schemas of `shared/`  | The same rules and messages as the API                         |

## A request from start to end

1. A page calls a hook such as `useGetTicketQuery`.
2. `services/base-query.ts` adds the access token. Its work is in `authorized-query.ts`, which the portal uses with the session of the customer.
3. If the API answers `UNAUTHENTICATED`, the token has expired. The app gets a new one with the refresh cookie and sends the request once more. Requests that fail together share one refresh, and only one tab refreshes at a time.
4. If the refresh is refused, the session is over and the login page says so. After login the person returns to the page they were on. If only the connection failed, they stay logged in.

Two rules protect data when people or workspaces change in a tab:

- A request is **never repeated for another person or workspace** than the one it was made for.
- All loaded data is **dropped** when the person or the workspace changes.

**Simple Hinglish mein:** Access token ek 15-minute ka gate pass hai jo sirf browser ki memory mein rehta hai. Pass expire ho jaye toh app chupchaap refresh cookie dikha kar naya pass le leti hai aur wahi request dobara bhejti hai, user ko pata bhi nahi chalta. Agar paanch requests ek saath fail hon, toh bhi naya pass sirf ek baar banta hai. Aur agar beech mein user ya workspace badal gaya, toh purani request dobara nahi jaati, warna ek company ka kaam doosri company mein ho sakta tha.

## Which workspace a tab shows

The address decides: `/app/acme/tickets` is Acme. If the token belongs to another workspace, `WorkspaceGate` first asks the API for the right token and shows nothing until it arrives. So two tabs can show two workspaces.

## Roles

`useWorkspace().can('tickets.delete')` answers from the permissions that the API sent. It only decides what to **show**. The API checks every request again, so calling it without our screens gives nobody more rights.

If the API refuses something, the app reads the permissions again, because the role may have just changed.

**Simple Hinglish mein:** Frontend ka role check sirf dukaan ka signboard hai, taala nahi. Button chhupane se security nahi aati. Asli taala backend par hai, jo har request par check karta hai.

## When two people change one ticket

Open pages show the changes of others live. For two changes in the same moment, every change sends the `version` that was on the screen. If someone else was faster, the API refuses, the page loads the new state and a message says so. The form for subject and description keeps the text, and lets the person decide whether to save it over the other change.

## Keyboard shortcuts

| Key       | Does                         |
| --------- | ---------------------------- |
| `c`       | Create a ticket              |
| `j` / `k` | Next / previous ticket       |
| `a`       | Assign the open ticket to me |
| `r`       | Reply to the customer        |
| `n`       | Write an internal note       |
| `/`       | Search                       |
| `?`       | Show the shortcuts           |

They rest while someone types or a dialog is open.

## Live updates

Below `LiveProvider`, `useLive()` gives the connection and its state, and `usePolling()` decides how often a query asks by itself: every 5 minutes with a connection, every 30 seconds without. How news reaches the pages is described in [conversations.md](conversations.md).

## How to add a page

1. Add the API calls to `features/<subject>/<subject>-api.ts` with `baseApi.injectEndpoints`. Say which tags a query provides and which a change invalidates.
2. Write the page in the same folder. Use `Page`, and give it a loading, an empty and an error state.
3. Add the route in `app/routes.tsx` with `lazy`. For a settings page, add it to `features/workspace/settings-pages.ts` with the permission it needs.
4. Test what a person sees, with `openApp()` and `signIn()` from `client/tests/support.tsx`. For the portal use `signInCustomer()` from `portal-support.tsx`.

A page of the portal goes into `app/portal-routes.ts`. Use `usePortal().to()` for its links, and never import `baseApi` there, because that is the session of the staff.

## Tests

- **Component tests** (`client/tests`) run the real app with a fake API: forms, protected pages, roles, token refresh, version conflicts, conversations, live updates, empty and error states.
- **Browser tests** (`e2e/`) run the built app against the real API, database and inbox. Run them with `pnpm e2e`. They use ports 5174 and 4100 and their own database, so `pnpm dev` can keep running. The first time, run `pnpm e2e:install` to download the browsers. For one browser only: `pnpm e2e --project chromium`.

The browser tests also check the main pages with axe. That finds many accessibility problems, but not all of them.

## Known limitations

- Agents do not see who the admins are, so an agent can give a ticket to members of its team only.
- Deadlines are counted with the clock of the person's device, and checked by the server. A device with a wrong clock shows a wrong "in 12 min".
- The keyboard shortcuts cannot be turned off yet.
- The first download is about 180 kB compressed. Phase 10 measures and reduces it.
- English only, and no dark mode, as planned.
