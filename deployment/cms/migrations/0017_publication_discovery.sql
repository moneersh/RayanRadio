-- Independent announcement receipts for the two public RSS feeds. Existing
-- articles, publication jobs and audits are retained without modification.
CREATE TABLE cms_publishing_discovery (
  language TEXT PRIMARY KEY NOT NULL CHECK(language IN ('ar','en')),
  notified_hash TEXT,
  lease_token TEXT,
  lease_until INTEGER CHECK(lease_until IS NULL OR lease_until>=0),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts>=0),
  next_attempt_at INTEGER NOT NULL DEFAULT 0 CHECK(next_attempt_at>=0),
  last_notified_at INTEGER CHECK(last_notified_at IS NULL OR last_notified_at>=0),
  last_error TEXT CHECK(last_error IS NULL OR length(last_error)<=200)
);
INSERT INTO cms_publishing_discovery(language) VALUES('ar'),('en');
