# Conversations and live updates

Staff and customers write to each other on a ticket, and staff write internal notes that the customer never sees. Open pages show new messages, changes, typing and presence without a reload.

The customer side works in the API and on the live connection, and is tested there. Its login and screens come in Phase 8. Until then you can play the customer in a terminal:

```sh
pnpm demo:customer <workspace address> <ticket number>   # for example: acme 1001
pnpm demo:conversations                                  # both sides, step by step
```

## The main idea

**Messages are saved through the API. The live connection only announces what is already saved.** So there is one place that checks permissions, and a lost connection loses nothing: the page loads what it missed when it comes back.

1. The browser sends `POST /tickets/:id/messages` with a `clientMessageId` that it made up itself.
2. One transaction saves the message and updates the ticket.
3. Only after the commit does the service publish `message.created` (`events/domain-events.ts`). If the transaction fails, nobody hears about it.
4. `sockets/realtime.ts` listens and sends it to the right rooms.

Changes of a ticket are announced with its ID, number and version only. The browser then loads the ticket through the API, which checks again what this person may see.

**Simple Hinglish mein:** API ek post office hai jahan chitthi register hoti hai, aur socket sirf darwaze ki ghanti hai. Ghanti na baje, toh bhi chitthi post office mein surakshit hai. Isliye internet toot jaaye toh message kabhi gum nahi hota, page wapas judte hi sab le aata hai.

## Sending the same message twice

If the answer gets lost, the browser cannot know whether the message was saved. It sends the same `clientMessageId` again. A unique index makes a second copy impossible, and the API returns the first one: 201 for a new message, 200 for a repeat. That also works if the ticket was closed in between.

**Simple Hinglish mein:** Yeh UPI payment ke transaction ID jaisa hai. Same ID dobara bhejo toh paisa dobara nahi kat-ta, bas pehle wali receipt mil jaati hai.

## What a message does to its ticket

| Message                    | Effect                                                                         |
| -------------------------- | ------------------------------------------------------------------------------ |
| First public reply (staff) | Stores `firstRespondedAt` and the minutes until then, for SLAs and reports     |
| From the customer          | Pending becomes Open. Resolved is reopened, and the history names the customer |
| Internal note              | Nothing the customer could notice                                              |
| Any, on a closed ticket    | Refused with `TICKET_CLOSED`                                                   |

A message does not change the ticket's `version`. Otherwise every reply would cause a conflict for someone who is editing the ticket.

## Why a note cannot reach the customer

There are several barriers, so one mistake is not enough:

1. **Separate routes.** The portal routes only ever query `public` messages, and refuse a `type` in the input.
2. **Separate live channels.** Staff connect to `/staff` and customers to `/portal`, with tokens signed by different secrets.
3. **A last check.** `toPortalMessage` copies a fixed list of fields and throws an error if it is given a note.
4. **No hints.** A note does not change the unread count, the paging, the newest message ID or the typing indicator that a customer gets.

`tests/conversations.test.ts` and `tests/realtime.test.ts` look for leaks through each of these.

## The live connection

| Step        | What happens                                                                                                     |
| ----------- | ---------------------------------------------------------------------------------------------------------------- |
| Connect     | The access token is sent in the `auth` field, never in the address. The same checks run as for a request         |
| Origin      | Checked on the server, because browsers do not apply CORS to WebSockets                                          |
| Rooms       | Built by the server only. A client can ask to open a ticket, and the server checks whether it may                |
| Renewal     | The browser sends a new token before the old one ends. Otherwise the server closes the connection                |
| Lost access | Logout, another role or team, removal, a blocked customer or a closed workspace end the connection at once       |
| Limits      | 60 events in 10 seconds for each connection, 50 connections for each person, 20 open tickets for each connection |

After the server closes a connection, the browser reads the person's rights again and connects with what they may see now.

### Rooms

| Room (`org:{id}:` in front)  | Who is in it                                                  |
| ---------------------------- | ------------------------------------------------------------- |
| `staff`                      | All staff who are online                                      |
| `admins`                     | Owner and admins, who see every ticket                        |
| `team:{id}`                  | The members of a team                                         |
| `member:{id}`                | All tabs of one member                                        |
| `customers`, `customer:{id}` | All customers, and all tabs of one customer                   |
| `ticket:{id}`                | Everyone who has the ticket open, separately for each channel |

**Simple Hinglish mein:** Room ek WhatsApp group jaisa hai, lekin group mein kaun aayega yeh sirf server tay karta hai. Staff aur customer ke groups alag building mein hain, isliye note galti se bhi customer ke group mein nahi ja sakta. Aur kisi ka role badla, toh server use saare groups se nikaal kar dobara check karke andar leta hai.

## Unread, typing and presence

- **Unread** is the number of messages by other people after the last one that this person has seen. Notes count for staff. Opening a ticket in one tab clears the mark in the others. A person who has never opened a ticket sees all its messages as unread.
- **Typing** is not stored. It ends after 6 seconds without news, and when the person leaves. While someone writes a note, only staff see it.
- **Presence of staff** is a Redis key that ends after 60 seconds and is renewed every 20. All staff of the workspace see it. A reload does not make anyone look offline, because the server waits 5 seconds.
- **Presence of a customer** means that they have the ticket open. Only staff with the same ticket open see it. Customers do not see who of the staff is online.

## In the browser

- `features/live/live.ts` keeps one connection for each tab, and `apply-news.ts` brings news into the RTK Query cache.
- Lists reload at most once in 2 seconds, however much happens.
- Without a connection, a notice appears after 5 seconds, and pages ask for news every 30 seconds.
- Messages are Markdown. HTML is shown as plain text, pictures are only links, and links open in a new tab. See `Markdown.tsx`.
- Replies and notes have separate drafts, so switching can never turn a note into a reply. Drafts stay while the person looks at other pages, until the tab is reloaded.

## How to announce something new

1. Add the event to `DomainEvents` in `server/src/events/domain-events.ts`, and `publish()` it inside the transaction.
2. Add its message to `StaffServerEvents` or `PortalServerEvents` in `shared/src/realtime.ts`. Send IDs unless the content is needed.
3. Listen in `sockets/realtime.ts` and choose the rooms. If a job can publish it, add it to `RELAYED` in `events/relay.ts`.
4. Test in `tests/realtime.test.ts` who receives it, and who does not.

## Known limitations

- **One API process.** Rooms and events live in its memory. A second one needs the Redis adapter of Socket.io and events that travel between processes. See [decision 6](decisions/0006-live-updates.md).
- The connection uses WebSocket only. A network that blocks it falls back to asking every 30 seconds.
- Customers cannot log in before Phase 8. No route gives out a customer token.
- Blocking a customer ends their connection and refuses their requests, but their session row stays until it expires. Phase 8 ends it with the login.
- An operator who suspends a workspace directly in the database does not close live connections. They end with their token, after 15 minutes at most.
- Messages cannot be edited or deleted, as planned. Attachments, and emails to customers, come in Phase 8.
