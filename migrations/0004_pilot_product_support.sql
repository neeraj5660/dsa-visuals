CREATE TABLE IF NOT EXISTS pilot_feature_activity (
 event_id TEXT NOT NULL REFERENCES pilot_activity(id) ON DELETE CASCADE,
 day TEXT NOT NULL,
 event TEXT NOT NULL CHECK(event IN ('sort.start','sort.complete','math.start','math.complete')),
 feature TEXT NOT NULL CHECK(feature IN ('bubble','merge','heap','quick','factorial','power2','fibonacci','square')),
 duration_ms INTEGER CHECK(duration_ms IS NULL OR duration_ms BETWEEN 0 AND 86400000),
 PRIMARY KEY(event_id,feature)
);
CREATE INDEX IF NOT EXISTS pilot_feature_day ON pilot_feature_activity(day,feature,event);
CREATE TABLE IF NOT EXISTS pilot_support (
 id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES pilot_accounts(id),
 subject TEXT NOT NULL, message TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','in_progress','resolved')),
 reply TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS pilot_support_state ON pilot_support(state,updated_at);
CREATE INDEX IF NOT EXISTS pilot_support_account ON pilot_support(account_id,created_at);
