PRAGMA busy_timeout = 5000;
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL COLLATE NOCASE, display_name TEXT,
  password_hash TEXT, google_id TEXT UNIQUE, writing_model TEXT,
  approved INTEGER NOT NULL, suspended INTEGER NOT NULL DEFAULT 0,
  daily_render_limit INTEGER NOT NULL DEFAULT 3 CHECK(daily_render_limit > 0),
  CHECK(password_hash IS NOT NULL OR google_id IS NOT NULL)
);
CREATE TABLE IF NOT EXISTS sessions (
  digest TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES accounts ON DELETE CASCADE, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
CREATE TABLE IF NOT EXISTS lessons (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES accounts ON DELETE CASCADE,
  body TEXT NOT NULL CHECK(json_valid(body)), created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE(owner_id,id)
);
CREATE INDEX IF NOT EXISTS author_lessons ON lessons(owner_id,updated_at DESC);
CREATE TABLE IF NOT EXISTS templates (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES accounts ON DELETE CASCADE,
  body TEXT NOT NULL CHECK(json_valid(body)), created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS default_template ON templates(owner_id) WHERE json_extract(body,'$.is_default')=1;
CREATE TABLE IF NOT EXISTS images (
  path TEXT PRIMARY KEY, owner_id TEXT NOT NULL, lesson_id TEXT NOT NULL, bytes BLOB NOT NULL,
  FOREIGN KEY(owner_id,lesson_id) REFERENCES lessons(owner_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS recordings (
  path TEXT PRIMARY KEY, owner_id TEXT NOT NULL, lesson_id TEXT NOT NULL, bytes BLOB NOT NULL,
  FOREIGN KEY(owner_id,lesson_id) REFERENCES lessons(owner_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, lesson_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('version','comment','event','job','video')),
  body TEXT NOT NULL CHECK(json_valid(body)), created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  state TEXT GENERATED ALWAYS AS (json_extract(body,'$.state')) VIRTUAL,
  FOREIGN KEY(owner_id,lesson_id) REFERENCES lessons(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS lesson_history ON entries(owner_id,lesson_id,kind,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS job_queue ON entries(kind,state,created_at);
CREATE UNIQUE INDEX IF NOT EXISTS one_render ON entries(lesson_id) WHERE kind='job' AND state IN ('working','queued');

-- Access is limited to the specific draft render. Ending the review removes its conversation.
CREATE TABLE IF NOT EXISTS draft_reviews (
  video_id TEXT PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
  review_id TEXT NOT NULL UNIQUE, title TEXT NOT NULL,
  reviewer TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS reviewer_inbox ON draft_reviews(reviewer);
CREATE TABLE IF NOT EXISTS draft_notes (
  video_id TEXT NOT NULL REFERENCES draft_reviews(video_id) ON DELETE CASCADE,
  author TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  seconds REAL NOT NULL CHECK(seconds >= 0),
  note TEXT NOT NULL CHECK(length(note) BETWEEN 1 AND 1000)
);
CREATE INDEX IF NOT EXISTS review_notes ON draft_notes(video_id);
CREATE TRIGGER IF NOT EXISTS end_review_on_approval AFTER UPDATE OF body ON lessons
WHEN json_extract(NEW.body,'$.final_video_id') IS NOT NULL
BEGIN
  DELETE FROM draft_reviews WHERE video_id=json_extract(NEW.body,'$.final_video_id')
    AND video_id IN (SELECT id FROM entries WHERE lesson_id=NEW.id AND kind='video');
END;
