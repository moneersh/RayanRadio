-- Facebook reporting credentials are isolated from YouTube OAuth and Page comments.
CREATE TABLE cms_facebook_oauth_states (
  state_hash TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  browser_hash TEXT NOT NULL,
  config_hash TEXT NOT NULL,
  connection_revision INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX cms_facebook_oauth_states_expiry ON cms_facebook_oauth_states(expires_at);

-- Keep a disabled row after disconnect so an old server token cannot reactivate.
CREATE TABLE cms_facebook_oauth_connections (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)),
  page_id TEXT,
  page_name TEXT,
  profile_id TEXT,
  app_id TEXT,
  scopes_json TEXT NOT NULL DEFAULT '[]',
  page_token_encrypted TEXT,
  token_expires_at INTEGER,
  data_access_expires_at INTEGER,
  connected_at INTEGER,
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  CHECK ((disabled = 1 AND page_token_encrypted IS NULL)
    OR (disabled = 0 AND page_id IS NOT NULL AND page_name IS NOT NULL
      AND profile_id IS NOT NULL AND app_id IS NOT NULL
      AND page_token_encrypted IS NOT NULL AND connected_at IS NOT NULL))
);
