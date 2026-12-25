# Tickets

How tickets, customers, categories and tags work, as built in Phase 4. Deadlines are described in [sla.md](sla.md). The endpoints are listed in [blueprint/06-api.md](blueprint/06-api.md), and the permission matrix is in [blueprint/03-permissions.md](blueprint/03-permissions.md). Replies and notes are in [conversations.md](conversations.md), files in [attachments.md](attachments.md), and the side of the customer in [portal.md](portal.md). Tenant isolation works as described in [workspaces.md](workspaces.md).

## The files

| File in `server/src/modules/`        | What it holds                                                      |
| ------------------------------------ | ------------------------------------------------------------------ |
| `tickets/ticket.service.ts`          | The rules: create, edit, assign, status, bulk, delete, history     |
| `tickets/ticket-writer.ts`           | The one way to save a ticket: with its clocks, version and history |
| `tickets/ticket-access.ts`           | Who may see a ticket, for notifications                            |
| `tickets/ticket-jobs.service.ts`     | What the jobs do: check deadlines, close, erase                    |
| `tickets/ticket.repository.ts`       | Every query, including who may see which ticket                    |
| `tickets/ticket.view.ts`             | Turns stored tickets into answers, with names loaded in batches    |
| `tickets/customer-ticket.service.ts` | What a customer may do: create, read and rate their own tickets    |
| `tickets/ticket-records.service.ts`  | What teams, members, customers and tags need from tickets          |
| `customers/`                         | People who ask for help. They are not staff users                  |
| `taxonomy/`                          | Categories and tags                                                |
| `shared/src/tickets.ts`              | Input rules, response types and the status table, for both sides   |

## Lifecycle

| From        | Can become                     |
| ----------- | ------------------------------ |
| Open        | In Progress, Pending, Resolved |
| In Progress | Open, Pending, Resolved        |
| Pending     | Open, In Progress, Resolved    |
| Resolved    | Open (reopened), Closed        |
| Closed      | Nothing. Closed is final       |

- In Progress needs an agent. If the agent goes away, the ticket becomes Open again.
- Resolving stores who solved it, in which team and after how many minutes, for the [reports](analytics.md).
- Resolving also stores when the ticket should close by itself. A job does that every 15 minutes.
- The table is `TICKET_TRANSITIONS` in the shared package. The API enforces it, and each ticket lists its `allowedTransitions`, so the screens never need their own copy.

**Simple Hinglish mein:** Ticket ka status ek fixed raaste par chalta hai, jaise courier parcel: "delivered" ke baad seedha "packing" nahi ho sakta. Yeh raasta ek hi table mein likha hai. API usi table se check karti hai aur screen bhi usi se button dikhayegi, isliye dono kabhi alag nahi honge.

## Who sees a ticket

Owners and admins see all tickets of the workspace. An agent sees a ticket if it is assigned to them or to one of their teams. For any other ticket the answer is 404, the same as for one that does not exist.

`visibleTo()` in the repository adds this rule to every read, so lists, searches, counts and history all follow it. A filter can only make the result smaller.

An agent sees a customer only through a ticket that they may see.

## Two people, one ticket

Each ticket has a `version`, which goes up with every change. A change must send the version it was made from. If someone else was faster, the answer is 409 `VERSION_CONFLICT` and nothing is saved.

**Simple Hinglish mein:** Do agents ne ek saath "Claim" dabaya. Dono ke paas version 1 tha. Pehle wale ka save hua aur version 2 ban gaya. Doosre wale ne bola "version 1 badlo", par ab version 1 hai hi nahi, isliye use 409 milta hai: "Load it again". Bina iske doosra agent pehle wale ka kaam chupchaap overwrite kar deta. Isko **optimistic locking** kehte hain.

Bulk actions send no version. They apply to whatever each ticket is at that moment.

## Assignment

- An agent can be assigned if they are active and belong to the ticket's team. Owners and admins can take any ticket.
- Moving a ticket to another team keeps its agent only if they work there too.
- When someone is removed, leaves, is suspended or leaves a team, the unresolved tickets they can no longer work on lose their agent. Resolved tickets keep the name.
- Archiving a team needs `moveTicketsToTeamId`. That team takes over the unresolved tickets and the categories that pointed to the old team.
- A ticket that is reopened or restored later goes to the default team if its own team is gone.

Assigning also touches the member's record. So if someone is assigned and removed at the same moment, MongoDB refuses one of the two and it runs again with the new facts.

## Rules worth knowing

- **Numbers** start at 1001 in each workspace and come from the `counters` collection. The number is taken before the transaction, because otherwise new tickets would wait for each other. If creating a ticket fails, its number is skipped.
- **A change and its history are one transaction.** So there is no change without an entry, and no entry without a change.
- **The history never holds a description.** It says only that the description changed.
- **A new ticket finds its customer by email.** The existing customer is linked, and a different name typed by the agent is ignored.
- **Bulk actions run one ticket at a time** and answer for each one. One failure does not undo the others.
- **Deleting is reversible.** The ticket disappears from every list, and owners and admins can restore it. A daily job erases it after 30 days.
- **Anonymising a customer** replaces the name and email, and removes phone and company. The audit log names customers by ID only, so no name stays behind there.
- **Deleting a tag** takes it off its tickets after the answer. That does not count as a change to them.

## Upgrading an existing database

New workspaces start with four categories. Give them to older workspaces with:

```sh
pnpm migrate:categories
```

It skips every workspace that already has a category, so it is safe to run again.

## Known limitations

- Search finds whole words, not parts of words: `invoice` does not find `invoices`. A list with a search and many matches is sorted in memory.
- Anonymising does not look for personal data inside a subject, a description or the reason of a block.
- If a ticket is created for a team at the very moment that the team is archived, it can stay in the archived team. Owners and admins still see it and can move it.
- The customer list of an agent first collects the IDs of all their customers. That is fine for thousands, but not for hundreds of thousands.
