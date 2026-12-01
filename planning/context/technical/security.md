# Security and privacy

## Sign-in and access

- Use Better Auth with Google OAuth and a single-use, six-digit email code that expires in 10 minutes. Store a hash of the code. Limit send requests per email and IP and allow at most three verification attempts per code. Rate limits and responses must avoid revealing which email addresses can sign in.
- Signup is open under D16. Rate-limit OTP issuance per email address and per IP address on the server. Check Google's verified email after OAuth and before opening a session. Require a separate admin allowlist and server authorization for `/admin` and its manual fetch action.
- Use server-side revocable sessions and HTTPS cookies with `Secure`, `HttpOnly`, and an appropriate `SameSite` policy. Check the session and account ownership for saved choices, reminders, and token rotation. Revoke sessions on deletion. Keep the OAuth callback and return targets on the canonical app origin.

## Data and deletion

- Keep the email, account linkage, saved choices, delivery records, and push material needed to operate the calendar. Minimize logs. Keep publisher content limited to the title, dates, official link, and one effective-date clause, with the classification, entity, state, and IDs needed by the calendar or jobs.
- After deletion confirmation, remove the account's saved choices and auth data, cancel its pending sends, unlink its push subscriptions, revoke its sessions, and turn off its calendar feed. Delete or anonymize personal delivery records. Existing backups age out on the 14-day schedule.
- Sign a random, opaque per-user feed ID for the subscription URL. Validate the signature and active ID on every request. Rotate the ID to revoke the old URL immediately. Exclude feed URLs from logs. Third-party calendar clients refresh on their own schedule.

## Secrets and push endpoints

- Keep auth, Google, SMTP, database, backup, and private VAPID credentials in the deployment secret store. Limit access and omit secrets, OTPs, endpoints, and feed tokens from logs and admin diagnostics. Expose the public VAPID key for subscription.
- Bind each push endpoint and encryption keys to the signed-in account. Treat them as private. Reconcile installed subscriptions and retire endpoints on 404 or 410. Accept HTTPS push endpoints and prevent requests to internal addresses.
- Use a Declarative Web Push payload with `web_push: 8030` and a same-origin, in-scope `notification.navigate` URL. The service worker shows a visible notification and handles the same trusted destination on older clients. Keep the link on the correct authorized event and avoid sensitive account data in notification payloads.

Evidence: [D2, D6, D11, D13, and D16](../decisions.md) and [prototype](../sources/inputs/prototype.html) `V.signin` and `sheetHtml`. Server controls implement those choices.
