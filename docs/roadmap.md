# Roadmap

Each step ends with tests and your confirmation. From Step 2.2 onward, every step has two parts:
the API, then the screens, each confirmed separately. Nothing is cut or reordered without approval.

Real email sending is postponed to a later enhancement (decision D56). Email verification and reset by
emailed link are built and tested, and stay off until email is turned on.

Order of work: Step 3.4 (notifications) is done before Step 3.2 (photos), at the Administrator's request.

| Step | Content | Requirements | Status |
|---|---|---|---|
| 1.1 | Project skeleton, configuration, safe errors | Foundation | Done |
| 1.2 | PostgreSQL accounts, migrations | Foundation | Done |
| 1.3 | React skeleton and API connection | Foundation | Done |
| 2.1 | Users table, Argon2id hashing, password policy, first Administrator | SR1, SR2 | Done |
| 2.2 | Login, sessions, logout, idle expiry, throttling, audit log | FR4, FR6, FR29, SR3, SR4 | Done |
| 2.3 | Role-based access control | FR5, SR5 | Done |
| 2.4 | Mailer foundation: switched off or saved as files, safety checks, settings | Supports FR2, FR7 | Done |
| 2.5 | Farm access code, registration, email verification built but off in production | FR1, FR2 (when email is on), FR3, SR8, SR9 | Done (2.5a API, 2.5b screens) |
| 2.6 | Administrator-assisted reset with a one-time temporary password, a server command to recover the Administrator, and reset by emailed link built but off until email is on | FR7, FR8 | Done |
| 2.7 | User management and access code management | FR9, FR10 | Done | (2.7a API, 2.7b screens)
| Later | Real email sending: Resend with pbafish.com (for example notify.pbafish.com), daily cap, a built-in HTTPS call | Turns FR2 and FR7 on | Postponed |
| 3.1 | Submit, validate, store requests | FR11, FR12, FR14 | Done |
| 3.2 | Photos: validation, metadata removal, private storage | FR13, SR7 | Done (3.2a API, 3.2b screens) |
| 3.3 | Own requests, edit window | FR15, FR16 |Done (3.3a API, 3.3b screens)|
| 3.4 | In-app notifications for new requests | FR24, FR27 | Done |
| 3.5 | Dashboard with filters; search | FR17, FR18 | Done (3.5a API, 3.5b screens); 3.5c landing and header tidy-up next |
| 3.6 | In Progress and action records | FR19, FR20 | After 3.5c (plan awaiting approval) |
| 3.7 | Fixed, confirm or reopen, related notifications | FR21, FR22, FR25, FR26 | Not started |
| 3.8 | Close unanswered requests | FR23 | Not started |
| 4.1 | Summary figures | FR28 | Not started |
| 4.2 | Audit log viewer | FR29 | Not started |
| 5 | Hardening and non-functional testing: security review, load, usability, backup and restore | NFR1 to NFR8, SR11 to SR15 | Not started |
| 6 | Deployment to Render, production dependency list, handover | NFR4, SR12 | Not started |