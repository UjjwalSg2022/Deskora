# SLA

An SLA is a promise about time: how fast a ticket gets its first reply, and how fast it is solved. This page describes it as built in Phase 7. The jobs behind it are in [background-jobs.md](background-jobs.md).

## The files

| File in `server/src/modules/`    | What it holds                                                              |
| -------------------------------- | -------------------------------------------------------------------------- |
| `sla/work-time.ts`               | Adds and counts minutes inside business hours, in the workspace's timezone |
| `sla/sla-clock.ts`               | One clock: start, stop, continue, warn, breach. No database and no "now"   |
| `sla/sla-policy.service.ts`      | Policies: create, change, make default, delete                             |
| `sla/sla-records.service.ts`     | What tickets and workspaces need: the right policy, the default one        |
| `tickets/ticket-writer.ts`       | The one way to save a ticket. It moves the clocks with every change        |
| `tickets/ticket-jobs.service.ts` | What the jobs do with tickets that are due                                 |
| `client/src/features/sla/`       | The settings page, and the deadlines on tickets                            |

## Policies

- A workspace always has exactly one default policy. A category can use another one.
- A policy has a target for the first reply and for the resolution of each priority, from 5 minutes to 30 days.
- It counts either **business hours** or **day and night**.
- A ticket gets a **copy** of its policy when it is created. So a later change of the policy counts for new tickets only, and no running promise changes behind the team's back.
- Owners manage policies and hours. Admins can too, if the owner allows it under Settings, General.

## The clocks

| What happens                | First reply                | Resolution                                      |
| --------------------------- | -------------------------- | ----------------------------------------------- |
| Ticket created              | Starts                     | Starts                                          |
| First public reply by staff | Done                       | Goes on                                         |
| Status becomes Pending      | Pauses                     | Pauses                                          |
| Status leaves Pending       | Goes on                    | Goes on                                         |
| Status becomes Resolved     | Stops, if nobody replied   | Done                                            |
| Ticket reopened             | Goes on, if nobody replied | Goes on with the minutes that were already used |
| Priority changed            | New target, same minutes   | New target, same minutes                        |

An internal note is not a reply. At 80% of the time there is a warning, and at 100% a breach. A breach stays on record, also when the answer comes later.

The browser only shows these times. It never decides that something is late: the server does that, with every browser closed.

**Simple Hinglish mein:** SLA clock ek stopwatch jaisi hai, alarm clock jaisi nahi. Hum yaad rakhte hain ki kitne minute use ho chuke hain aur watch kab dobara chali. Customer ke jawab ka wait ho (Pending) toh watch ruk jaati hai, aur wapas aane par wahin se chalti hai. Business hours mein raat aur Sunday count nahi hote: Friday 5 baje ka 2 ghante wala ticket Monday 10 baje due hota hai.

## Daylight saving

Business hours are wall-clock times: "09:00" is what the clock on the office wall shows, in summer and in winter. Luxon turns them into exact moments for each day. If a period contains the change, it is really one hour shorter or longer, and that is how it is counted. `tests/work-time.test.ts` covers both changes, and time zones without any.

## When a promise is broken

1. The job finds the ticket, at most about a minute after the due time.
2. The breach is saved on the ticket and in its history.
3. The assignee is told, and by default the team lead, the owner and the admins too.
4. If the policy says so, the priority goes up by one level. That happens once for each ticket and does not shorten its targets, because otherwise one breach would at once cause the next.

**Overdue** in lists and on the dashboard means: not solved yet, with a broken promise that is still open. A ticket that is Pending stays overdue, because pausing does not repair a broken promise. A late reply does.

## Upgrading an existing database

New workspaces start with the policy "Standard". Give it to older workspaces with:

```sh
pnpm migrate:sla
```

It skips every workspace that has a default policy, so it is safe to run again. Tickets from before Phase 7 stay without an SLA, because nobody made a promise for them.

## Known limitations

- New business hours or another timezone count from the next time a clock starts. A clock that is running keeps its due time until it pauses or gets another priority.
- Precision is about one minute.
- There are no public holidays, and one set of business hours for each workspace.
