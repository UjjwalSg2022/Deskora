# 2. Feature breakdown

The MVP is nine modules built in dependency order. The tenth, advanced features, starts only after the core is deployed and stable.

## Modules and subfeatures

| Module | MVP subfeatures | Later (Phase 12 or beyond) | Depends on |
| --- | --- | --- | --- |
| 1. Authentication | Register, verify email, login, logout, refresh rotation, forgot and reset password, change password, profile, session list and revoke | Two-factor, single sign-on, avatar upload | None |
| 2. Workspaces | Create, settings, switching, invitations, roles, ownership transfer, delete with 30-day grace | Plans, usage limits, branding | 1 |
| 3. Teams | Create, edit, archive, members, lead, default team | Skills and round-robin routing | 2 |
| 4. Tickets | Customers, categories, tags, create, list, filter, search, assign, status, bulk, activity, soft delete | Custom fields, merge, saved views | 2, 3 |
| 5. Conversations | Public replies, internal notes, live delivery, typing, presence, unread, attachments | Editing messages, mentions | 4 |
| 6. SLA | Policies, priority targets, business hours, pause, warnings, breaches, escalation | Holiday calendars, several calendars | 4, background jobs |
| 7. Notifications | In-app, email, preferences, read state | Browser push, digests | 4, 5, 6 |
| 8. Portal and knowledge base | Customer accounts, own tickets, articles, categories, drafts, search, article votes | Article versions, translations | 4, 5 |
| 9. Analytics | Overview, ticket trends, agents, teams, SLA, CSAT | Exports, scheduled reports | 4, 6, 8 |
| 10. Advanced | None | Canned responses, exports, billing, AI | 1 to 9 |

## Ticket lifecycle

Status changes are checked by the server against this table. Any other change returns `409 INVALID_TRANSITION`.

| From | Allowed to | Who or what causes it |
| --- | --- | --- |
| Open | In Progress, Pending, Resolved | Staff |
| In Progress | Open, Pending, Resolved | Staff; also moves to Open automatically when the agent is unassigned |
| Pending | Open, In Progress, Resolved | Staff; also moves to Open automatically when the customer replies |
| Resolved | Open, Closed | Staff; Open automatically when the customer replies; Closed automatically after 7 days |
| Closed | None | Final. The customer raises a new ticket instead |



```mermaid
stateDiagram-v2
    [*] --> Open: ticket created
    Open --> InProgress: agent starts work
    Open --> Pending: waiting on customer
    Open --> Resolved
    InProgress --> Open: released or unassigned
    InProgress --> Pending: waiting on customer
    InProgress --> Resolved
    Pending --> Open: customer replies
    Pending --> InProgress
    Pending --> Resolved
    Resolved --> Open: customer replies or staff reopens
    Resolved --> Closed: staff closes, or 7 days pass
    Closed --> [*]
```

Rules that go with the table:

- In Progress requires an assigned agent. Without one the server returns `409 ASSIGNEE_REQUIRED`.
- Every ticket always has a team. New tickets go to the category’s team, or to the workspace’s default team.
- A closed ticket accepts no messages, notes or edits.
- Reopening keeps the original SLA breach record and increases a reopen counter.

## User workflows

**Workspace setup**

1. The owner registers and verifies their email.
2. They create a workspace with a name, a permanent URL slug and a timezone.
3. Deskora creates a default team named General, four starter categories and one default SLA policy.
4. The owner invites agents and shares the portal link with customers.

**Ticket from the portal**

1. The customer registers on the workspace portal and sets a password from the emailed link.
2. They submit a subject, description, category and optional files. Priority starts at Medium, and only staff can change it.
3. The ticket gets the next number, a team and its SLA clocks. The team sees it live in the queue.
4. An agent claims it, replies, adds internal notes, and sets Pending while waiting for the customer.
5. A customer reply returns the ticket to Open and restarts the SLA clock.
6. The agent resolves it. The customer can rate it, or reply to reopen it.

**SLA escalation**

1. At 80% of the target time the assignee gets a warning. The team lead is warned if nobody is assigned.
2. At 100% the breach is recorded permanently.
3. The policy’s escalation runs: notify the lead, notify admins, and optionally raise the priority one level.

**Staff member leaves**

1. An admin removes the member.
2. Their sessions in that workspace stop working at once, and open sockets are closed.
3. Their unresolved tickets become unassigned but stay with the team. Past messages keep the author’s name.

## User stories and acceptance criteria

### Accounts and workspaces

**US-01. As a new owner, I want to create a workspace, so that my team has a private place to work.** (FR-01, FR-02)

- Given a verified user, when they submit a free slug, then the workspace, owner membership, default team, categories and SLA policy are all created, or none are.
  Phase 3 creates the first three. Categories follow in Phase 4 and the SLA policy in Phase 7, also for existing workspaces.
- Given a taken or reserved slug, then the form shows which field failed and nothing is created.
- Given an unverified user, then login is refused with a way to resend the email.

**US-02. As an admin, I want to invite an agent, so that they can start on the right team.** (FR-04)

- The invitation works once, expires after 7 days, and only for the invited email address.
- An admin can invite agents only. Only the owner can invite admins.
- Inviting an existing member returns `409 ALREADY_MEMBER`.

**US-03. As a user in two workspaces, I want to switch between them, so that I can work in each separately.** (FR-03)

- Two browser tabs can hold two different workspaces at the same time without mixing data.
- After removal from a workspace, the next request to it fails, even if the access token has not expired.

### Tickets and conversations

**US-04. As an agent, I want one queue of tickets I can act on, so that I know what to do next.** (FR-07, FR-09)

- The list shows only tickets assigned to me or to my teams.
- Filters and sorting are kept in the URL, so a view can be bookmarked.
- Opening a ticket outside my teams returns 404, not 403.

**US-05. As an agent, I want to claim a ticket, so that two people do not work on it.** (FR-07)

- When two agents claim at the same moment, one succeeds and the other gets `409 VERSION_CONFLICT` and sees the current owner.
- The claim appears in the activity history and in every open queue.

**US-06. As an agent, I want internal notes, so that I can ask colleagues for help privately.** (FR-11)

- Notes never appear in portal responses, customer sockets, customer emails, customer unread counts or customer attachment links.
- The note composer looks clearly different from the reply composer.

**US-07. As a customer, I want to follow my ticket, so that I do not have to ask again.** (FR-10, FR-16)

- I see my own tickets only, with status and public replies.
- A reply from support appears without refreshing the page, and is still there after a reload.
- If my connection drops, sending again does not create a duplicate message.

### SLA, knowledge base and reporting

**US-08. As an owner, I want SLA targets by priority, so that urgent issues are handled first.** (FR-13, FR-14)

- With business hours of 09:00 to 18:00, a 4-hour target on a ticket created at 16:00 on Friday falls due at 11:00 on Monday.
- Time spent in Pending does not count.
- Changing the policy affects new tickets only.

**US-09. As an admin, I want to publish help articles, so that customers can solve common problems.** (FR-18, FR-19)

- Drafts and internal articles return 404 on the public help center.
- Search returns articles from this workspace only.

**US-10. As an owner, I want a performance dashboard, so that I can staff the team properly.** (FR-21)

- Every number has a stated definition and respects the chosen date range and workspace timezone.
- An agent who calls the workspace analytics API gets 403.

**US-11. As a customer, I want to rate the support I received.** (FR-20)

- Rating is possible once per ticket, only after it is resolved, and only by the ticket’s customer.

**US-12. As an owner, I want an audit log, so that I can see who changed access or settings.** (FR-22)

- Role changes, invitations, removals, settings changes and deletions are recorded with actor, time and target.
- No screen or API can edit or delete an entry.

### Teams, notifications and files

**US-13. As an admin, I want to organize agents into teams, so that tickets reach the right people.** (FR-05)

- Adding an agent to a team shows them that team’s tickets without signing in again.
- An agent always has at least one team, and the default team cannot be archived.

**US-14. As an agent, I want to log a ticket for a customer who phoned, so that the request is tracked.** (FR-06)

- Entering an email that already exists in the workspace links the existing customer.
- When that customer later activates a portal account, they see the ticket.

**US-15. As an admin, I want status changes to follow the rules, so that reports can be trusted.** (FR-08)

- The screen offers only allowed changes, and the server refuses the rest.
- A customer reply on a Pending or Resolved ticket moves it to Open. A reply on a Closed ticket is refused with a link to raise a new one.

**US-16. As an agent, I want to see who is typing and what is unread, so that replies do not collide.** (FR-12)

- Reading a ticket in one tab clears its unread count in my other tabs.
- Someone who loses connection shows as offline within 60 seconds.

**US-17. As a user, I want to choose my notifications, so that I get only useful ones.** (FR-15)

- Turning off email for one type stops those emails and leaves the in-app notice unchanged.
- One event never creates two notices for the same person.

**US-18. As a customer, I want to attach a screenshot, so that support can see the problem.** (FR-17)

- A program renamed to `.png` is refused.
- A download link stops working after 5 minutes, and nobody without access to the ticket can request a new one.
