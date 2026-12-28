CREATE TABLE IF NOT EXISTS test_sessions (id TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS test_subscriptions (
 session_id TEXT NOT NULL, plan TEXT NOT NULL CHECK(plan IN ('pro','creator','classroom')),
 provider_id TEXT UNIQUE, status TEXT NOT NULL, current_end INTEGER NOT NULL DEFAULT 0,
 paid_count INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL,
 PRIMARY KEY(session_id,plan), FOREIGN KEY(session_id) REFERENCES test_sessions(id)
);
