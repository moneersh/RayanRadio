CREATE TABLE IF NOT EXISTS inquiries (
  reference TEXT PRIMARY KEY,
  submission_id TEXT UNIQUE NOT NULL,
  payload_hash TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('general', 'career', 'support')),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  ip_hash TEXT NOT NULL,
  challenge_nonce TEXT UNIQUE NOT NULL
);

CREATE TABLE IF NOT EXISTS actions (
  reference TEXT NOT NULL REFERENCES inquiries(reference),
  kind TEXT NOT NULL CHECK (kind IN ('staff', 'confirmation', 'contact')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'done', 'failed', 'review')),
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_error TEXT,
  result_id TEXT,
  worker_owner TEXT,
  PRIMARY KEY (reference, kind)
);

CREATE TABLE IF NOT EXISTS rate_events (
  bucket TEXT NOT NULL,
  key TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_lookup ON rate_events(bucket, key, at);
CREATE INDEX IF NOT EXISTS rate_expiry ON rate_events(at);
CREATE INDEX IF NOT EXISTS action_ready ON actions(status, available_at, reference);
CREATE INDEX IF NOT EXISTS inquiry_email ON inquiries(email);

CREATE TABLE IF NOT EXISTS worker_lock (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  owner TEXT,
  expires_at INTEGER NOT NULL DEFAULT 0,
  acquired_at INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO worker_lock(id) VALUES (1);

-- These checks run inside the inquiry INSERT, so concurrent requests cannot
-- both pass a read-then-write rate check. Fixed errors expose no submitted data.
CREATE TRIGGER IF NOT EXISTS inquiry_accept_limits
BEFORE INSERT ON inquiries
WHEN NOT EXISTS (SELECT 1 FROM inquiries WHERE submission_id = NEW.submission_id)
BEGIN
  SELECT CASE WHEN EXISTS (SELECT 1 FROM inquiries WHERE challenge_nonce = NEW.challenge_nonce)
    THEN RAISE(ABORT, 'contact:challenge_used') END;
  SELECT CASE WHEN
    (SELECT COUNT(*) FROM rate_events WHERE bucket = 'ip' AND key = NEW.ip_hash AND at > NEW.created_at - 3600000) >= 5 OR
    (SELECT COUNT(*) FROM rate_events WHERE bucket = 'ip' AND key = NEW.ip_hash AND at > NEW.created_at - 86400000) >= 20 OR
    (SELECT COUNT(*) FROM rate_events WHERE bucket = 'email' AND key = NEW.email AND at > NEW.created_at - 3600000) >= 3 OR
    (SELECT COUNT(*) FROM rate_events WHERE bucket = 'email' AND key = NEW.email AND at > NEW.created_at - 86400000) >= 5 OR
    (SELECT COUNT(*) FROM rate_events WHERE bucket = 'global' AND key = 'all' AND at > NEW.created_at - 86400000) >= 200
    THEN RAISE(ABORT, 'contact:rate_limited') END;
END;

CREATE TRIGGER IF NOT EXISTS inquiry_create_outbox
AFTER INSERT ON inquiries
BEGIN
  INSERT INTO actions(reference, kind, available_at, updated_at) VALUES (NEW.reference, 'staff', NEW.created_at, NEW.created_at);
  INSERT INTO actions(reference, kind, available_at, updated_at) VALUES (NEW.reference, 'confirmation', NEW.created_at, NEW.created_at);
  INSERT INTO actions(reference, kind, available_at, updated_at) VALUES (NEW.reference, 'contact', NEW.created_at, NEW.created_at);
  INSERT INTO rate_events VALUES ('ip', NEW.ip_hash, NEW.created_at);
  INSERT INTO rate_events VALUES ('email', NEW.email, NEW.created_at);
  INSERT INTO rate_events VALUES ('global', 'all', NEW.created_at);
  DELETE FROM rate_events WHERE at < NEW.created_at - 172800000;
END;

CREATE TRIGGER IF NOT EXISTS challenge_issue_limit
BEFORE INSERT ON rate_events
WHEN NEW.bucket = 'challenge'
BEGIN
  SELECT CASE WHEN
    (SELECT COUNT(*) FROM rate_events WHERE bucket = 'challenge' AND key = NEW.key AND at > NEW.at - 3600000) >= 30
    THEN RAISE(ABORT, 'contact:rate_limited') END;
END;

CREATE TRIGGER IF NOT EXISTS confirmation_attempt_limit
BEFORE UPDATE OF status ON actions
WHEN NEW.kind = 'confirmation' AND NEW.status = 'processing' AND OLD.status IN ('pending', 'failed')
BEGIN
  SELECT CASE WHEN
    (SELECT COUNT(*) FROM rate_events WHERE bucket = 'confirmation' AND key = (SELECT email FROM inquiries WHERE reference = NEW.reference) AND at > NEW.updated_at - 3600000) >= 3 OR
    (SELECT COUNT(*) FROM rate_events WHERE bucket = 'confirmation' AND key = (SELECT email FROM inquiries WHERE reference = NEW.reference) AND at > NEW.updated_at - 86400000) >= 5
    THEN RAISE(ABORT, 'contact:confirmation_limited') END;
END;

CREATE TRIGGER IF NOT EXISTS confirmation_reserve_attempt
AFTER UPDATE OF status ON actions
WHEN NEW.kind = 'confirmation' AND NEW.status = 'processing' AND OLD.status IN ('pending', 'failed')
BEGIN
  INSERT INTO rate_events(bucket, key, at)
    SELECT 'confirmation', email, NEW.updated_at FROM inquiries WHERE reference = NEW.reference;
END;

-- Recovery is part of the same atomic owner change that acquires the lease.
-- A losing claimant or a renewal cannot alter an in-flight action.
CREATE TRIGGER IF NOT EXISTS recover_interrupted_actions
AFTER UPDATE OF owner ON worker_lock
WHEN NEW.owner IS NOT NULL AND NEW.owner IS NOT OLD.owner
BEGIN
  UPDATE actions
    SET status = CASE WHEN kind = 'contact' THEN 'failed' ELSE 'review' END,
        last_error = 'worker_interrupted', available_at = NEW.acquired_at,
        updated_at = NEW.acquired_at, worker_owner = NULL
    WHERE status = 'processing';
END;
