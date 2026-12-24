# Authentication

How staff sign-in works, as built in Phase 2. The endpoints are listed in [blueprint/06-api.md](blueprint/06-api.md). Customers get their own login in Phase 8. The access token also names a workspace; [workspaces.md](workspaces.md) explains how that is checked.

## Two tokens

|                 | Access token                                               | Refresh token                                 |
| --------------- | ---------------------------------------------------------- | --------------------------------------------- |
| Lives           | 15 minutes                                                 | 7 days without use, 30 days at most           |
| Kept in         | JavaScript memory                                          | HTTP-only cookie, sent only to `/api/v1/auth` |
| Used for        | Every API call, as `Authorization: Bearer`                 | Getting the next access token                 |
| In the database | Not stored. Each request checks that its session is active | SHA-256 hash only                             |

**Simple Hinglish mein:** Access token gate pass hai: jaldi expire hota hai, isliye chori ho bhi jaaye toh nuksaan kam hai. Refresh token ghar ki chaabi hai: JavaScript ise padh nahi sakta, aur har use par chaabi badal jaati hai.

## What happens on each action

| Action          | In the database                                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Register        | Saves an unverified user and the hash of a 24-hour link. An existing account is untouched, and its owner gets an email |
| Verify email    | In one transaction: uses up the link and marks the email verified. Then it creates a session                           |
| Log in          | Compares the password with the Argon2id hash, then creates a session                                                   |
| Refresh         | Replaces the token hash and keeps the old one as `previousTokenHash`                                                   |
| Log out         | Marks the session revoked. Its access token stops working on the next request                                          |
| Reset password  | In one transaction: uses up the link, saves the new hash, cancels other links and revokes every session                |
| Change password | The same, but the current session stays                                                                                |

## Why it is built this way

- **An old refresh token ends the session.** After a refresh, only a thief or a confused browser still holds the old token. We cannot tell which, so both are logged out. The token just replaced is accepted for 10 more seconds, because two tabs can refresh together.
- **Verification needs the password too.** Otherwise a stranger could register your email with their password and wait for you to click the link.
- **A reset link also verifies the email.** It proves the same thing. It also lets the real owner recover an address that a stranger signed up with.
- **Answers do not reveal who has an account.** Register, resend and forgot password always return 202. Login does the same hashing work for an unknown email.
- **Passwords use a slow hash, tokens a fast one.** People choose guessable passwords, so each guess must be expensive. Tokens are 256 random bits and cannot be guessed.
- **Cookie routes check `Origin` and a custom header.** Another website can make a browser send our cookie, but it cannot fake these two. All other routes use the Bearer token, which browsers never add on their own.
- **Emails contain no text from the sign-up form.** Otherwise the name field could be used to send adverts to strangers through Deskora.
- **Link tokens sit after `#`.** Browsers do not send that part to servers, so tokens stay out of access logs.

## Where the code is

| File in `server/src`                 | Job                                                       |
| ------------------------------------ | --------------------------------------------------------- |
| `modules/auth/auth.routes.ts`        | Endpoints with their limits and validation                |
| `modules/auth/auth.controller.ts`    | HTTP only: bodies, cookies and status codes               |
| `modules/auth/auth.service.ts`       | The rules in the table above                              |
| `modules/auth/session.service.ts`    | Rotation, reuse detection and revocation                  |
| `modules/auth/auth-token.service.ts` | Single-use email links                                    |
| `modules/users/`                     | User records and password checks                          |
| `middlewares/authenticate.ts`        | Protects a route and sets `req.auth`                      |
| `config/mailer.ts`                   | The only file that knows about Nodemailer                 |
| `shared/src/auth.ts`                 | Zod schemas and response types, used by server and client |

## Known limitations

- The links in emails lead to pages that arrive in Phase 5. Until then they show "Page not found".
- If the answer to a refresh is lost on a bad network and the browser retries after 10 seconds, the person has to log in again.
- Failed logins are limited per account and IP. An attacker with many addresses gets five tries from each.
- Two-factor authentication is outside the MVP.
