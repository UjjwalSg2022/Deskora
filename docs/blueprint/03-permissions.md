# 3. Roles and permissions

Every request passes three server checks: which organization, which permission, and which record. Hiding a button in the UI is a convenience and never counts as security.

## Who can hold a role

| Role | Stored as | Limit |
| --- | --- | --- |
| Owner | `memberships.role = owner` | Exactly one per organization |
| Admin | `memberships.role = admin` | Any number |
| Agent | `memberships.role = agent`, plus the teams they belong to | Any number |
| Team lead | `teams.leadMembershipId`; not a role of its own | One per team |
| Customer | A separate `customers` record with its own login | Per organization |

A role belongs to a membership, not to a user. The same person can be an owner in one workspace and an agent in another. Customers are never staff users, so a customer token cannot be accepted by a staff route.

## Staff permission matrix

“Scoped” means the permission is held, but only for records in the agent’s scope, defined below.

| Permission | Owner | Admin | Agent |
| --- | --- | --- | --- |
| `org.read` | Yes | Yes | Yes |
| `org.update` | Yes | No | No |
| `org.delete` | Yes | No | No |
| `org.transfer` | Yes | No | No |
| `members.read` | Yes | Yes | Yes, names and presence only |
| `members.invite` | Yes | Agents only | No |
| `members.manage` | Yes | Agents only | No |
| `members.manage_admins` | Yes | No | No |
| `teams.read` | Yes | Yes | Yes |
| `teams.manage` | Yes | Yes | No |
| `customers.read` | Yes | Yes | Scoped |
| `customers.write` | Yes | Yes | Scoped |
| `customers.block` | Yes | Yes | No |
| `customers.delete` | Yes | Yes | No |
| `taxonomy.read` | Yes | Yes | Yes |
| `taxonomy.manage` | Yes | Yes | No |
| `tickets.read` | Yes | Yes | Scoped |
| `tickets.create` | Yes | Yes | Yes |
| `tickets.update` | Yes | Yes | Scoped |
| `tickets.assign` | Yes | Yes | Scoped |
| `tickets.change_status` | Yes | Yes | Scoped |
| `tickets.bulk` | Yes | Yes | Scoped, checked per ticket |
| `tickets.delete` | Yes | Yes | No |
| `messages.read` | Yes | Yes | Scoped |
| `messages.reply` | Yes | Yes | Scoped |
| `messages.note` | Yes | Yes | Scoped |
| `attachments.read` | Yes | Yes | Scoped |
| `attachments.upload` | Yes | Yes | Yes |
| `sla.read` | Yes | Yes | Yes |
| `sla.manage` | Yes | If the owner allows it | No |
| `articles.read` | Yes | Yes | Published only |
| `articles.manage` | Yes | Yes | No |
| `analytics.org` | Yes | Yes | No |
| `analytics.team` | Yes | Yes | Teams they lead |
| `analytics.self` | Yes | Yes | Yes |
| `notifications.self` | Yes | Yes | Yes |
| `audit.read` | Yes | No | No |
| `canned.read` (Phase 12) | Yes | Yes | Yes |
| `canned.manage` (Phase 12) | Yes | Yes | No |

`members.manage` covers other people only: a change to your own membership returns `409 CANNOT_CHANGE_SELF`.

The matrix becomes one constant, `ROLE_PERMISSIONS`, in the shared package. The server enforces it, the client uses it to hide controls, and a test checks every cell.

## Agent scope

An agent can reach a ticket when it is assigned to them or to one of their teams:

```text
organizationId = current organization
AND deletedAt is null
AND (assignedAgentId = my membership OR assignedTeamId is one of my teams)
```

- **Customers:** an agent sees a customer who has at least one ticket in the agent’s scope.
- **Assignment:** an agent can claim a ticket, hand it to another member of the ticket’s team, or transfer it to another team. After a transfer they may lose access.
- **Valid assignee:** the agent must be an active member of the ticket’s team. Owners and admins can be assigned to any ticket.
- **Team leads:** they have agent permissions plus analytics for the teams they lead.

## Customer permissions

Customers have no permission strings. Portal routes accept only customer tokens and always filter by both the organization and the customer’s own ID.

| Action | Allowed | Condition |
| --- | --- | --- |
| Create a ticket | Yes | Account active and not blocked |
| View a ticket and its public messages | Yes | Own ticket |
| Reply | Yes | Own ticket, not Closed |
| Upload and download files | Yes | Own ticket, public files only |
| Set status, priority, team or agent | No | Replying is the only way to reopen |
| See internal notes, activity, SLA or agent email | No | Left out of the response entirely |
| Read articles | Yes | Published and public; no login needed |
| Vote on an article | Yes | Once per customer or visitor |
| Rate a ticket | Yes | Own ticket, Resolved or Closed, once |
| Edit own profile and notification settings | Yes | Own account |

## Rules that a role table cannot show

- Nobody can change their own role or suspend themselves.
- An admin cannot invite, change or remove another admin, although all admins appear in the member list.
- The owner cannot leave or be removed. They must transfer ownership first, and confirm their password.
- Removing or demoting someone takes effect on their next request, because the role is read from the database and not from the token.
- Removing, suspending or demoting someone revokes the open invitations they sent.
- Agents cannot filter members by role or status, or search them by email, because the list hides those fields from them.
- The setting `settings.adminsCanManageSla` controls `sla.manage` for admins. It is on by default.

## Tenant-level access rules

1. The organization comes from the verified access token and is then confirmed by an active membership, or an active customer, on every request.
2. An organization ID in a path, query or body is never proof of access. When a path carries one, it must equal the verified organization.
3. IDs in a request body, such as a team, agent, category or customer, are looked up within the organization before they are used.
4. A record in another organization returns `404`, so the response does not reveal that it exists.
5. A record in the same organization that the caller lacks the permission for returns `403`. A ticket outside an agent’s scope returns `404`.
6. A suspended organization is read-only for staff and closed to customers. An organization pending deletion is closed to everyone except its owner, who can restore it.

## Tenant isolation by resource

| Resource | API | Socket | Background job | File access |
| --- | --- | --- | --- | --- |
| Memberships, teams | Scoped repository | Rooms rebuilt when teams change | Not used | Not used |
| Customers | Scoped repository, own-ID filter in portal | Own room only | IDs carry organization | Not used |
| Tickets, activity | Scoped repository plus agent scope | Team, member and ticket rooms | Job loads by organization and ID | Not used |
| Messages | Reached only through an authorized ticket | Separate staff and customer rooms | Email job rechecks visibility | Not used |
| Attachments | Authorized through their ticket | Metadata only | Cleanup by organization and ID | Signed link, 5 minutes |
| SLA policies | Scoped repository | Not used | Sweeper returns IDs, then scoped load | Not used |
| Notifications | Scoped, plus recipient filter | Member or customer room | Recipient checked in organization | Not used |
| Knowledge base | Scoped; portal by slug and published filter | Not used | Not used | Not used |
| Analytics | First pipeline stage matches organization | Not used | Not used | Cache key has organization |
| Audit logs | Scoped, owner only | Not used | Retention cleanup | Not used |
