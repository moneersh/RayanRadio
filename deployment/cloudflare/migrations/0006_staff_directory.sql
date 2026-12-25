-- Private staff directory delivery receipts contain only hashes, resource IDs
-- and operational state. Profile/contact values remain in the CMS and Google.
CREATE TABLE staff_directory_receipts (
 id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','syncing','synced','ambiguous')),
 resource_name TEXT, attempts INTEGER NOT NULL DEFAULT 0,
 next_attempt_at INTEGER NOT NULL DEFAULT 0, lease_token TEXT, lease_until INTEGER,
 last_error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE staff_directory_versions (
 email_hash TEXT PRIMARY KEY, revision INTEGER NOT NULL CHECK(revision>0),
 fingerprint TEXT NOT NULL, synced_revision INTEGER NOT NULL DEFAULT 0 CHECK(synced_revision>=0),
 updated_at INTEGER NOT NULL
);
CREATE TABLE staff_google_state (
 id INTEGER PRIMARY KEY CHECK(id=1), group_resource_name TEXT,
 lease_token TEXT, lease_until INTEGER, updated_at INTEGER NOT NULL
);
INSERT INTO staff_google_state(id,updated_at) VALUES(1,0);
