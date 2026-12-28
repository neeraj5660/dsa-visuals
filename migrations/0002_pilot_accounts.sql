CREATE TABLE IF NOT EXISTS pilot_accounts (
 id TEXT PRIMARY KEY, label TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('customer','student')),
 invite_hash TEXT UNIQUE, invite_expires INTEGER, login_hash TEXT UNIQUE,
 plan TEXT NOT NULL DEFAULT 'free' CHECK(plan IN ('free','pro','creator','classroom')),
 plan_expires INTEGER NOT NULL DEFAULT 0, disabled INTEGER NOT NULL DEFAULT 0 CHECK(disabled IN (0,1)), created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pilot_sessions (
 id TEXT PRIMARY KEY, account_id TEXT REFERENCES pilot_accounts(id), role TEXT NOT NULL CHECK(role IN ('owner','account')), expires_at INTEGER NOT NULL,
 CHECK((role='owner' AND account_id IS NULL) OR (role='account' AND account_id IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS pilot_seats (
 teacher_id TEXT NOT NULL REFERENCES pilot_accounts(id), student_id TEXT NOT NULL UNIQUE REFERENCES pilot_accounts(id),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), created_at INTEGER NOT NULL, PRIMARY KEY(teacher_id,student_id)
);
CREATE INDEX IF NOT EXISTS pilot_seat_count ON pilot_seats(teacher_id,active);
CREATE TRIGGER IF NOT EXISTS pilot_seat_insert_guard BEFORE INSERT ON pilot_seats WHEN NEW.active=1
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM pilot_accounts WHERE id=NEW.teacher_id AND kind='customer' AND disabled=0 AND plan='classroom' AND plan_expires>unixepoch()) THEN RAISE(ABORT,'CLASSROOM_INACTIVE') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM pilot_accounts WHERE id=NEW.student_id AND kind='student' AND disabled=0) THEN RAISE(ABORT,'INVALID_STUDENT') END;
 SELECT CASE WHEN (SELECT COUNT(*) FROM pilot_seats WHERE teacher_id=NEW.teacher_id AND active=1)>=40 THEN RAISE(ABORT,'SEAT_LIMIT_40') END;
END;
CREATE TRIGGER IF NOT EXISTS pilot_seat_update_guard BEFORE UPDATE ON pilot_seats
WHEN NEW.teacher_id<>OLD.teacher_id OR NEW.student_id<>OLD.student_id OR (OLD.active=0 AND NEW.active=1)
BEGIN SELECT RAISE(ABORT,'SEAT_REACTIVATION_FORBIDDEN'); END;
CREATE TABLE IF NOT EXISTS pilot_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS pilot_rate (bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL);
