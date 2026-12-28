# Non-payment pilot setup

This branch leaves Razorpay unchanged and does not enable charging. It adds invitation-only accounts, time-limited owner-granted trial records, a database-enforced 40 reserved Classroom seats (teacher excluded), and a small owner dashboard. Students inherit Pro pilot permissions while their teacher has active Classroom access and their seat remains active. Expired invitations reserve seats until removed. Use aliases; invite only trusted adult testers until privacy and education institution requirements have been reviewed.

1. Configure a Cloudflare D1 database and DB binding with the actual database ID in wrangler.jsonc. Apply migrations/0002_pilot_accounts.sql and migrations/0003_pilot_activity.sql in order. The account feature is independent of checkout.
2. Generate a cryptographically random 32-byte hex key (64 lowercase hex characters), e.g. openssl rand -hex 32, and configure it as Cloudflare secret PILOT_OWNER_KEY. Do not commit it. Set ACCOUNT_MODE to pilot in wrangler.jsonc only after binding and schema are ready. Disabled is the default; CHECKOUT_MODE remains unchanged.
3. Open the actual Worker URL /accounts.html. Owner signs in with owner key, creates a customer invitation and shares it privately, then grants a time-limited plan. Recipient redeems the invitation once and securely saves their generated login key. Lost keys are not recoverable in this prototype: revoke and issue replacement.
4. Grant a customer Classroom access, invite students, test 40 reservations and rejection of the 41st, remove a seat and test replacement, expiry and revocation. A student cannot manage the roster.
5. Test sign-out, session expiry, invalid invitations and owner/student isolation. Owner sessions expire after one hour; user sessions after 24 hours. GitHub Pages is a static preview, not an account API host.

## Remaining
- Full paid app is not connected to these records. Server feature permission checks exist but are not yet applied to actual exports, saved data or paid assets. Keep full app outside the public demo repository; frontend hiding is not enforcement.
- Production requires verified identity/email login and recovery (prefer managed identity), MFA for owner, audit/security review, stronger abuse controls, session management and retention/cleanup. Configure edge rate limits and periodically delete expired rate buckets/sessions.
- Dashboard displays actual pilot account/seat/grant counts only. The owner portal includes IST daily activity reports, opt-in anonymous demo telemetry, account sign-ins, and aggregate CSV. Actual revenue, coupons, automated email, assignments, student progress, backup/restore, support and cancellation workflows are pending.
- Legal documents must be reviewed before launch. No production customer billing, self-service signup or paid access is enabled.
- Run npm test with Node 22.13+ (node:sqlite). Cloudflare D1 and live browser testing are still required.

### Activity data and retention
Demo usage is opt-in, with a daily rotating browser identifier hashed at the server; no account ID or raw IP is stored in the event table. Browser events are client-reported and not suitable for billing, anti-fraud or exact unique visitor counts. Active accounts counts distinct successful logins/redemptions, not real-time presence. For pilot operation, configure periodic deletion of pilot_activity records older than 90 days, expired pilot_rate rows and expired pilot_sessions; establish retention and privacy notice before opening to real customers. Account sign-in event writes are best-effort so telemetry failure does not lock out customers. Revenue stays disabled.
