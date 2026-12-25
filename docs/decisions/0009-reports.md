# 9. Reports

**Decision:** reports are counted when somebody opens them, directly from the tickets, and kept in Redis for 60 seconds. There are no tables with prepared daily numbers. Charts are drawn with Recharts, and only `features/reports/charts.tsx` uses it.

**Why:**

- **Counting live is always right.** Prepared numbers must be corrected when a ticket is moved, deleted, restored or opened again, and one missed case makes them wrong for good.
- **It is fast enough.** Every query starts with the workspace and a period, and has an index for both. With 52,000 tickets in 90 days, the slowest report took 0.6 seconds on a development machine, and 0.01 seconds from the cache.
- **The cache is short,** because nobody then has to think about when to empty it.
- **Recharts** was in the plan from the start. It draws SVG, so our colours and fonts apply. Its code loads only with a report that has a chart.

**Also different from the blueprint:**

- `GET /articles/:id/comments` is new. It shows what readers wrote with a "No".
- `articleFeedback` has a second index, `{ organizationId, articleId, createdAt }`, for that list.
- Weeks start on Monday, in every workspace.

**Cost:** a workspace with hundreds of thousands of tickets in one period will wait for its report.

**Review:** when a report takes more than about two seconds. Then a nightly job can prepare the days that are over, and only today is counted live.
