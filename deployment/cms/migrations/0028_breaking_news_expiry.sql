-- Optional banner durations start at the successful publish, leaving all existing
-- content, live settings, revisions, tokens and other publishing timers unchanged.
ALTER TABLE newsroom_announcements ADD COLUMN duration_minutes INTEGER
  CHECK(duration_minutes IS NULL OR (typeof(duration_minutes)='integer' AND duration_minutes BETWEEN 1 AND 525600));
ALTER TABLE newsroom_announcements ADD COLUMN expires_at INTEGER
  CHECK(expires_at IS NULL OR (typeof(expires_at)='integer' AND expires_at>0));
ALTER TABLE newsroom_settings ADD COLUMN expires_at INTEGER
  CHECK(expires_at IS NULL OR (typeof(expires_at)='integer' AND expires_at>0));
