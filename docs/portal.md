# Customer portal

Every workspace has a portal at `/portal/<workspace address>`, as built in Phase 8. Anybody can read its help center. Customers log in there to send requests, talk to the team, exchange files and rate the answer. Articles are described in [knowledge-base.md](knowledge-base.md) and files in [attachments.md](attachments.md).

## Try it

1. Run `pnpm dev`, create a workspace at http://localhost:5173, and note its address, for example `acme`.
2. Open http://localhost:5173/portal/acme in a private window and choose **My requests**, then **Create an account**.
3. Open the email in Mailpit (http://localhost:8025), choose a password and send a request.
4. Answer it in the first window. Both windows show everything live.

## A customer is not a user

A person of staff has one account for all workspaces. A customer has an account in **one** workspace. The same email at two companies means two customers with two passwords, and neither company learns about the other.

|                | Staff                          | Customer                                                          |
| -------------- | ------------------------------ | ----------------------------------------------------------------- |
| Record         | `users` and `memberships`      | `customers`, with `organizationId`                                |
| Access token   | Signed with `JWT_STAFF_SECRET` | Signed with `JWT_PORTAL_SECRET`, only valid in its own portal     |
| Refresh cookie | Sent only to `/api/v1/auth`    | One for each portal, sent only to `/api/v1/portal/<address>/auth` |
| Live channel   | `/staff`                       | `/portal`                                                         |

So one browser can be signed in as staff and in several portals at once, and nothing mixes. Rotation, reuse detection and single-use links are the same code as for staff, see [authentication.md](authentication.md).

**Simple Hinglish mein:** Staff ka login office ke employee card jaisa hai: ek hi card, kai offices. Customer ka login dukaan ke membership card jaisa hai: har dukaan ka alag card. Ek dukaan ka card doosri dukaan mein chalta hi nahi, kyunki dono ki mohar (secret) aur jagah (cookie path) alag hai.

## From the first email to the login

1. The customer enters a name and an email. The answer is always the same, so nobody can find out who is a customer.
2. The link in the email works once, for 24 hours. The customer chooses a password there and is signed in.
3. If staff had already created this customer, the account joins that record. The earlier tickets are then in the list. The link proves that the email belongs to this person.

The name in the form is ignored for a customer who is already known. Blocking a customer ends all sessions at once. The login says that an account is blocked only after a correct password.

## What a customer sees

Portal answers are built from a list of allowed fields, in `tickets/portal-ticket.view.ts`. These stay inside the company:

- internal notes, their files, and any hint that there is a note
- deadlines, priority, team, tags and who changed what
- a category that is hidden from the portal
- anything of another customer. The answer is 404, the same as for something that does not exist

A customer cannot choose a priority, a team or an agent. The deadline starts like for any other ticket.

## Notifications and emails

| Event              | In the portal | Email                                                     |
| ------------------ | ------------- | --------------------------------------------------------- |
| The team answers   | Yes           | After one minute, unless the customer has read it by then |
| The status changes | Yes           | Only when the ticket is resolved                          |

An email names the ticket and links to it. It never contains the message. Customers can turn emails off under **My account**. A closed portal and a blocked customer get none.

## Rating

A customer can rate a ticket from 1 to 5 once, when it is resolved or closed. The rating is final. It is stored with the agent and the team of that moment, for the [reports](analytics.md), and the team sees it on the ticket and in the history.

## Opening and closing the portal

The owner closes the portal under **Settings, General**. Then every portal address answers 404 and live connections end. Customers and tickets stay.

Under **Categories and tags**, a category can be hidden, so that customers cannot choose it.

## Where the code is

| Place                                                      | Job                                                                               |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `server/src/modules/portal/`                               | Routes and login for customers. The rules are in the services that staff use, too |
| `server/src/modules/customers/customer-account.service.ts` | Password and activation of a customer                                             |
| `server/src/modules/tickets/customer-ticket.service.ts`    | What a customer may do with a ticket                                              |
| `client/src/app/portal-routes.ts`                          | The pages. They stand next to the staff app, not in it                            |
| `client/src/features/portal/`                              | Session, requests, live connection and pages                                      |
| `client/src/services/authorized-query.ts`                  | Requests with a token and its renewal, shared by staff and customers              |

Each portal has a Redux store of its own (`portal-store.ts`). Data of a customer cannot reach the staff app or another portal, although all of them run in one browser.

## Known limitations

- Someone who starts to sign up and never opens the email appears in the customer list of the staff.
- A customer cannot change their email or delete their account. They ask the team.
- There is no single login over several companies, as planned.
- An unfinished message is lost when the customer leaves the page.
- The help center is drawn in the browser, so search engines that do not run JavaScript cannot read it.
