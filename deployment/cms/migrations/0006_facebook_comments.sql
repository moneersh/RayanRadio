-- Separate moderated excerpts; existing staff, chairman and OAuth data is unchanged.
CREATE TABLE cms_facebook_comments_settings (
  id INTEGER PRIMARY KEY CHECK(id=1),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  revision INTEGER NOT NULL DEFAULT 1,
  rotation_seed TEXT NOT NULL DEFAULT (lower(hex(randomblob(32))))
);
INSERT INTO cms_facebook_comments_settings(id) VALUES(1);
CREATE TABLE cms_facebook_comments_state (
  id INTEGER PRIMARY KEY CHECK(id=1),
  lease_until INTEGER NOT NULL DEFAULT 0,
  lease_token TEXT,
  next_allowed_at INTEGER NOT NULL DEFAULT 0,
  last_attempt_at INTEGER,
  last_success_at INTEGER,
  last_error TEXT,
  posts_cursor TEXT,
  posts_complete INTEGER NOT NULL DEFAULT 0,
  probe_count INTEGER NOT NULL DEFAULT 0
);
INSERT INTO cms_facebook_comments_state(id) VALUES(1);
CREATE TABLE cms_facebook_comment_posts (
  id TEXT PRIMARY KEY,
  post_url TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  comment_cursor TEXT,
  scan_id TEXT,
  needs_scan INTEGER NOT NULL DEFAULT 1,
  last_scan_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE cms_facebook_comments (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  post_url TEXT NOT NULL,
  text TEXT NOT NULL CHECK(length(text)<=5000),
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','hidden')),
  pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0,1)),
  source_hidden INTEGER NOT NULL DEFAULT 0,
  source_deleted INTEGER NOT NULL DEFAULT 0,
  screening_reason TEXT,
  verified_at INTEGER NOT NULL,
  valid_until INTEGER NOT NULL,
  last_scan_id TEXT,
  revision INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX cms_facebook_comments_review ON cms_facebook_comments(status,created_at DESC,id);
CREATE INDEX cms_facebook_comments_source ON cms_facebook_comments(post_id,last_scan_id);
CREATE TABLE cms_facebook_comments_audit (
  id TEXT PRIMARY KEY,
  comment_id TEXT,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  at INTEGER NOT NULL
);
