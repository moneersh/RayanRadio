-- Independent receipts for public Programs and Careers RSS announcements.
-- Existing News receipts and all editorial/private HR records are retained.
CREATE TABLE cms_content_discovery (
  language TEXT PRIMARY KEY NOT NULL CHECK(language IN ('ar','en')),
  notified_hash TEXT,
  lease_token TEXT,
  lease_until INTEGER CHECK(lease_until IS NULL OR lease_until>=0),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts>=0),
  next_attempt_at INTEGER NOT NULL DEFAULT 0 CHECK(next_attempt_at>=0),
  last_notified_at INTEGER CHECK(last_notified_at IS NULL OR last_notified_at>=0),
  last_error TEXT CHECK(last_error IS NULL OR length(last_error)<=200)
);
INSERT INTO cms_content_discovery(language) VALUES('ar'),('en');
