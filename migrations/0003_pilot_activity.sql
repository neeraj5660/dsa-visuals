CREATE TABLE IF NOT EXISTS pilot_activity (
 id TEXT PRIMARY KEY, ts INTEGER NOT NULL, day TEXT NOT NULL,
 account_id TEXT REFERENCES pilot_accounts(id), visitor_day TEXT,
 event TEXT NOT NULL CHECK(event IN ('demo.view','plans.view','plan.select','sort.start','sort.complete','math.start','math.complete','account.redeem','account.login')),
 CHECK((account_id IS NOT NULL AND visitor_day IS NULL AND event IN ('account.redeem','account.login')) OR (account_id IS NULL AND visitor_day IS NOT NULL AND event NOT IN ('account.redeem','account.login')))
);
CREATE INDEX IF NOT EXISTS pilot_activity_day_event ON pilot_activity(day,event);
CREATE INDEX IF NOT EXISTS pilot_activity_account_ts ON pilot_activity(account_id,ts);
