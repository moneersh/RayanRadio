-- Retain existing inquiries, outbox state, and rolling quota history while
-- allowing ten new inquiries per hour and twenty per day per email/IP.
DROP TRIGGER IF EXISTS inquiry_accept_limits;
CREATE TRIGGER inquiry_accept_limits
BEFORE INSERT ON inquiries
WHEN NOT EXISTS (SELECT 1 FROM inquiries WHERE submission_id = NEW.submission_id)
BEGIN
  SELECT CASE WHEN EXISTS (SELECT 1 FROM inquiries WHERE challenge_nonce = NEW.challenge_nonce)
    THEN RAISE(ABORT, 'contact:challenge_used') END;
  SELECT CASE WHEN
    (SELECT COUNT(*) FROM rate_events WHERE bucket = 'ip' AND key = NEW.ip_hash AND at > NEW.created_at - 3600000) >= 10 OR
    (SELECT COUNT(*) FROM rate_events WHERE bucket = 'ip' AND key = NEW.ip_hash AND at > NEW.created_at - 86400000) >= 20 OR
    (SELECT COUNT(*) FROM rate_events WHERE bucket = 'email' AND key = NEW.email AND at > NEW.created_at - 3600000) >= 10 OR
    (SELECT COUNT(*) FROM rate_events WHERE bucket = 'email' AND key = NEW.email AND at > NEW.created_at - 86400000) >= 20 OR
    (SELECT COUNT(*) FROM rate_events WHERE bucket = 'global' AND key = 'all' AND at > NEW.created_at - 86400000) >= 200
    THEN RAISE(ABORT, 'contact:rate_limited') END;
END;

DROP TRIGGER IF EXISTS confirmation_attempt_limit;
CREATE TRIGGER confirmation_attempt_limit
BEFORE UPDATE OF status ON actions
WHEN NEW.kind = 'confirmation' AND NEW.status = 'processing' AND OLD.status IN ('pending', 'failed')
BEGIN
  SELECT CASE WHEN
    (SELECT COUNT(*) FROM rate_events WHERE bucket = 'confirmation' AND key = (SELECT email FROM inquiries WHERE reference = NEW.reference) AND at > NEW.updated_at - 3600000) >= 10 OR
    (SELECT COUNT(*) FROM rate_events WHERE bucket = 'confirmation' AND key = (SELECT email FROM inquiries WHERE reference = NEW.reference) AND at > NEW.updated_at - 86400000) >= 20
    THEN RAISE(ABORT, 'contact:confirmation_limited') END;
END;
