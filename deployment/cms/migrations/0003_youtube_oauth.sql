CREATE TABLE cms_oauth_states (
  state_hash TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  browser_hash TEXT NOT NULL,
  verifier_encrypted TEXT NOT NULL,
  scopes_json TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX cms_oauth_states_expiry ON cms_oauth_states(expires_at);

CREATE TABLE cms_oauth_connections (
  provider TEXT PRIMARY KEY CHECK (provider = 'youtube'),
  channel_id TEXT NOT NULL,
  channel_title TEXT NOT NULL,
  channel_thumbnail TEXT,
  client_id TEXT NOT NULL,
  scopes_json TEXT NOT NULL,
  refresh_token_encrypted TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  connected_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL
);
