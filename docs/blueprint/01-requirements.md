# 1. Product requirements

Deskora is a multi-tenant helpdesk. Businesses sign up, invite their support team, and handle customer tickets, conversations, SLAs and a help center in one workspace that no other business can see into.

## Problem statement

Small and mid-sized support teams often run on shared inboxes and chat groups. Four problems follow:

- Nobody knows who owns a request, so some get two replies and some get none.
- Response-time promises are tracked by memory, and breaches surface only when a customer complains.
- Customers cannot see the status of their request, so they ask again.
- Managers have no numbers for workload, speed or satisfaction.

## Target users

| User | Situation | What they need from Deskora |
| --- | --- | --- |
| Workspace owner | Founder or head of support, 3 to 50 agents | Set up quickly, control access, see performance |
| Administrator | Support manager | Run queues, teams, SLAs and the help center |
| Support agent | Handles 20 to 60 tickets a day | A fast queue, full context, few clicks per reply |
| Customer | Has a problem with a product they bought | Raise it once, see progress, get an answer |

The team sizes and ticket volumes are planning assumptions, not research findings.

## Product goals

| Goal | How it is measured in the product |
| --- | --- |
| Every request has an owner | Share of open tickets with an assigned agent |
| Faster first replies | Median first response time |
| Promises are kept | SLA compliance, first response and resolution |
| Customers help themselves | Help center article views and helpful votes |
| Customers are satisfied | CSAT: share of ratings that are 4 or 5 |

For the portfolio, the goal is a deployed product whose tenant isolation, authorization and ticket lifecycle are proven by automated tests.

## Functional requirements

IDs are used by the user stories, tests and roadmap in the other tabs. MVP means Phases 1 to 11.

| ID | Requirement | Release |
| --- | --- | --- |
| FR-01 | Staff can register, verify email, log in, log out, reset a password and manage their sessions | MVP |
| FR-02 | A verified user can create a workspace and becomes its owner | MVP |
| FR-03 | A user can belong to several workspaces and switch between them | MVP |
| FR-04 | Owners and admins can invite staff by email with a role and teams | MVP |
| FR-05 | Owners and admins can manage teams, team leads and membership | MVP |
| FR-06 | Staff can record customers and create tickets for them | MVP |
| FR-07 | Tickets have a number, category, tags, priority, status, team, agent and history | MVP |
| FR-08 | Status changes follow a fixed transition table | MVP |
| FR-09 | Staff can search, filter, sort, page and bulk-update tickets | MVP |
| FR-10 | Customers and agents exchange messages in real time, and messages are stored | MVP |
| FR-11 | Staff can add internal notes that customers can never see | MVP |
| FR-12 | Typing indicators, presence and unread counts work across open tabs | MVP |
| FR-13 | Owners, and admins if allowed, can define SLA policies and business hours | MVP |
| FR-14 | The system warns before and records SLA breaches without a browser being open | MVP |
| FR-15 | Staff and customers get in-app and email notifications with preferences | MVP |
| FR-16 | Customers can register on a workspace portal, raise tickets and reply | MVP |
| FR-17 | Tickets and messages accept validated file attachments with private delivery | MVP |
| FR-18 | Admins can write, publish and unpublish help center articles | MVP |
| FR-19 | Visitors can read and search public articles and vote on them | MVP |
| FR-20 | Customers can rate a resolved ticket from 1 to 5 | MVP |
| FR-21 | Owners and admins see workspace analytics; agents see their own | MVP |
| FR-22 | Important administrative actions are written to an audit log | MVP |
| FR-23 | Canned responses, exports, branding, billing and AI assistance | Phase 12 |

## Non-functional requirements

| Area | Target | How it is checked |
| --- | --- | --- |
| Tenant isolation | Zero cross-tenant reads or writes | Isolation test suite runs on every pull request |
| API speed | p95 under 300 ms for ticket list and detail, with 50,000 tickets in one workspace | Seeded load test in Phase 10 |
| Real-time delivery | A sent message reaches connected clients in under 1 second at p95 | Timed socket test in Phase 10 |
| SLA accuracy | Breach recorded within 2 minutes of the due time | Worker integration test with a controlled clock |
| Accessibility | WCAG 2.2 AA for core flows, full keyboard use of the ticket queue | Automated axe checks plus a manual keyboard pass |
| Browser support | Last two versions of Chrome, Edge, Firefox and Safari | Playwright on Chromium, Firefox and WebKit |
| Responsive | Customer portal from 360 px; staff app from 768 px, usable at 360 px | Playwright viewports |
| Test coverage | 80% of lines in server services, 100% of permission rules | Coverage gate in CI |
| Observability | Every request has a request ID in logs and error responses | Integration test |

Performance targets assume paid hosting. Free hosting tiers sleep and throttle, as covered in the delivery plan tab.

## Product scope

**In scope for the MVP:** the staff web app, the customer portal, the public help center, email notifications, and one shared deployment for all tenants.

**Out of scope for the MVP:**

- Turning inbound email into tickets. Notification emails link back to the portal instead.
- Live-chat widget for third-party sites, phone, WhatsApp and social channels.
- Single sign-on and two-factor authentication.
- Native mobile apps.
- Custom roles beyond the four defined here.
- Languages other than English.

## Future scope

Phase 12 adds, in this order: canned responses, CSV and PDF exports, custom branding, plans with usage limits, Stripe billing, and AI classification and reply suggestions. Inbound email is the strongest candidate after that, because most real helpdesks receive tickets that way.
