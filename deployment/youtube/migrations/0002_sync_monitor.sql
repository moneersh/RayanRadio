ALTER TABLE youtube_state ADD COLUMN last_manual_at INTEGER;
CREATE TABLE youtube_sync_errors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  occurred_at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  code TEXT NOT NULL,
  attempt INTEGER NOT NULL
);
CREATE INDEX youtube_sync_errors_time ON youtube_sync_errors(occurred_at DESC);
