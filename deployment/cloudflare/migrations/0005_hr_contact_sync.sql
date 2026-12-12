-- Private delivery diagnostics are allowlisted codes, never provider bodies.
ALTER TABLE hr_notification_receipts ADD COLUMN last_error TEXT;

-- Receipts and cross-application ownership contain hashes and Google resource
-- IDs only. Names, emails, phones, CVs and recruitment notes are not retained here.
CREATE TABLE hr_contact_receipts (
 id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','syncing','synced','ambiguous')),
 resource_name TEXT, attempts INTEGER NOT NULL DEFAULT 0,
 next_attempt_at INTEGER NOT NULL DEFAULT 0, lease_token TEXT, lease_until INTEGER,
 last_error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE hr_contact_owners (
 email_hash TEXT PRIMARY KEY, resource_name TEXT,
 state TEXT NOT NULL DEFAULT 'ready' CHECK(state IN ('ready','ambiguous')),
 lease_token TEXT, lease_until INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
