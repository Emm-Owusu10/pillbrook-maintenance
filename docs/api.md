# API reference (so far)

All addresses start with `/api`. Interactive documentation is at `/api/docs` in development only.

| Method | Address | Who | What it does |
|---|---|---|---|
| GET | `/api/health` | anyone | `{"status":"ok"}` |
| POST | `/api/auth/login` | anyone | Body `{"email", "password"}` (JSON only). On success returns the user, the role's `permissions` and a CSRF token, and sets the session cookie |
| GET | `/api/auth/me` | signed in | Returns the user, the role's `permissions` and the CSRF token |
| POST | `/api/auth/logout` | signed in | Needs the `X-CSRF-Token` header. Ends the session and clears the cookie. Harmless if nobody is signed in |
| POST | `/api/auth/register` | anyone | Body `{"name", "email", "password", "access_code"}`. Needs the farm access code. Creates a Staff. Returns `verification_required` and `verification_email_sent` |
| POST | `/api/auth/verify-email` | anyone | Body `{"token"}`. Confirms an address once with the code from an email |
| POST | `/api/auth/resend-verification` | anyone | Body `{"email"}`. Always answers 202 with the same message |
| GET | `/api/auth/options` | anyone | `{"email_reset_available": true or false}` |
| POST | `/api/auth/change-password` | signed in | Body `{"current_password", "new_password"}` plus `X-CSRF-Token`. Works even on a temporary password. Returns 204 |
| POST | `/api/auth/forgot-password` | anyone | Body `{"email"}`. Always answers 202 with the same message |
| POST | `/api/auth/reset-password` | anyone | Body `{"token", "new_password"}` with the code from an emailed link. Returns 204 |
| POST | `/api/admin/users/reset-password` | `manage_users` | Body `{"email"}` plus `X-CSRF-Token`. Returns the name, email, a one-time `temporary_password` and `expires_at` (`Cache-Control: no-store`) |
| GET | `/api/admin/users` | `manage_users` | Query `q`, `role`, `status`. One list with `total`; no password data |
| PUT | `/api/admin/users/{user_id}/role` | `manage_users` | Body `{"role"}` plus `X-CSRF-Token`. Returns the person's row |
| POST | `/api/admin/users/{user_id}/deactivate` | `manage_users` | Plus `X-CSRF-Token`. Signs the person out everywhere |
| POST | `/api/admin/users/{user_id}/reactivate` | `manage_users` | Plus `X-CSRF-Token` |
| GET | `/api/farm/access-code` | `view_access_code` | `{"state", "access_code", "updated_at"}`; `Cache-Control: no-store`; each look is recorded |
| PUT | `/api/farm/access-code` | `change_access_code` | Body `{"code"}` (optional; empty means generate) plus `X-CSRF-Token` |
| POST | `/api/requests` | `submit_request` | Body `{"title", "description", "location", "priority"}` plus `X-CSRF-Token`. Returns 201 with the report |
| GET | `/api/requests/{request_id}` | `view_own_requests` | Your own report, or any report for the Facility Manager and Administrator; otherwise 404 |
| GET | `/api/notifications` | `view_own_notifications` | Your own, the latest 50, newest first, each with a sentence and its report; also `unread_count` |
| GET | `/api/notifications/unread-count` | `view_own_notifications` | `{"unread_count"}` for the header bell |
| POST | `/api/notifications/{id}/read` | `view_own_notifications` | Plus `X-CSRF-Token`. Returns 204; marking it again changes nothing |
| POST | `/api/notifications/read-all` | `view_own_notifications` | Plus `X-CSRF-Token`. Returns 204 |
| POST | `/api/requests/{request_id}/photos` | `submit_request` | The picture is the body, with `X-CSRF-Token`. Only the reporter, within 15 minutes; 201 with the photo |
| GET | `/api/requests/{request_id}/photos/{photo_id}` | `view_own_requests` | The photo (JPEG). Reporter, Facility Managers and Administrators; otherwise 404 |
| GET | `/api/requests/{request_id}/photos/{photo_id}/thumbnail` | `view_own_requests` | The 320-pixel thumbnail, same rules |
| DELETE | `/api/requests/{request_id}/photos/{photo_id}` | `submit_request` | Plus `X-CSRF-Token`. Only the reporter, within 15 minutes; 204 |
| GET | `/api/requests/mine` | `view_own_requests` | Your own reports, newest first, up to 100, with `total`; each row has status, priority, photo count, first photo and `edited` |
| PUT | `/api/requests/{request_id}` | `submit_request` | Body `{"title","description","location","priority"}` plus `X-CSRF-Token`. Only the reporter, in the first 15 minutes, while Open; returns the report |
| GET | `/api/requests` | `view_all_requests` | Everyone's reports, one page of 25. Query: `q`, `status`, `priority`, `sent_from`, `sent_to` (dates), `sort` (`newest`, `oldest`, `priority`), `page`. Returns `requests`, `total`, `page`, `pages`, `page_size` |


## Answers to know

| Status | Meaning |
|---|---|
| 200, 204 | Worked |
| 401 | Wrong email or password (always the same message), or not signed in |
| 403 | A change was attempted without the matching `X-CSRF-Token` |
A 403 has two meanings. With the message "The request could not be verified" the `X-CSRF-Token` header was
missing or wrong. With "You do not have permission to do this." the person's role does not allow the
function; the attempt is recorded in the audit log. Someone else's data answers 404, never 403.
| 422 | The request body was malformed. The reply names the fields, never the values |
| 429 | Too many failed attempts for that email. Try again after the time in `Retry-After` (600 seconds) |
| 400 | The confirmation link is not valid or has expired (unknown, used and expired look alike) |
| 409 | An account with this email address already exists (only after the access code was correct) |
| 202 | Accepted: used by the resend endpoint whether or not an email was sent |
`403` on registration means the farm access code is wrong or registration is not open yet. `429` means
registration is paused after too many wrong codes; the `Retry-After` header says how long (600 seconds).
Errors in the details come back as `422` with a list of `{field, message}` entries.
Sign-in and `/api/auth/me` now include `must_change_password`. While it is true, every function except
`/api/auth/me`, change password and sign-out answers `403` with "You must choose a new password before you
continue." (a different message from the permission refusal). Wrong guesses at the current password on the change
page answer `403` and count towards the same lock, which then answers `429`.
`404` on the user functions means there is no such account. `409` means the change is not allowed: the person already
has that role or state, or it would remove the last active Administrator. `400` means the Administrator tried to
change or deactivate their own account. A code refused by the access-code function answers `422` with the field
`code`.
A report refused for its content answers `422` with a list of `{field, message}` entries, one per problem. `409`
means an identical report was sent in the last two minutes (the message names it). `429` means 20 reports were sent
in the last hour; `Retry-After` says how many seconds to wait. A report that does not exist and one that belongs to
someone else both answer `404`, "There is no such request."
A photo refused for its content answers `422` with the field `photo`. `413` means over 10 MB, `409` means the report
already has two photos, `403` means the 15 minutes have passed, `429` means 30 photos in the last hour (see
`Retry-After`), and `503` means photos are switched off or the file could not be saved. A report's `photos` list
holds the number, size and place of each photo, never a file name.
A report can be changed only by the person who sent it (anyone else gets `404`). `403` means the 15 minutes have
passed or work on the report has started, `409` means the report has been changed 10 times, and `422` lists the
problems, one per field. A report shows `edited_at` (when it was last changed) to everyone who can open it, and
`edits` (the history, with old and new values) only to Facility Managers and Administrators.


## Sessions

- The cookie is `session` in development and `__Host-session` in production. It is HttpOnly and
  SameSite=Strict, and Secure in production.
- A session ends after 60 minutes without activity or 12 hours in total, or at once if the user is deactivated.
- Every request that changes data must send `X-CSRF-Token` with the value returned by login or `/api/auth/me`.