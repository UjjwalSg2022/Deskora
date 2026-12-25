# Background jobs and notifications

Work that takes long or must happen at a certain time does not run in a request. It runs in a **worker**, as built in Phase 7.

## The queues

| Queue         | What it does                                                          | When                              |
| ------------- | --------------------------------------------------------------------- | --------------------------------- |
| `events`      | Decides who hears about something, and creates the notifications      | After a change is saved           |
| `email`       | Sends one email                                                       | After a notification or a request |
| `sla`         | Finds tickets whose warning or due time has passed                    | Every minute                      |
| `maintenance` | Closes resolved tickets whose waiting time is over                    | Every 15 minutes                  |
| `maintenance` | Deletes files that were uploaded but not sent within 24 hours         | Every hour                        |
| `maintenance` | Erases tickets and workspaces that were deleted more than 30 days ago | Daily at 21:30 UTC                |

A job that fails runs again, five times in about eight minutes. Every job can run twice without harm.

**Simple Hinglish mein:** Socho ek restaurant hai. Waiter (API) order leta hai aur turant agle customer ke paas jaata hai. Order ki parchi (job) kitchen ki line (queue) mein lagti hai, aur cook (worker) use banata hai. Email server slow ho toh bhi user ko wait nahi karna padta. Parchi fail ho jaye toh cook dobara try karta hai.

## One process or two

| Setting                             | What runs where                                                                    |
| ----------------------------------- | ---------------------------------------------------------------------------------- |
| `RUN_WORKER_IN_API=true` (standard) | The API also does the jobs. One process, good for development and small sites      |
| `RUN_WORKER_IN_API=false`           | Start the worker yourself: `pnpm dev:worker`, or `pnpm start:worker` after a build |

A worker of its own sends news for open screens to the API through Redis (`events/relay.ts`). You can run several workers. The API itself must still be one process, see [decision 6](decisions/0006-live-updates.md).

## If Redis is wiped or away

- **Due times are stored in MongoDB**, on the ticket. Redis only holds the list of work. After a wipe the worker puts the missing schedules back within a minute, and the next run finds everything that became due in between.
- **While Redis is away**, emails and notifications are handled directly, without a second attempt. SLA checks wait and catch up.
- **Lost in a wipe:** emails and notifications that were waiting in the queue at that moment. The tickets and messages are safe.

## Who hears about what

| Event                       | In the app                                                  | Email by default               |
| --------------------------- | ----------------------------------------------------------- | ------------------------------ |
| A ticket is assigned to you | The new assignee                                            | Yes                            |
| A customer replies          | The assignee, or else the team                              | The assignee, after one minute |
| A new ticket without agent  | The team                                                    | No                             |
| A deadline comes close      | The assignee, or else the lead, or else the team            | The assignee or lead           |
| A deadline is missed        | The assignee, and the lead and admins if the policy says so | Yes                            |

Customers hear about answers and changes of the status, see [portal.md](portal.md).

- Nobody hears about what they did themselves, or about a ticket that they may not see.
- Each person chooses for each event: in the app, by email, both or neither. The choice counts for one workspace.
- Opening a ticket marks its notifications as read, in all tabs. An email that has not left yet is then not sent.
- An email names the ticket and its subject. It never contains a message.
- Notifications disappear after 90 days.

## Endings

- **Auto-close:** a ticket closes when it has been Resolved for as many days as the workspace has chosen (1 to 30, 7 at first). The date is fixed when the ticket is resolved.
- **Deleted tickets** are erased after 30 days, with messages, history, notifications, rating and files.
- **Deleted workspaces** are erased after 30 days. The job first closes the workspace for good, then erases every tenant collection, and removes the workspace itself last. If it stops halfway, the next run continues.

`jobs/tenant-data.ts` loads all tenant collections. A test fails when a new one is missing there.

## Secrets

Jobs carry IDs, not text. The exception is an email with a one-time link, such as "Confirm your email". That job is removed from Redis as soon as it is sent or has failed for good, and job data is never logged.

## How to add a job

1. Describe its data in `JobData` in `queues/queues.ts`. Use IDs only.
2. Add a function that queues it, or a line in `SCHEDULES`.
3. Add its handler in `jobs/workers.ts`. Ask first: what happens if it runs twice?
4. Test it in `tests/jobs.test.ts` or `tests/queues.test.ts`.

## Known limitations

- If the process dies in the moment between saving a change and queueing its job, that notification is lost. The change itself is safe. A transactional outbox would close this gap.
- An email can arrive twice if the process dies right after sending it.
- Every new assignment is one notification, so a bulk assignment of 50 tickets sends 50 emails.
