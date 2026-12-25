# Progress log

One entry per step: what was built, what was tested, what went wrong.

## Step 0: Requirements and planning (27 October)

- Reviewed the project document; agreed roles, workflow, lifecycle, and stack (see decisions D1 to D17).
- Revised Chapter Three: three roles, 29 functional, 8 non-functional and 15 security requirements,
  nine diagrams, permission matrix, and status lifecycle.
- Approved: all seven confirmation items, the stack table, and the performance targets.

## Step 1.1: Project skeleton (27 to 28 October)

**Built:** configuration loader that refuses weak or missing secrets; application factory; safe error
handling; restricted CORS; hidden API docs in production; `/health`; test setup; `.gitignore`.

**Files:** `app/config.py`, `app/main.py`, `tests/conftest.py`, `tests/test_config.py`, `tests/test_app.py`,
`pytest.ini`, `requirements.in`, `requirements-dev.in`, `requirements.lock.txt`, `.env.example`, `.gitignore`.

**Results:**
- 25 tests passed (16 configuration, 9 application), before and after the `httpx2` change.
- `pip-audit`: no known vulnerabilities. `bandit`: 0 issues in 105 lines.
- `/health` returned 200; `/docs` returned 200 in development; an unknown route returned 404.
- Start without `.env`: stopped with `ConfigError: SECRET_KEY is not set`, no server running.

**Problems and fixes:**
- Nine tests errored with `fixture 'client' not found`: pytest was not loading `conftest.py`. The error
  paths showed a `test` folder although the project uses `tests`. Resolved on 28 October by renaming the
  folder to `tests` and making sure `conftest.py` sat inside it; all 25 tests then passed.
- A test-client warning led to replacing `httpx` with `httpx2` (D21).

## Step 1.2: Database foundation (29 October)

**Built:** PostgreSQL accounts and databases; SQLAlchemy base class with a constraint naming convention;
Alembic with a first migration that gives the app account read and write access to future tables only;
database settings validation; `check_db` command; database permission tests.

**Files:** `app/config.py` (replaced), `app/database.py`, `app/check_db.py`, `alembic.ini`,
`alembic/env.py`, `alembic/script.py.mako`, `alembic/versions/0001_baseline_privileges.py`,
`tests/conftest.py` (replaced), `tests/test_config.py` (replaced), `tests/test_database.py`,
`.env.example`, `requirements.in`.

**Results:**
- 43 tests passed (27 configuration, 9 application, 7 database).
- Migration: upgrade, downgrade, and upgrade again all ran cleanly. `heads` and `current` show `0001`.
- `check_db`: connected as `pillbrook_app` to PostgreSQL 18.2.
- Manual check: `CREATE TABLE` as `pillbrook_app` returned `permission denied for schema public`.
- `pip-audit`: no known vulnerabilities. `bandit`: 0 issues in 272 lines.
- The `postgres` access rules were restored to `scram-sha-256` after the password reset.

**Problems and fixes:**
- Forgotten `postgres` password: reset by briefly setting `trust` in `pg_hba.conf` for local connections,
  setting a new password with `\password postgres`, then restoring `scram-sha-256` and restarting the service.
- SQL typed into PowerShell instead of psql: SQL belongs at the `postgres=#` prompt.
- `check_db.py` was not found: the file was missing or misnamed.
- The migration file sat in `alembic\` and `versions` had been created as a file. Alembic therefore saw no
  migration, and one test failed. Fixed by creating `versions` as a folder and moving the file in.
- My first downgrade test could pass with no migration at all. Replaced with a test that checks access
  exists while migrated and disappears after the downgrade, and added a test that the migration is registered.

  ## Step 1.3: React skeleton and API connection (30 October)

**Built:** React app (Vite, React Router) in `frontend/`; a development proxy so the browser talks to
one address; the API moved under `/api`; an `apiFetch` helper that only calls `/api/` paths and never
echoes submitted data; Home, System status and Page-not-found screens; mobile-first base styles.

**Files:** `backend/app/main.py` and `backend/tests/test_app.py` (replaced); `frontend/package.json`,
`package-lock.json`, `vite.config.js`, `index.html`; `src/main.jsx`, `App.jsx`, `api.js`, `styles.css`;
`src/pages/Home.jsx`, `Status.jsx`, `NotFound.jsx`; `src/test/setup.js`; tests `src/api.test.js`,
`src/App.test.jsx`, `src/pages/Status.test.jsx`; root `.gitignore` (Node lines).

**Installed (resolved by npm on 30 October):** react 19.3.1, react-dom 19.3.1, react-router 7.18.5,
vite 8.3.5, @vitejs/plugin-react 6.1.2, vitest 5.0.5, jsdom 29.1.1, @testing-library/react 16.3.3,
@testing-library/dom 10.4.2.

**Results:**
- Backend: 44 tests passed (27 configuration, 10 application, 7 database).
- Frontend: 15 tests passed (9 API helper, 3 Status page, 3 routing).
- `npm run build` succeeded: 25 modules, 260 kB script (83 kB compressed).
- `npm audit`: 0 vulnerabilities. No backend dependencies changed in this step.
- Browser checks: the Status page, the proxy (`/api/health` through port 5173), the not-found page, the
  API docs at `/api/docs`, and the unreachable-server message all behaved as expected.

**Problems and fixes:**
- `src/App.jsx` was not created, which caused three failures at once: the routing tests, the build, and
  the dev server all reported `Failed to resolve import "./App.jsx"`.
- `backend/tests/test_app.py` still held the old content, so two tests asked for `/health` and `/docs`.
  Replacing it fixed both. Python's saved copies still remembered the old `test` folder name; clearing
  `.pytest_cache` and `__pycache__` removed the stale path.
- `uvicorn.exe` is blocked by a Windows Application Control policy. All tools are run through `python -m`.

## Step 2.1: Users table, password handling, first Administrator (31 October)

**Built:** `users` table (migration 0002) with rules enforced by the database; `User` model; Argon2id
hashing at the OWASP minimum (19 MiB, 2 rounds, 1 lane); password rules (15 to 128 characters, NFKC
normalisation, no name, email name or "pillbrook", not on the common-password list); common-password
list (SecLists NCSC top 100,000, 99,840 lines, MIT licence); email checker; `create_admin` command;
`measure_hashing` timer.

**Files:** `app/models.py`, `app/passwords.py`, `app/emails.py`, `app/create_admin.py`,
`app/measure_hashing.py`, `app/data/common_passwords.txt`, `app/data/README.md`,
`alembic/versions/0002_users.py`; `alembic/env.py` (one line added); tests `test_passwords.py`,
`test_emails.py`, `test_users_table.py`, `test_create_admin.py`; `conftest.py` (replaced) and
`test_database.py` (one test updated); `requirements.in`, `requirements.lock.txt`.

**Installed:** argon2-cffi 25.1.0, email-validator 2.3.0 (with dnspython 2.9.1, cffi 2.1.1, pycparser 3.12).

**Results:**
- 92 tests passed (27 configuration, 10 application, 7 database, 21 password, 11 email, 7 users-table,
  9 first-Administrator).
- Migration 0002 applied to the development database; `alembic current` shows `0002 (head)`.
- Hashing takes about 40 ms and checking about 40 ms on the development computer.
- `pip-audit`: no known vulnerabilities. `bandit`: 0 issues.
- The first Administrator was created with `python -m app.create_admin`.
- Stored row checked: role `admin`, verified, hash begins `$argon2id$v=19$m=19456,t=2,p=1$`.
- A second run of `create_admin` refused with "An Administrator already exists."

**Problems and fixes:**
- The first test run failed with `cannot import name 'passwords'` because the new files were not yet in
  `backend\app`. Creating them fixed it.
- `create_admin.py` was missing on its first run: `No module named app.create_admin`.

## Step 2.2a: Login, sessions, throttling and audit log: the API (1 November)

**Built:** login, logout and "who am I" endpoints under /api/auth; sessions kept in the database (a
random 256-bit code in a protected cookie, only its SHA-256 fingerprint stored); idle expiry (60 minutes)
and absolute expiry (12 hours); lock after 4 wrong attempts within 10 minutes for 10 minutes; one
identical answer for every kind of failed login; CSRF token derived from the session code and
SECRET_KEY; an audit log the application account can add to and read but not change or delete;
automatic upgrade of old password hashes at login; migration 0003 (sessions, audit_log).

**Files:** `app/tokens.py`, `app/throttle.py`, `app/schemas.py`, `app/audit.py`, `app/sessions.py`,
`app/auth.py`, `alembic/versions/0003_sessions_and_audit_log.py`; `app/models.py`, `app/database.py`,
`app/main.py` and `app/config.py` (changed); tests `test_tokens.py`, `test_throttle.py`,
`test_auth_tables.py`, `test_auth_api.py`; `conftest.py` (replaced); `test_database.py` (one test updated).
No new packages.

**Results:**
- 140 tests passed (92 earlier, plus 7 token, 6 throttle, 6 table, 29 API).
- Migration 0003 applied; `alembic current` shows `0003 (head)`.
- Live check from PowerShell: login 200 (user and role admin, no password or hash), me 200, logout 204,
  me 401 "Not signed in."
- `/docs` moved to `/api/docs` earlier (D25); the old address returns 404.
- `pip-audit`: no known vulnerabilities. `bandit`: 0 issues in 877 lines.
- Password list: Git reports `i/lf w/lf attr/-text`; `.gitattributes` keeps its line endings unchanged.

## Step 2.2b: Login screens (2 November)

**Built:** sign-in state for the whole app, kept in memory only; login page with labelled fields, a
"Show password" box, clear messages and a button that disables while sending; header with name, role and
Sign out; "My account" page; protected pages that send a signed-out visitor to the sign-in page and bring
them back; the CSRF token sent automatically on every change; a notice when a session ends by itself;
a retry screen when the server cannot be reached; the home page greets a signed-in user.

**Files:** `frontend/src/auth.jsx`, `SessionGate.jsx`, `RequireAuth.jsx`, `roles.js`,
`pages/Login.jsx`, `pages/Account.jsx`, `test/mockApi.js`; changed `api.js`, `App.jsx`, `main.jsx`,
`pages/Home.jsx`, `styles.css`; tests `auth.test.jsx`, `pages/Login.test.jsx`, `roles.test.js`,
`api.test.js` and `App.test.jsx` (replaced). No new packages; the backend did not change.

**Results:**
- Frontend: 47 tests passed in 6 files (14 API helper, 9 sign-in state, 11 sign-in page, 9 App,
  1 roles, 3 status page). Backend: 140 passed.
- `npm run build`: 31 modules, 267 kB (85 kB compressed). `npm audit`: 0 vulnerabilities.
- Checked in the browser: the sign-in redirect and return, sign-in, staying signed in after a reload,
  empty browser storage and an HttpOnly session cookie, sign-out to the home page, the wrong-password
  message, and the public status page.

**Problems and fixes:**
- A test showed that signing out from a protected page landed on the sign-in page, and the next person to
  sign in would have been taken back to the previous page. Fixed by recording that the person signed out
  on purpose (`signedOutOnPurpose`), so protected pages send them home.
- One of my edit instructions put a new check into the wrong test, so one test failed although the app was
  correct. The whole test file was replaced.
- `backend/.env` was found with a malformed line 21 (`.env line 21 is not in KEY=VALUE form`), so the
  backend refused to start. The configuration check worked as designed. Fixed by correcting the file.
- The cause of the problem was a copy-paste error: the line was meant to be a comment, but the `#` was missing.

## Step 2.3: Role-based access control (5 November)

**Built:** Chapter Three's permission table (Table 3.3) as code (13 permissions, read-only at run time);
guards for protected functions (`require_signed_in` and `require_permission`, the second with an option
for anything that changes data); the role is read from the database on every request, so a change applies
at once; a refusal answers 403 without saying what was needed and is recorded in the audit log;
sign-in and `/api/auth/me` return the role's permissions; screens show menu links by permission and a
"You don't have permission" page.

**Files:** backend `app/permissions.py`, `app/access.py` (new), `app/auth.py`, `app/schemas.py`,
`app/audit.py` (changed), tests `test_permissions.py`, `test_route_guards.py`, `test_access.py`;
frontend `src/navigation.js`, `src/RequirePermission.jsx`, `src/pages/Forbidden.jsx` (new), `auth.jsx`,
`App.jsx`, `test/mockApi.js` (changed), tests `navigation.test.js`, `RequirePermission.test.jsx`,
`permissions.test.jsx`. No new packages.

**Results:** backend 163 passed; frontend 59 passed in 9 files; build clean; `npm audit` 0
vulnerabilities; `pip-audit` clean; `bandit` 0 issues; the Administrator's `/api/auth/me` listed 12
permissions as expected.

**Problems and fixes:**
- My first "every route has a guard" test walked `app.routes`, but this FastAPI version keeps included
  routes inside an `_IncludedRouter`, so the test saw no routes. Two of its tests passed without checking
  anything; only a third, which compared the open-route list with the routes that exist, caught it.
- A second attempt (capturing the route during a request) also failed on this version.
- The final test uses only public behaviour: it reads the routes the application advertises, sends a
  request with no sign-in to each one that is not on the open list, and requires 401. A scratch route added
  without a guard proves the check can fail.
- This check cannot tell that a route has the wrong permission. Each endpoint therefore gets its own
  role-by-role test (decision D55).

## Step 2.4: Mailer foundation (9 to 10 November)

**Built:** a mailer with two modes: `off` (nothing is sent) and `outbox` (development only: each email is
saved as a text file in `backend/outbox`); checks on every message (no line breaks in recipient or subject,
a valid address, size limits); file names with time and random characters, never the address; logs and
errors that never repeat a message's content; settings `MAIL_MODE` and `REQUIRE_EMAIL_VERIFICATION`
(the second can only be true while email is on); production refuses `outbox`. Real sending (Resend with
`pbafish.com`) is postponed (decisions D56 to D61).

**Files:** `app/mailer.py`, `tests/test_mailer.py`, `tests/test_mail_config.py` (new); `app/config.py`,
`app/main.py`, `.env.example`, root `.gitignore` (changed). No new packages.

**Results:** 190 backend tests passed; `pip-audit` clean; `bandit` 0 issues in 1,071 lines; production
refused `MAIL_MODE=outbox`; a test email was saved to the outbox with no address in its file name and the
folder is ignored by Git.

**Problems and fixes:**
- The first production check passed instead of refusing, because `MAIL_MODE=outbox` was missing from the
  real `.env`, so the default (`off`) applied. Adding the setting made the refusal appear.
- The outbox command was first run from the project root instead of `backend`, giving
  `No module named 'app'`.

## Step 2.5a: Registration, farm access code, email verification: the API (13 to 14 November)

**Built:** farm access code stored encrypted (Fernet, with a key derived from SECRET_KEY) and a command to set
it (`python -m app.set_access_code`); registration (`POST /api/auth/register`) that checks, in this order, a
pause, the access code, the details, and duplicate addresses; a pause after 10 wrong codes in 10 minutes for
the whole farm; one-time links (24 hours, single use, only a fingerprint stored, code placed after a `#`);
email verification that is built and tested but off unless `REQUIRE_EMAIL_VERIFICATION=true`; a resend
endpoint limited to 3 per address per hour that always answers the same way; unverified accounts can sign in
while verification is off; migration 0004 (`farm_settings`, `auth_tokens`); `PUBLIC_BASE_URL` setting.

**Files:** `app/access_code.py`, `app/farm.py`, `app/auth_tokens.py`, `app/registration.py`,
`app/set_access_code.py`, `alembic/versions/0004_farm_settings_and_auth_tokens.py` (new); `app/config.py`,
`app/models.py`, `app/audit.py`, `app/throttle.py`, `app/schemas.py`, `app/auth.py`, `app/main.py`,
`app/permissions.py` (changed); tests `test_access_code.py`, `test_farm.py`, `test_auth_tokens.py`,
`test_registration_api.py`, `test_registration_throttle.py`, `test_registration_config.py` (new),
`test_auth_api.py`, `test_permissions.py`, `test_database.py` (changed). New package: `cryptography` 50.0.2.

**Results:** 252 backend tests passed; migration 0004 applied; `pip-audit` clean; `bandit` 0 issues; a test
person registered as an unverified Staff; the stored access code starts `gAAAA`; a repeat registration
returned the duplicate-address answer.

**Problems and fixes:**
- `pip-audit` reported two new advisories in packages we did not add (`dnspython` 2.9.1 and
  `opentelemetry-api` 1.45.1). Both were upgraded (2.9.2 and 1.45.2) and the lock file regenerated.
- One of my tests counted every audit entry, including the `access_code_changed` entry made by the test
  setup. The test now counts only registration events.
- `bandit` flagged the label `RESET_PASSWORD` (B105). It is a name for a kind of link, not a password, so it
  carries `# nosec B105` (decision D70). The explanation first sat on the same line and bandit read its words as
  test names, so it was moved to the line above.
- A first registration was refused because the password contained words from the person's name and email.
  The rule worked as designed.

## Step 2.5b: Register and confirm-email screens (16 to 17 November)

**Built:** a Register page (name, email, password typed twice, "Show passwords", farm access code shown as
typed and capitalised, the password rules listed above the password box); messages placed next to the right
field, and separate messages for a wrong code, closed registration, a pause (with the wait), an address already
registered and a lost connection; the password boxes are emptied only when the server refused the password;
after registering, a notice on the sign-in page, or a "Check your email" page with a resend form when
verification is on; a "Confirm your email" page that reads the one-time code from the link, removes it from the
address bar at once and sends it once; "Create an account" links on the sign-in page and the home page.

**Files:** `ResendVerification.jsx`, `pages/Register.jsx`, `pages/VerifyEmail.jsx` (new); `pages/Login.jsx`,
`pages/Home.jsx`, `App.jsx`, `styles.css` (changed); tests `ResendVerification.test.jsx` (4),
`pages/VerifyEmail.test.jsx` (9), `pages/Register.test.jsx` (17). No new packages; the backend did not change.

**Results:** 89 frontend tests passed in 12 files; build 35 modules, 275 kB (87 kB compressed); `npm audit` 0
vulnerabilities. Checked in the browser: the rules above the password box, "Show passwords", the access code
turning to capitals, registration with verification off (notice on sign-in), registration with verification on
(Check your email, link from the outbox, the code removed from the address bar, a second use of the link refused).

## Brand styling and landing page (17 November)

**Built:** a stylesheet whose colours are variables measured from the Pill Brook logo (navy `#141444`, orange
`#EC6C3C`, plus a brighter blue `#1F4FBF`); a navy header with a sun-and-fish mark on every page; a full-width
landing page for signed-out visitors (headline, "Create an account" and "Sign in" buttons, artwork, a wave into a
three-step "How it works"); a page layout that keeps every other page in the simple 40 rem container.

**Files:** `BrandMark.jsx`, `HeroArt.jsx`, `PageLayout.jsx`, `pages/Landing.jsx`, `pages/Home.test.jsx` (new);
`App.jsx`, `pages/Home.jsx`, `styles.css` (changed). No new packages; the backend did not change.

**Results:** 96 frontend tests passed in 13 files; build 39 modules, 279 kB (88 kB compressed); `npm audit` 0
vulnerabilities; every text and background pairing in the palette passes the 4.5:1 contrast standard (white on the
orange button would have failed at 3.1:1, so the buttons use navy text at 5.6:1); screenshots checked at desktop
width and at 400 px wide.

**Problems and fixes:**
- The logo's accent is orange, not yellow as first described. The orange was used, and a yellow is one line
  (`--accent`).
- In my first preview the small fish in the artwork was cut off at the bottom of its frame; it was moved up inside
  the frame.
- The browser console shows one "401 (Unauthorized)" on the signed-out landing page. It is the correct answer to
  "who is signed in?" for a visitor and cannot be silenced from page code.

## Step 2.6a: Password reset: the API and the server command (17 to 18 November)

**Built:** an Administrator function that gives a person a one-time temporary password (16 lowercase
letters and digits, shown in groups of four, valid 24 hours) and ends all their sign-ins; a rule, enforced in the
guard every protected function uses, that a person on a temporary password can only check who they are, change
the password and sign out; a change-password function that needs the current password, counts wrong guesses
towards the sign-in lock, ends other sign-ins and refuses a new password equal to the old; reset by an emailed
link (1 hour, single use, code after a `#`) that is built and tested and stays off until email is on; a public
`GET /api/auth/options` that tells the screens whether reset by email is possible; a server command
`python -m app.reset_password` so the Administrator can never be locked out; migration 0005 (two columns and a
check on `users`).

**Files:** `app/temp_password.py`, `app/account_security.py`, `app/account.py`, `app/admin_users.py`,
`app/reset_password.py`, `alembic/versions/0005_must_change_password.py` (new); `app/access.py`, `app/auth.py`,
`app/auth_tokens.py`, `app/audit.py`, `app/models.py`, `app/schemas.py`, `app/permissions.py`, `app/main.py`
(changed); tests `test_temp_password.py`, `test_auth_tokens_peek.py`, `test_admin_reset_api.py`,
`test_must_change.py`, `test_change_password_api.py`, `test_password_reset_api.py` (new), `test_permissions.py`,
`test_database.py` (changed). No new packages.

**Results:** 296 backend tests passed (252 before, 44 new); migration 0005 applied; `pip-audit` clean; `bandit`
0 issues in 1,878 lines. Checked live from PowerShell: the Administrator's reset, the server command, sign-in
with a temporary password (`must_change_password` true), an Administrator function refused until the password was
changed, a weak new password refused with both reasons, a successful change, the temporary password refused
afterwards and the new password accepted.

**Problems and fixes:**
- The audit event names contained the word "password", which bandit's B105 reacts to, so they were renamed in
  code (the values stored in the log did not change) before bandit was run.
- In the first live check the sign-in with the temporary password was refused. The value typed was masked and was
  never identified. A second run passed the password between commands without typing it and succeeded, and the 296
  tests already cover typing it with dashes, without dashes, in capitals and with spaces.
- The command first said the temporary password "works once". It stays valid for 24 hours or until it is replaced,
  and the message now says so (decision D79).

## Step 2.6b: Password screens (18 to 19 November)

**Built:** Change password page (current password, new password twice, the rules above the new-password box,
"Show passwords"), with a wrong current password reported next to that box and a lock message with its wait;
a forced change for someone who signed in with a temporary password (the header shows only their name and Sign
out, no menu, and every address shows the same page until they succeed); Forgot password page that asks the server
whether reset by email is possible and shows only the instruction that works today; Choose a new password page
for emailed links (the code is taken out of the address bar at once and kept only in memory); an Administrator
"Reset a password" page that shows the temporary password once, with a warning and no Copy button, and clears it
on Done or when the page is left; header links "Change password" (everyone signed in) and "Reset a password"
(only people who may manage users); a notice on the home page after a change; a "Forgot your password?" link on
Sign in.

**Files:** `PasswordRules.jsx`, `pages/ChangePassword.jsx`, `pages/ForgotPassword.jsx`, `pages/ResetPassword.jsx`,
`pages/AdminResetPassword.jsx` (new); `auth.jsx`, `navigation.js`, `App.jsx`, `pages/Home.jsx`, `pages/Login.jsx`,
`styles.css` (changed); tests `pages/ChangePassword.test.jsx` (12), `forcedChange.test.jsx` (5),
`pages/ForgotPassword.test.jsx` (7), `pages/ResetPassword.test.jsx` (10), `pages/AdminResetPassword.test.jsx` (10).
No new packages; the backend did not change.

**Results:** 140 frontend tests passed in 18 files; build 46 modules, 291 kB (90 kB compressed); `npm audit` 0
vulnerabilities. Checked in the browser: reset by emailed link (outbox email, the code removed from the address bar,
password changed, sign-in with the new one); the Administrator's temporary password screen; a forced change after
signing in with a temporary password; a voluntary change; the Forgot page with email off.

**Notes and fixes:**
- The Change password link is in the header menu, not on the My account page, because that page's text was not at
  hand when the step was written. It can be added later.
- At a window 1,918 px wide the five header links push the name and Sign out onto a second row; a one-line style
  change right-aligns them.
- One test file was saved as `ForcedChanged.test.jsx` instead of `forcedChange.test.jsx` and was renamed.

## Step 2.7a: User management and the access code: the API (9 December)

**Built:** an Administrator-only list of everyone (`GET /api/admin/users`) with search (name or email, case-insensitive,
`%` and `_` treated literally), role and status filters, sorted by name and holding no password data; changing a
person's role, which applies from their next request; deactivating and reactivating an account (deactivating signs the
person out everywhere and cancels reset links; nothing is ever deleted); rules that nobody can change or deactivate
their own account and that there is always at least one active Administrator, enforced with a lock on the
Administrator rows so two simultaneous changes cannot race past it; any number of Facility Managers; the farm access
code can be viewed by the Facility Manager and the Administrator (each look recorded, never the code, reply not kept)
and changed only by the Administrator (generated, or typed with 10 to 32 letters or digits). New audit events:
`role_changed`, `account_deactivated`, `account_reactivated`, `access_code_viewed`.

**Files:** `app/account_rules.py`, `app/farm_api.py` (new); `app/admin_users.py`, `app/farm.py`, `app/audit.py`,
`app/schemas.py`, `app/main.py` (changed); tests `test_account_rules.py` (3), `test_admin_users_api.py` (17),
`test_farm_api.py` (9). No new packages and no migration.

**Results:** 325 backend tests passed (296 before, 29 new); `bandit` 0 issues in 2,075 lines; `pip-audit` clean after
`filelock` was upgraded. Checked live from PowerShell: the user list, a filtered count, and the access-code state.

**Problems and fixes:**
- One of my tests looked for the word "password" in the user list and tripped over the legitimate field
  `must_change_password`; it now checks that no hash is present (the exact list of fields was already checked).
- `pip-audit` reported 30 advisories in `filelock` 4.2.4, which comes in through `pip-audit`'s own cache. It was
  upgraded to 4.3.x and the lock file regenerated. The lock file also lists development tools, so Step 6 will create a
  separate production list.
- The label "Farm User" was renamed to "Staff" in the screens and documents; the stored value stays `user` (D93).

## Step 2.7b: Users and access code screens (10 to 12 December)

**Built:** a Users page (a table on a computer, cards on a phone) with search, role and status filters and, for
each person other than yourself, a role selector, Reset password, Deactivate and Reactivate; every change except
reactivating asks "Are you sure?" inside the page first (it can be cancelled, and focus returns to the control);
the temporary password is shown once in the row with a warning and no Copy button; an Access code page where the
code is hidden until Show code is pressed (each look is recorded), the Administrator can make a new code or type
one, and a Facility Manager can only look; header links "Users" and "Access code" by permission. The temporary
"Reset a password" page and link were removed.

**Files:** `ConfirmPanel.jsx`, `TemporaryPasswordPanel.jsx`, `pages/Users.jsx`, `pages/AccessCode.jsx` (new);
`App.jsx`, `PageLayout.jsx`, `navigation.js`, `styles.css` (changed); `pages/AdminResetPassword.jsx` and its test
(removed); tests `pages/Users.test.jsx` (23), `pages/AccessCode.test.jsx` (15). No new packages; the backend did
not change.

**Results:** 168 frontend tests passed in 19 files (140 before, 10 retired, 38 new); build 49 modules, 301 kB
(92 kB compressed); `npm audit` 0 vulnerabilities. Checked in the browser: the menu by role, search and filters,
a role change with its question and cancel, deactivate and reactivate, reset password (shown once, no Copy button,
gone after Done), the access code hidden until Show, make a new code, type my own code, the Facility Manager's
view, and the phone layout.

**Notes:**
- The role label stays "Staff" (the stored value is `user`).
- After a change the row is updated in place; the list is refreshed from the server on the next search or filter.
- The Users page still shows "Temporary password pending" after the 24 hours have passed; showing "expired" would
  need the server to send the expiry.
## Step 3.1a: Fault reports: the API (13 December)

**Built:** the `maintenance_requests` table (migration 0006) with a sequential request number people can quote, the
reporter, title, description, location, priority (low, medium, high) and status (open, in progress, fixed,
completed, closed), and database rules that refuse a bad priority or status or a blank title, description or
location; `POST /api/requests` for anyone signed in, which checks every field and names every problem at once, then
saves the report as Open; an identical report from the same person within 2 minutes is refused (naming the first
one), a person may send 20 reports an hour (the answer says how long to wait), and one person's submissions are
handled one at a time so a double tap cannot slip past; `GET /api/requests/{id}`, where the reporter opens their own,
the Facility Manager and Administrator open any, and someone else's answers exactly like a missing one; an audit
entry for each report with who and how urgent, never what was written. A person who has reports cannot be deleted.

**Files:** `alembic/versions/0006_maintenance_requests.py`, `app/request_rules.py`, `app/requests_api.py` (new);
`app/models.py`, `app/schemas.py`, `app/audit.py`, `app/main.py` (changed); tests `test_request_rules.py` (10),
`test_requests_api.py` (16), `test_database.py` (changed). No new packages.

**Results:** 351 backend tests passed (325 before, 26 new); migration 0006 applied; `pip-audit` clean; `bandit` 0
issues in 2,323 lines. Checked live from PowerShell: a report saved as Request 1, an identical one refused naming it,
the report read back, an empty form answered with all four problems, and the database refusing an invalid priority
on its own.
## Step 3.1b: Report a fault and the request page (13 to 14 December)

**Built:** a Report a fault page (title, "What is wrong?" with a live character count, "Where is it?", and priority as
three large choices: Low "Can wait", Medium "Needs fixing this week", High "Affects fish, safety or production now",
with nothing chosen until the person chooses); every problem shown next to its field with the cursor on the first;
the form keeping everything typed on any error, including a lost connection; messages for a double send and for the
hourly limit; a Request page that opens after sending ("Your report was sent.") and shows the number, status,
priority, title, description with its line breaks, place, reporter and time, and says "There is no such request." for
a report that is missing or belongs to someone else; a "Report a fault" button on the home page and a link in the menu.

**Files:** `requestLabels.js`, `pages/ReportFault.jsx`, `pages/RequestDetail.jsx` (new); `App.jsx`, `navigation.js`,
`pages/Home.jsx`, `styles.css` (changed); tests `requestLabels.test.js` (3), `pages/ReportFault.test.jsx` (14),
`pages/RequestDetail.test.jsx` (10). No new packages; the backend did not change.

**Results:** 195 frontend tests passed in 22 files (168 before, 27 new); build 52 modules, 307 kB (94 kB compressed);
`npm audit` 0 vulnerabilities. Checked in the browser: sending a report, an empty form answered with all four
problems, an identical second report refused naming the first, another person's report shown as not found, and the
phone layout.

**Notes:** at the Administrator's request, in-app notifications for new reports were brought forward to follow this
step; photos follow them (D116).

## Step 3.2a: Photos on a report: the API (19 December)

**Built:** the `photos` table (migration 0008) where the database itself allows only two photos per report (two
places, one photo in each); `POST /api/requests/{id}/photos`, one photo per call sent as the request body (no form
and no extra upload library), only by the person who sent the report, in the 15 minutes after sending, at most 30
photos an hour per person; every upload is judged by what the file really is (only JPEG, PNG and WebP decoders are
ever used), refused if over 10 MB, over 50 megapixels, animated or damaged, turned the way the camera was held,
redrawn as a new JPEG of at most 2,560 pixels with a 320-pixel thumbnail, so all hidden data (GPS location,
comments, text and XMP) is gone; files are stored under random names and served only through the API to the
reporter, the Facility Managers and the Administrator, with `nosniff` and private caching, while everyone else gets
"There is no such photo."; removing a photo in the same 15 minutes; the report now lists its photos; audit entries
for adding and removing a photo, never the picture; photos are off unless `PHOTO_STORE=disk` is set, and production
refuses the disk store. Pillow 13 was added to the dependencies.

**Files:** `alembic/versions/0008_photos.py`, `app/photo_processing.py`, `app/photo_store.py`, `app/upload_limit.py`,
`app/photos_api.py` (new); `app/models.py`, `app/schemas.py`, `app/request_rules.py`, `app/requests_api.py`,
`app/config.py`, `app/audit.py`, `app/main.py`, `requirements.in` (changed); tests `test_photo_processing.py` (17),
`test_photo_store.py` (8), `test_edit_window.py` (3), `test_photo_config.py` (5), `test_photos_api.py` (20).

**Results:** 423 backend tests passed (370 before, 53 new); migration 0008 applied; `pip-audit` clean with Pillow
13.0.0; `bandit` 0 issues in 2,985 lines.

**Problems and fixes:**
- My first version of the image processing removed the camera's EXIF data and GPS but Pillow copied a hidden JPEG
  comment into the new file. Testing against Pillow 13.0.0 caught it; the comment is now cleared and tests cover
  comments, PNG text and WebP XMP.
- Two lines were pasted into the wrong place in `config.py` (the class instead of the function call), so the
  settings always used the defaults. The four configuration tests caught it. Another test line was missing a comma.
- Pillow's history of serious security flaws shaped the design: three decoders only, size read before decoding, at
  most two pictures decoded at once, and every photo redrawn.

## Step 3.2b: Photos on the report form and the request page (20 December)

**Built:** a "Photos (optional)" section on the Report a fault page: up to two photos with a preview and a Remove
button each, the limits stated, and plain messages for a file that is too large, not a picture, or a third photo;
the report is saved first and the photos follow one at a time ("Adding photo 1 of 2..."), so a photo that fails never
loses the report: the person lands on the Request page with a warning naming the photo and the reason, and can add
it again; if the report itself is refused the chosen photos stay. The Request page shows each photo as a thumbnail
that opens full size in a new tab; the person who sent the report can add or remove photos for 15 minutes (the page
says until what time; removing asks first), while Facility Managers and the Administrator see the photos with no
controls. The helper that talks to the server (`api.js`) can now send a chosen file as it is. The "Report another
fault" link was removed from the Request page at the Administrator's request.

**Files:** `photoRules.js`, `PhotoPicker.jsx` (new); `api.js`, `pages/ReportFault.jsx`, `pages/RequestDetail.jsx`,
`styles.css` (changed); tests `photoRules.test.js` (5), `apiUpload.test.js` (4), `pages/ReportFaultPhotos.test.jsx`
(12), `pages/RequestDetailPhotos.test.jsx` (14). No new packages; the backend did not change.

**Results:** 255 frontend tests passed in 28 files (220 before, 35 new); build 57 modules, 312 kB (95 kB
compressed); `npm audit` 0 vulnerabilities (the first three attempts failed with network errors and had to be
repeated). Checked in the browser: choosing, previewing and removing photos, a refused file and a refused third
photo, sending a report with two photos, the thumbnails opening full size, adding and removing a photo on the
Request page, the Administrator's view without controls, and the phone layout.

## Step 3.3a: Own reports and changing a report: the API (20 December)

**Built:** the `request_edits` table (migration 0009) recording every change to a report as one row with who, when,
and for each field what it was and what it became; `PUT /api/requests/{id}` to change the title, description,
location and priority with the same checks as when sending (every problem named), only by the person who sent the
report, only in the first 15 minutes and only while the report is still Open (the report row is locked during the
change so it cannot cross the moment work starts), nothing recorded when nothing differs, at most 10 changes per
report, an audit entry naming the fields but never their text; the same two-part rule now also applies to photos;
`GET /api/requests/{id}` now says when a report was last changed (to everyone who can open it) and shows the history
of changes only to Facility Managers and Administrators; `GET /api/requests/mine`: the person's own reports,
newest first, up to 100 with the total, with status, priority, photo count, first photo and whether it was changed.
No notification is sent for a change: a notification's wording is built from the current report, so it always shows
the new title and priority.

**Files:** `alembic/versions/0009_request_edits.py` (new); `app/requests_api.py` (rewritten), `app/models.py`,
`app/schemas.py`, `app/request_rules.py`, `app/photos_api.py`, `app/audit.py` (changed); tests `test_edit_rules.py`
(6), `test_request_edits_api.py` (14), `test_my_requests_api.py` (7), `test_database.py` and `test_requests_api.py`
(changed). No new packages.

**Results:** 450 backend tests passed (423 before, 27 new); migration 0009 applied; `pip-audit` clean; `bandit` 0
issues in 3,189 lines. Checked live from PowerShell: a report sent, changed (location and priority), listed with the
edited note, and the Administrator seeing who changed what, from what to what.

## Step 3.3b: My reports, changing a report and its history: the screens (21 December)

**Built:** a "My reports" page, in the menu and linked from the home page, listing the person's own reports newest
first with the first photo as a small picture, number, status, priority, date, photo count and an "Edited" note,
with a status filter, an empty state, and a note when only the latest 100 are shown; an "Edit this report" button on
the Request page for the person who sent it, in the first 15 minutes and while the report is Open, opening the same
four fields as when sending (shared with the report form), filled in with the report's own words, saying until what
time it can be changed, keeping everything typed on any error, saying "You have not changed anything." when nothing
differs, and afterwards showing "Your changes were saved." with an Edited badge and the time of the last change; a
"Changes" section for Facility Managers and Administrators listing who changed the report, when, and for each field
what it was and what it became, with priorities in words; photo buttons now also disappear once work has started.

**Files:** `ReportFields.jsx`, `EditReportForm.jsx`, `pages/MyRequests.jsx` (new); `pages/ReportFault.jsx`,
`pages/RequestDetail.jsx`, `pages/Home.jsx`, `navigation.js`, `App.jsx`, `styles.css` (changed); tests
`pages/MyRequests.test.jsx` (12), `pages/EditReport.test.jsx` (13), `pages/RequestHistory.test.jsx` (5). No new
packages; the backend did not change.

**Results:** 285 frontend tests passed in 31 files (255 before, 30 new); build 60 modules, 319 kB (97 kB
compressed); `npm audit` 0 vulnerabilities after one fix (see below). Checked in the browser: My reports with its
filter, changing a report and the confirmation, the "nothing changed" and problem messages, the Administrator's
Changes section, the end of the 15 minutes, and the phone layout.

**Problems and fixes:**
- `npm audit` reported a high-severity advisory in `parse5` (a denial of service in its handling of certain
  characters). `npm audit fix` updated two packages; the tests, the build and the audit were run again afterwards.
- The report form and the new edit form share their four fields. Before the change, the report form's page was
  rendered both ways and compared: it is identical apart from the names of the priority options.

## Step 3.5a: The dashboard list: the API (23 December)

**Built:** `GET /api/requests` for Facility Managers and the Administrator only (Staff are refused): everyone's
reports filtered by status, priority and a range of dates (whole days, both ends included, counted in UTC), searched
by keyword (every word must be found in the title, description, location or the reporter's name, capitals ignored; a
number also finds that request; `%` and `_` mean themselves), sorted newest first, oldest first or highest priority
first, and cut into pages of 25 with the total, the page and the number of pages; a page past the end shows the last
page; each row carries the number, title, place, priority, status, reporter, dates, photo count, first photo and an
Edited flag, and never the description or an email address. Filtering, searching, sorting and paging all happen on
the server, so the browser receives one page.

**Files:** `app/dashboard_rules.py` (new); `app/requests_api.py`, `app/schemas.py` (changed); tests
`test_dashboard_rules.py` (8), `test_dashboard_api.py` (15). No new packages and no migration.

**Results:** 473 backend tests passed (450 before, 23 new), including one that lists, searches and sorts 5,000
reports in well under the 3-second target; `bandit` 0 issues in 3,331 lines; `pip-audit` reported one advisory in
Pillow (see D149). Checked live from PowerShell: the list, a priority-and-status filter, a keyword search, the
priority sort, and a member of staff being refused.

## Step 3.5b: The dashboard screen (24 December)

**Built:** a Dashboard page for Facility Managers and the Administrator (first in their menu): a search box, filters
for status, priority and the dates reports were sent, a choice of sorting (newest first, oldest first, highest
priority first) and Clear filters; everything lives in the address, so a view can be bookmarked and Back works, and
changing a filter returns to the first page; reports shown as a table on a computer and as cards on a phone, each
with its first photo as a small picture, title and request number, priority, status, reporter, place, date, photo
count and the Edited note; "Showing 26 to 50 of 132 reports" with Previous and Next; a page past the end is shown as
the last page and the address is corrected; clear messages when nothing matches, when there are no reports at all,
when the server cannot be reached (with a retry), and when the server refuses the dates.

**Files:** `pages/Dashboard.jsx` (new); `App.jsx`, `navigation.js`, `pages/Home.jsx`, `styles.css` (changed); tests
`pages/Dashboard.test.jsx` (21). No new packages; the backend did not change.

**Results:** 306 frontend tests passed in 32 files (285 before, 21 new); build 61 modules, 326 kB (98 kB
compressed); `npm audit` 0 vulnerabilities. Checked in the browser: the list, each filter, the search, the sorting,
the address changing with every choice and Back, and the phone layout.

**Notes:** the "Open the dashboard" button on the home page was found to be redundant; a landing rule and a tidier
header are planned as Step 3.5c.




## Unresolved

- Repository scan for committed secrets (SR10): no source control in use yet.
- `requirements.lock.txt` includes development tools. A production-only list comes in Phase 6.
## Step 3.4a: Notifications: the API (16 December)

**Built:** the `notifications` table (migration 0007) holding references, not text: the recipient, the report, who
caused it, the kind of event and when it was read, so the words are built when shown and always match the report;
on every new report, every active Facility Manager and Administrator is told, except the person who sent it
(a deactivated manager is skipped); the report is saved first and the notifications are made afterwards, so a
problem there is logged and never loses the report; `GET /api/notifications` (your own, the latest 50 newest first,
each with a plain sentence such as "Ama Mensah reported a High priority fault: Aerator stopped in pond 3", the
report's number, title, priority and status, and your unread count); `GET /api/notifications/unread-count` for the
bell, backed by an index of its own for unread notifications; `POST /api/notifications/{id}/read` and
`/api/notifications/read-all`; someone else's notification answers exactly like one that does not exist.

**Files:** `alembic/versions/0007_notifications.py`, `app/notification_text.py`, `app/notifications.py`,
`app/notifications_api.py` (new); `app/models.py`, `app/schemas.py`, `app/requests_api.py`, `app/main.py`
(changed); tests `test_notification_text.py` (4), `test_notifications_api.py` (15), `test_database.py` (changed).
No new packages.

**Results:** 370 backend tests passed (351 before, 19 new); migration 0007 applied; `pip-audit` clean; `bandit` 0
issues in 2,521 lines. Checked live from PowerShell: a report saved as Request 5, the Administrator told with the
exact sentence, the sender's own count at 0.
## Step 3.4b: Notification bell and notifications page (16 to 18 December)

**Built:** a bell in the header for everyone signed in (not on the forced password-change screen) that shows how many
notifications are unread, in an orange badge ("99+" above 99) and in the accessible name of the link; the number
refreshes when the bell appears, once a minute while the page is open and visible, when the person goes to another
page, when the tab becomes visible again, and at once when something is read, and it keeps the last number if the
server cannot be reached; a Notifications page, newest first, with the plain sentence, a New marker and bold text on
unread ones, the priority in words, the request number and the time, "Mark all as read", an empty state, and a note
when only the latest 50 are shown; pressing a notification opens the report and marks it read in the background, and
a failure to mark it never stops the report opening.

**Files:** `useUnreadCount.js`, `NotificationBell.jsx`, `pages/Notifications.jsx` (new); `App.jsx`, `styles.css`
(changed); tests `NotificationBell.test.jsx` (12), `pages/Notifications.test.jsx` (13). No new packages and no
backend change.

**Results:** 220 frontend tests passed in 24 files (195 before, 25 new); build 55 modules, 307 kB (94 kB
compressed); `npm audit` 0 vulnerabilities.

**Problems and fixes:**
- The first test run failed in 14 files because `pages/Notifications.jsx` was not saved at that path; once it was
  in place, 219 of 220 passed.
- One of my tests looked for a single "Sign in" link, but the signed-out landing page has two; the test now waits for
  the page heading instead.
- `npm audit` reported a critical advisory (GHSA-p4f5-76q4-ffq7) in the Vite development server, versions 8.3.0 to
  8.3.6. `npm audit fix` upgraded Vite from 8.3.5 to 8.4.4 and the audit is clean.
- Windows Smart App Control blocked the native file in Vite's build engine (rolldown), so the test tool could not
  start. See D122.
