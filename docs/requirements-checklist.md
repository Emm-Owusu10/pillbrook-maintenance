# Requirements and security checklist

Status as of the end of Step 1.3 (30 October 2026). Source: Chapter Three, revised version.
"Verified" means a test or manual check passed and the result was recorded in the progress log.

## Functional requirements (all not started, by design)

| ID | Requirement (short) | Planned step | Status |
|---|---|---|---|
| FR1 | Register with name, email, password, farm access code | 2.5 | **Verified** | 22 API tests, 17 screen tests, and browser checks |
| FR2 | Email verification link before login | 2.5 (built); real sending later | **Built, tested, off** | API and screens work end to end through the outbox; enabled by REQUIRE_EMAIL_VERIFICATION |
| FR3 | New accounts get the Staff role | 2.5 | **Verified** | Registration always creates role `user` |
| FR4 | Login by email and password; limit failed attempts | 2.2 | **Verified** | API tests, screen tests and browser checks; lock after 4 failures in 10 minutes |
| FR5 | Restrict every function by role | 2.3, then each step | **Mechanism verified** | Table 3.3 as code; 11 role-by-role tests; screens follow. Each function is checked as it is built |
| FR6 | Logout and idle session expiry | 2.2 | **Verified** | Sign-out tested in the API, the screens and the browser; idle (60 min) and absolute (12 h) expiry tested in the API; a notice is shown when a session ends |
| FR7 | Password reset by emailed link | 2.6 (built); real sending later | **Built, tested, off** | 12 API tests and 10 screen tests; works end to end through the outbox; enabled by turning email on |
| FR8 | Administrator-assisted password reset | 2.6 | **Verified** | 11 API tests, the forced-change rule, 10 Administrator screen tests, 5 forced-change tests, the server command, and browser checks |
| FR9 | Administrator manages users | 2.7 | **Verified** | 17 API tests, 23 screen tests, and browser checks: list, search, filters, role change, deactivate, reactivate, self-protection and the last Administrator |
| FR10 | Farm access code viewed and changed | 2.7 | **Verified** | 9 API tests, 15 screen tests, and browser checks: who may view and change, each look recorded without the code, generate or type |
FR11: **API verified; screens in 3.1b; photos in 3.2** | 16 API tests; a live report saved as Request 1
FR12: **API verified** | 26 tests: every field named, all problems at once, database rules as a second layer
| FR13 | Photo rules: type, size, metadata removal, private storage | 3.2 | Done | FR13: **Verified** | 53 backend tests, 35 screen tests and browser checks: up to two photos, safe processing, 15-minute window, access rules, previews and retry
FR14: **API verified** | Saved with reporter, time and status Open; request number; audit entry
| FR15 | Reporter edits within 15 minutes, before action | 3.3 | Done |FR15: **Verified** | 20 API tests, 18 screen tests and browser checks: reporter only, 15 minutes, Open only, history for managers, "Edited" for the reporter
| FR16 | Reporter views own requests, status, photos | 3.3 | Done |FR16: **Verified** | 7 API tests, 12 screen tests and browser checks: own reports newest first with status, photos and the edited note, status filter
| FR17 | Dashboard with filters for Administrator and Facility Manager | 3.5 | Done |FR17: **Verified** | 15 API tests, 21 screen tests and browser checks: filters by status, priority and dates, sorting, pages of 25; 5,000 reports within 3 seconds
| FR18 | Keyword search within permitted requests | 3.5 | Done |FR18: **Verified** | Keyword search across title, description, location and reporter, a number finding a request, wildcards taken literally; screens tested
| FR19 | Facility Manager sets In Progress | 3.6 | Not started |
| FR20 | Facility Manager records action and remarks | 3.6 | Not started |
| FR21 | Facility Manager marks Fixed | 3.7 | Not started |
| FR22 | Reporter confirms or reopens | 3.7 | Not started |
| FR23 | Close a Fixed request after N days without reply | 3.8 | Not started |
| FR24 | Notify Administrators and Facility Managers of new requests | 3.4 | Done| FR24: FR24: **Verified** | 15 API tests, 25 screen tests and browser checks: managers and the Administrator told, the sender and deactivated people excluded, the report never lost
| FR25 | Notify reporter when marked Fixed | 3.7 | Not started |
| FR26 | Notify managers when reporter confirms or reopens | 3.7 | Not started |
| FR27 | Notification list, unread count, mark as read | 3.4 | Done |FR27: **Verified** | List, unread count, bell, mark one or all read, ownership; screens and API tested
| FR28 | Summary figures: per status, per location, average time to fix | 4.1 | Not started |
| FR29 | Record security events; Administrator views them | 2.2 (record), 4.2 (view) | Recording started | Login success, failure, lock, logout and session expiry are recorded; no password is ever stored; viewing comes in Step 4.2 |

## Non-functional requirements

| ID | Requirement (short) | Planned step | Status |
|---|---|---|---|
| NFR1 | Usability: first report in under X minutes on a phone | Phase 5 | Groundwork: mobile-first layout, 44 px controls, show-password box, password-manager hints, visible focus outlines |
| NFR2 | Pages respond within 3 s for at least 50 concurrent users | Phase 5 | Not started |
| NFR3 | Saved data survives restart; failed notification does not lose a request | 3.4, Phase 5 | Not started |
| NFR4 | Availability target (paid, always-on deployment only) | Phase 6 | Not started |
| NFR5 | 100 users, at least 50 concurrent, 5,000 requests with photos | Phase 5 | Not started |
| NFR6 | Separate layers, migrations, a test for every requirement | Every step | In progress: layers, migrations and tests exist (44 backend, 15 frontend) |
| NFR7 | Database enforces keys, allowed values, two-photo limit | With each table | Partly verified | Users, sessions and audit_log constraints tested; sessions and audit entries follow their user's removal rules |
| NFR8 | Configuration from environment; backup and export procedure | Phase 5, 6 | Partly: environment configuration and migrations verified; backup procedure pending |

## Security requirements (ASVS 5.0; target level to be confirmed)

| ID | Requirement (short) | Planned step | Status | Evidence |
|---|---|---|---|---|
| SR1 | Argon2id password hashing, never logged | 2.1 | **Verified** | Hashes upgrade automatically at login; passwords never appear in responses, errors or the audit log |
| SR2 | Password policy per NIST SP 800-63B-4 | 2.1 | **Verified** | 13 rule tests; list of 99,840 common passwords; lengths 15 to 128, NFKC |
| SR3 | Login throttling; same message for unknown email and wrong password | 2.2 | **Verified (API)** | Same answer for every failure; lock after 4 failures; unknown emails counted the same way |
| SR4 | Secure session cookie, CSRF protection | 1.3, 2.2 | **Verified** | Cookie flags tested in development and production; the screens send the CSRF header on every change; storage checked empty in the browser |
| SR5 | Role and ownership checks; deny by default | 2.3 onward | **Mechanism verified** | Unknown role gets nothing; refusals logged; every non-open route answers 401 when signed out. Ownership checks (404 for others' data) come with the request endpoints |
| SR6 | Validation, parameterised queries, safe output | 2.1 onward | Partly verified | SQLAlchemy used for all database access so far; email format check; React escapes text |
| SR7 | Photo upload checks and private storage | 3.2 | Not started | |
| SR8 | Access code, verified email, rate limits on registration and reset | 2.5, 2.6 | Partly verified | Access code (encrypted), pause after 10 wrong codes, 3 resends per address per hour; per-visitor limits in Phase 5 |
| SR9 | Single-use, time-limited, hashed tokens | 2.5, 2.6 | **Verified** | Verification links (24 hours) and reset links (1 hour): random, single use, fingerprint only |
| SR10 | Secrets from environment; refuse to start without them | 1.1, 1.2 | **Verified** | 27 configuration tests; start-without-secret check; staged files scanned for passwords before the first commit |
| SR11 | Generic errors; log events without secrets | 1.1, 2.2 | **Verified** | Audit log holds no passwords; refusals logged without naming the permission needed |
| SR12 | HTTPS, security headers, restricted CORS | 1.1, Phase 5, 6 | Partly verified | CORS and hidden docs tested; HTTPS and headers pending |
| SR13 | Application account cannot change the schema | 1.2 | **Verified** | 7 database tests; manual psql check |
| SR14 | Pinned and audited dependencies at every step | Every step | **Verified through Step 1.3** | pip-audit clean (Step 1.2); npm audit: 0 vulnerabilities; package-lock.json and requirements.lock.txt record exact versions |
| SR15 | Data minimisation and retention period | 3.x, Phase 5 | Not started | |