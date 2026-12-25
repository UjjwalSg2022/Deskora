# 7. Worker and queues

**Decision:** BullMQ on Redis runs all background work. The worker is an own entry point (`worker.ts`) of the same build, and `RUN_WORKER_IN_API` decides whether the API does the jobs too. Luxon calculates with time zones.

**Why:**

- **A sweep every minute, not one timer for each ticket:** the due time is stored on the ticket in MongoDB. So a wiped Redis loses no deadline, and changing a priority does not mean finding and moving a timer.
- **One setting for one or two processes:** free hosting has no worker, and a larger installation wants one that cannot slow down requests.
- **A relay through Redis for live updates:** a job in the worker must reach the browsers, which are connected to the API. Only three kinds of events cross over. If one is lost, the page finds out with its next check.
- **Fallback without Redis:** people can still confirm their address while Redis is away.
- **Luxon:** JavaScript has no finished way of its own yet to add hours across daylight saving in another time zone. Luxon is small, and only `work-time.ts` uses it for this.

**Also different from the blueprint:**

- Notifications have a field `inApp`. Someone who wants only emails still gets a record, so that the email is sent once.
- Tickets have `sla.dueRank`, a number that sorts tickets without a deadline last. MongoDB alone would put them first.
- `sla=breached` means a broken promise that is still open, not every breach of the past. A list of work should not show what is finished.
- Workspaces have `purgeStartedAt`, so that nobody restores a workspace that is half erased.

**Cost:** jobs are queued after the commit without an outbox, so a crash in that moment can lose a notification.

**Review:** when lost notifications become a real problem, or when more than one API process is needed.
