# Reports and the audit log

What the reports count, for whom, and how, as built in Phase 9. The screens are under **Reports**, a summary is on the dashboard, and the audit log is under **Settings, Audit log**.

## What each number means

A report is about whole days in the timezone of the workspace. The first and the last day both count, and a report covers at most 366 days.

| Number         | Which tickets                      | How it is counted                                                        |
| -------------- | ---------------------------------- | ------------------------------------------------------------------------ |
| Created        | Created in the period              | All of them, whatever happened later                                     |
| Solved         | Solved in the period               | Also those created earlier. One that was opened again is not solved      |
| First reply    | Created in the period              | From the ticket to the first public answer by staff                      |
| Time to solve  | Solved in the period               | From the ticket to its latest solution                                   |
| In time        | Created in the period, with an SLA | Kept promises, out of all that were kept or broken                       |
| Satisfaction   | Rated in the period                | Ratings of 4 or 5, out of all ratings                                    |
| Up / down from | The same number of days, before    | The report never says whether more is good: more tickets can mean growth |

- **Times are elapsed time.** Nights and weekends count, because that is how long the customer waited. Only the SLA uses business hours.
- **The median comes first.** Half of the tickets were faster, half slower. The average is shown too, but one ticket that was forgotten for a month can double it.
- **A promise that is still open counts as neither.** One whose time has passed counts as broken, also in the minute before the job has noted it.
- **"–" is not 0%.** It means that there was nothing to count.
- **Deleted tickets** and their ratings never count, and they come back if the ticket is restored.

**Simple Hinglish mein:** Maan lo 5 tickets 10, 12, 15, 20 aur 600 minute mein solve hue. Average 131 minute aayega, jo kisi bhi ticket ka asli haal nahi batata. Median 15 minute aayega, yaani beech wala ticket. Isliye report mein median pehle dikhta hai. Aur "–" ka matlab zero nahi hai: jab koi rating aayi hi nahi, toh satisfaction 0% kehna galat hoga.

## Who gets the credit

| Number                        | Agent and team                        |
| ----------------------------- | ------------------------------------- |
| Solved, time to solve         | Who had the ticket when it was solved |
| Ratings                       | Who had it when the customer rated    |
| Created, first reply, in time | Who has the ticket now                |

Someone who gives a solved ticket away keeps the credit for it. People who have left stay in the report, because their work happened.

## Who sees what

| Report                                          | Owner, admin | Team lead       | Agent                 |
| ----------------------------------------------- | ------------ | --------------- | --------------------- |
| Overview, tickets, agents, SLA and satisfaction | Yes          | No              | No                    |
| Teams                                           | Yes          | Teams they lead | No                    |
| Own numbers                                     | Yes          | Yes             | Yes, on the dashboard |
| Audit log                                       | Owner only   | No              | No                    |

The API decides this for every request. A team lead who asks for another team gets 403, and a team of another workspace is a 404, like something that does not exist.

## How it works

1. The route checks the permission and the days (`shared/src/analytics.ts`).
2. `analytics.service.ts` looks for an answer from the last minute in Redis. The key contains the workspace, the report, the filters, the timezone and, where the answer depends on it, the person.
3. Otherwise `ticket-figures.repository.ts` lets MongoDB count. Every pipeline starts with the workspace and uses an index on `createdAt` or `resolvedAt`.
4. Names of agents, teams and categories come from a second query in the same workspace, because the tenant guard allows no `$lookup`.

If Redis is down, reports are counted again each time.

**Simple Hinglish mein:** Aggregation pipeline ek factory line jaisi hai. Pehla station sirf apni company ke tickets andar aane deta hai (`$match organizationId`), doosra unhe group karta hai, teesra ginti karta hai. Pehla station hata do toh sab companies ka data mix ho jaayega, isliye tenant guard aisi pipeline ko chalne hi nahi deta. Aur ek hi report ek minute ke andar 10 log kholein toh MongoDB baar baar nahi ginta: baaki logon ko Redis se wahi taiyaar jawab milta hai.

## The files

| File                                             | What it holds                                                |
| ------------------------------------------------ | ------------------------------------------------------------ |
| `server/src/modules/analytics/`                  | Routes, the reports, and the cache                           |
| `server/src/modules/tickets/ticket-figures.*.ts` | The counting. It lives with the tickets, which own the data  |
| `server/src/utils/calendar.ts`                   | Days, weeks and months in a timezone                         |
| `server/src/modules/audit-logs/`                 | Writing entries, and reading them                            |
| `client/src/features/reports/`                   | The six reports. `charts.tsx` is the only file with Recharts |
| `client/src/features/audit-log/`                 | The log. `describe-audit.ts` turns entries into sentences    |

A new report starts with a method in `analytics.service.ts`, a route, a test with numbers counted by hand, and a line in `tests/isolation.test.ts`.

## Charts

Every chart has the same numbers as a table below it, so nobody needs to see the drawing. The two lines and the "too late" colour were checked for people who are colour-blind. Up to 31 days a trend has one point for each day, up to about half a year one for each week, and after that one for each month.

## Audit log

The owner sees who did what, when, from which device and address, and can filter by action, person and days. Entries stay for a year, then MongoDB removes them. There is no code to change or delete one. IDs in an entry are shown as the names of today.

## See it with data

```sh
pnpm demo:reports
```

With `pnpm dev` running, this creates a workspace with a few months of tickets, checks the overview, and prints a login for the browser. The tickets are invented and written straight into the database, so it works only in development.

`server/tests/analytics.test.ts` has a small set of tickets that was counted by hand, with the reasons in comments. The reports must match it exactly.

## Known limitations

- First replies and promises belong to the agent who has the ticket now, not to the one who wrote the reply.
- A report can be a minute old, and it does not change while it is open. "Counted ... ago" says how old it is.
- MongoDB estimates the median. For an even number of tickets it takes one of the two in the middle, not the value between them.
- If the timezone of the workspace changes, past days are cut in the new one.
- The filter for people in the audit log lists the first 100 members.
- There is no export yet. CSV and PDF are planned for Phase 12.
