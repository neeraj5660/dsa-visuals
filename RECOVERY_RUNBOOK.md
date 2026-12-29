# Deferred: do not activate recovery monitoring
Subscriber-only privacy V12 removes the application-level recovery monitor. The historical runbook remains below for future review when the business scales.

# DSA Visuals recovery runbook
## 1. Recovery coverage
D1 Time Travel is automatic on supported production databases. Cloudflare documents 7-day Workers Free and 30-day Workers Paid retention; verify the actual account plan and database version in Cloudflare. See https://developers.cloudflare.com/d1/reference/time-travel/. A code rollback alone does not undo database writes or migrations.

## 2. Optional read-only monitoring
Do not enable until the owner authorizes and confirms the production database. In Cloudflare, create an account-scoped API token with D1 Read only (never global key or D1 Write). Limit scope and expiry where supported. Add RECOVERY_D1_READ_TOKEN as a Worker secret; never put the token in GitHub, wrangler.jsonc, chat or logs. Configure RECOVERY_ACCOUNT_ID and RECOVERY_DATABASE_ID as production Worker variables matching the actual bound DB. Set RECOVERY_MODE=verify in the production configuration only; previews must remain disabled. Redeploy, sign in as owner and open Security > Database recovery centre > Verify recovery points.
The monitor requests current and nearest bookmark at or before 24 hours ago. A partial result may be expected for a newly created database. It records only status/time/source in pilot_audit. It neither creates nor downloads a backup. To enable daily automated checks, add a production-only cron trigger (e.g. 0 3 * * * UTC) in Wrangler after reviewing deployment configuration, and confirm scheduled executions in Cloudflare. No cron is enabled in this release. Review stale/missing results manually; no external notification is connected. Remove/revoke the token when not needed.

## 3. Restore preparation (owner-operated, never automatic)
- Identify incident, affected tables, exact UTC recovery point and acceptable data loss. Freeze writes/put the application in maintenance before production recovery; notify affected users.
- Preserve the current state before restore if possible, using a secure encrypted offline SQL export and separately recorded current Time Travel bookmark. Export can block database operations. Never upload production SQL, hashed credentials or support messages to this public repository, public Actions artifacts or chat.
- Practice importing a non-production or sanitized export into an isolated D1 database; verify schema, seat limit, account recovery, grant expiry, telemetry and support. Do not bind a drill database to production.
- Obtain explicit owner approval for the exact target database, timestamp/bookmark and expected data loss. Cloudflare Time Travel restore is destructive and may discard all later changes. Use the official console or documented CLI/API under authorized owner control, not the app.
- Before reopening, invalidate restored owner/customer sessions and stale invitations, reconcile all post-bookmark revocations, plan/seat changes, support records and security events against an independent trusted record. Rotate compromised credentials and reissue affected access as needed. Never blindly reopen an older authentication database.
- Verify read/write and schema checks, run test accounts and compare data totals; record the incident, restore point, checks and approval privately.
- Separate encrypted backups beyond native retention are not implemented; define an offsite retention and deletion policy before commercial launch. Worker secrets and source configuration are not recovered by D1 Time Travel.

References:
https://developers.cloudflare.com/api/d1/time-travel/methods/get-bookmark/
https://developers.cloudflare.com/api/d1/time-travel/methods/restore/
https://developers.cloudflare.com/d1/best-practices/import-export-data/
