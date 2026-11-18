PRAGMA foreign_keys = ON;

CREATE TABLE youtube_state (
  id INTEGER PRIMARY KEY CHECK (id = 1), channel_id TEXT, channel_title TEXT,
  uploads_playlist_id TEXT, channel_fetched_at INTEGER, catalog_version INTEGER NOT NULL DEFAULT 0,
  synced_at INTEGER, last_full_at INTEGER, next_sync_at INTEGER NOT NULL DEFAULT 0,
  active_run_id TEXT, last_error TEXT
);
INSERT INTO youtube_state(id) VALUES (1);
CREATE TABLE youtube_lock (id INTEGER PRIMARY KEY CHECK (id = 1), owner TEXT, expires_at INTEGER NOT NULL DEFAULT 0);
INSERT INTO youtube_lock(id) VALUES (1);
CREATE TABLE youtube_runs (id TEXT PRIMARY KEY, mode TEXT NOT NULL CHECK(mode IN ('full','incremental')), created_at INTEGER NOT NULL,channel_title TEXT,channel_fetched_at INTEGER);
CREATE TABLE youtube_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT NOT NULL REFERENCES youtube_runs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, resource_id TEXT NOT NULL DEFAULT '', page_token TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL DEFAULT '{}', dedupe_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','done','failed')),
  attempts INTEGER NOT NULL DEFAULT 0, available_at INTEGER NOT NULL, owner TEXT, last_error TEXT,
  UNIQUE(run_id, dedupe_key)
);
CREATE INDEX youtube_jobs_ready ON youtube_jobs(status,available_at,id);
CREATE TABLE youtube_videos (
  video_id TEXT PRIMARY KEY, data_json TEXT NOT NULL, published_at TEXT NOT NULL,
  published_ms INTEGER NOT NULL, fetched_at INTEGER NOT NULL
);
CREATE INDEX youtube_video_order ON youtube_videos(published_ms DESC,video_id DESC);
CREATE INDEX youtube_video_expiry ON youtube_videos(fetched_at);
CREATE TABLE youtube_playlists (playlist_id TEXT PRIMARY KEY, title TEXT NOT NULL, fingerprint TEXT NOT NULL, fetched_at INTEGER NOT NULL);
CREATE TABLE youtube_memberships (
  playlist_id TEXT NOT NULL REFERENCES youtube_playlists(playlist_id) ON DELETE CASCADE,
  video_id TEXT NOT NULL REFERENCES youtube_videos(video_id) ON DELETE CASCADE,
  PRIMARY KEY(playlist_id,video_id)
);
CREATE INDEX youtube_membership_video ON youtube_memberships(video_id,playlist_id);
CREATE TABLE youtube_playlist_pages (
  playlist_id TEXT NOT NULL REFERENCES youtube_playlists(playlist_id) ON DELETE CASCADE,
  page_index INTEGER NOT NULL, video_ids_json TEXT NOT NULL, fetched_at INTEGER NOT NULL,
  PRIMARY KEY(playlist_id,page_index)
);
CREATE TABLE youtube_stage_videos (
  run_id TEXT NOT NULL REFERENCES youtube_runs(id) ON DELETE CASCADE, video_id TEXT NOT NULL,
  data_json TEXT NOT NULL,published_at TEXT NOT NULL,published_ms INTEGER NOT NULL,fetched_at INTEGER NOT NULL,
  PRIMARY KEY(run_id,video_id)
);
CREATE TABLE youtube_stage_playlists (
  run_id TEXT NOT NULL REFERENCES youtube_runs(id) ON DELETE CASCADE,playlist_id TEXT NOT NULL,
  title TEXT NOT NULL,fingerprint TEXT NOT NULL,fetched_at INTEGER NOT NULL,
  PRIMARY KEY(run_id,playlist_id)
);
-- One compact row per API page, rather than copying each membership hourly.
CREATE TABLE youtube_stage_pages (
  run_id TEXT NOT NULL REFERENCES youtube_runs(id) ON DELETE CASCADE,playlist_id TEXT NOT NULL,
  page_index INTEGER NOT NULL,video_ids_json TEXT NOT NULL,fetched_at INTEGER NOT NULL,
  PRIMARY KEY(run_id,playlist_id,page_index)
);
CREATE TABLE youtube_seen_videos (
  run_id TEXT NOT NULL REFERENCES youtube_runs(id) ON DELETE CASCADE,video_id TEXT NOT NULL,
  PRIMARY KEY(run_id,video_id)
);
CREATE TABLE youtube_quota (day TEXT PRIMARY KEY, units INTEGER NOT NULL);
