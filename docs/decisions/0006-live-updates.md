# 6. Live updates

**Decision:** live updates use Socket.io over WebSocket only, in one API process. Staff and customers have separate namespaces. Services publish events after the commit, and the socket code listens. Messages are shown with `react-markdown` and `remark-gfm`.

**Why:**

- **WebSocket only:** the older long polling of Socket.io needs every request of a person to reach the same server, and all current browsers have WebSocket. If a network blocks it, pages ask for news every 30 seconds.
- **One process:** it is enough for the size in the requirements, and several processes would need the Redis adapter, shared room lookups and events that travel between them.
- **Two namespaces:** the blueprint had two rooms for each ticket. With two namespaces a customer cannot even be put into a staff room by mistake.
- **Events after the commit:** a service does not know about sockets, and nothing is announced that was rolled back. The jobs of Phase 7 can listen to the same events.
- **react-markdown:** it builds React elements and never sets HTML, so text from strangers cannot become a script. It is loaded with the ticket page only.

**Also different from the blueprint:** the presence of staff goes to all staff of the workspace, and not only to admins and the open ticket, because agents choose a colleague from the list of members.

**Cost:** restarting the API ends every connection for a moment. The browsers come back by themselves, spread over time.

**Review:** when one API process is not enough. Add `@socket.io/redis-adapter`, and replace the direct room lookups in `sockets/realtime.ts` (presence, leaving a ticket after a transfer).
