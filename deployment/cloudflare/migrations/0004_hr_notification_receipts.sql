-- Receipts contain no email body, recipient address, CV or cover letter.
CREATE TABLE IF NOT EXISTS hr_notification_receipts (
  id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','sending','sent','ambiguous')),
  provider_id TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
