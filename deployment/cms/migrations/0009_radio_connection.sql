-- Only an AES-GCM sealed credential is stored. Listener records are never persisted.
CREATE TABLE cms_radio_connections (
  id TEXT PRIMARY KEY CHECK (id = 'shoutcast'),
  password_encrypted TEXT NOT NULL CHECK (length(password_encrypted) BETWEEN 40 AND 2048),
  connected_at INTEGER NOT NULL CHECK (connected_at >= 0),
  updated_at INTEGER NOT NULL CHECK (updated_at >= 0)
);
