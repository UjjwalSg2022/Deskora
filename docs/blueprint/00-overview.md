# Deskora Phase 0 blueprint

Written and approved on 24 December 2026. This copy is kept up to date with the code.

Deskora will be a modular monolith with a React client, an Express API, a background worker, MongoDB and Redis. This blueprint covers all seven Phase 0 deliverables, one per tab.

| Tab | Answers |
| --- | --- |
| 1. Requirements | What are we building, for whom, and what is out of scope? |
| 2. Features | What does each module do, and when is a story accepted? |
| 3. Permissions | Who may do what, on which records? |
| 4. Architecture | How do requests, sockets, jobs and files work? |
| 5. Database | What is stored, how is it linked and indexed? |
| 6. API | What are the 132 endpoints and their rules? |
| 7. Delivery plan | In what order do we build, test, secure and deploy? |

## Main decisions

These are expensive to change later.

| Decision | Why | What it costs |
| --- | --- | --- |
| Customers have a separate account in each workspace, not one global login | One business can never learn that its customer also uses another | A person who is a customer of two businesses has two passwords |
| Agents see only tickets of their teams or assigned to them | Follows your role description | Small teams must share the default team to see everything |
| Each workspace has exactly one owner | Clear responsibility; the database can enforce it | Ownership must be transferred, not shared |
| Workspace slug cannot change | Portal links and login cookies depend on it | A rename needs a new workspace |
| Closed tickets are final | Reports and SLA results stay stable | The customer raises a new ticket |
| SLA checks run once a minute from data in MongoDB | Survives a Redis restart | Precision is about one minute |
| A `shared/` folder is added beside `client/` and `server/` | One copy of schemas, permissions and transitions | A small workspace setup in Phase 1 |
| TypeScript 6.0 instead of the newest 7 | The main linting tool does not support 7 yet | One upgrade later |

## Conflicts found in the original brief

The brief contradicted itself or left a gap in these places. Each one has a proposed resolution.

| Conflict | Resolution |
| --- | --- |
| Teams have a module but no phase | Built in Phase 3, because ticket assignment in Phase 4 needs them |
| Notifications have a module but no phase | Built in Phase 7 with the email queue |
| Audit logs have no phase | Written from Phase 3; the screen comes in Phase 9 |
| Tickets need customers in Phase 4, but customers log in only in Phase 8 | Customer records start in Phase 4, created by staff. Portal login comes in Phase 8 |
| Customer messaging is in Phase 6, before customer login exists | Phase 6 builds and tests both sides at API and socket level. Customer screens come in Phase 8 |
| Attachments are listed under conversations and under Phase 8 | Built in Phase 8 for both staff and customers |
| Verification email is needed in Phase 2, but the email queue is in Phase 7 | Phase 2 sends directly through a mailer interface. Phase 7 moves it to the queue |
| Canned responses are an agent feature and also an advanced feature | First item in Phase 12 |
| Ratings are a portal feature, while satisfaction surveys are advanced | A simple 1 to 5 rating is in Phase 8. Custom surveys are in Phase 12 |
| The admin panel lists audit logs, but the role section gives them to the owner only | Owner only |
| CI is in Phase 11, but tests are required throughout | A basic CI check starts in Phase 1. Deployment stays in Phase 11 |

## Assumptions

- English only, one region, and one calendar of business hours per workspace.
- Tickets come from the portal or from staff. Inbound email is future work.
- Up to 50 agents and 50,000 tickets per workspace guide the design and the load test.
- You have, or will buy, a domain for email and production.
- Privacy rules for a specific country have not been reviewed. Deletion and anonymising are designed in, but legal advice is needed before real customers use it.

## Consistency review

The documents were checked against each other on 24 December 2026, partly by script.

| Check | Result |
| --- | --- |
| Every permission used by the API exists in the matrix | Pass |
| Every matrix permission is used by an endpoint | Pass, except the two reserved for Phase 12 and `members.manage_admins`, which is an extra check on member routes |
| Collections match across ownership table, definitions and ER diagram | Pass, 24 of 24 |
| Every reference points to a defined collection | Pass |
| Every MVP requirement has a user story | Pass after adding six stories |
| Error codes used elsewhere exist in the API tab | Pass |
| All seven Mermaid diagrams have valid syntax | Pass |
| Uniqueness rules, text search and ownership transfer work in MongoDB | Pass on a local MongoDB 8.3. This covered the partial, text and main ticket indexes, not every index |
| MongoDB refuses text search without an organization | Pass; the index design itself blocks it |
| SLA example in US-08 | Pass; computed as Monday 11:00 |
| Permissions, workflows and tenant isolation agree | Reviewed by reading, not by script |

These checks cover the design only. Performance, security and hosting behaviour are unproven until the code exists.

## Known limitations of the MVP

- No malware scanning of uploads.
- A notification can be lost if the server dies in the moment between saving and queueing. The message itself is safe.
- Search finds whole words, not parts of words.
- No two-factor authentication or single sign-on.
- Free hosting sleeps when idle, which delays SLA checks. Always-on hosting is estimated at about $24 a month.
