CREATE TABLE IF NOT EXISTS pilot_assignments (
 id TEXT PRIMARY KEY, teacher_id TEXT NOT NULL REFERENCES pilot_accounts(id),
 title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 100),
 instructions TEXT NOT NULL CHECK(length(instructions) BETWEEN 1 AND 1000),
 arena TEXT NOT NULL CHECK(arena IN ('sorting','math','both')),
 archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
 created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS pilot_assignments_teacher ON pilot_assignments(teacher_id,archived,created_at);
CREATE TABLE IF NOT EXISTS pilot_assignment_progress (
 assignment_id TEXT NOT NULL REFERENCES pilot_assignments(id),
 student_id TEXT NOT NULL REFERENCES pilot_accounts(id),
 completed_at INTEGER NOT NULL,
 PRIMARY KEY(assignment_id,student_id)
);
