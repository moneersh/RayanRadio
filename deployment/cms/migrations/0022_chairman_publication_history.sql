-- Preserve the existing singleton and approved snapshot while adding explicit
-- publication history. Missing historical timestamps stay null; never invent
-- original creation or update dates for existing records.
DROP TRIGGER cms_chairman_changed;
ALTER TABLE cms_chairman_message ADD COLUMN created_at INTEGER;
ALTER TABLE cms_chairman_message ADD COLUMN first_published_at INTEGER;
ALTER TABLE cms_chairman_message ADD COLUMN last_published_at INTEGER;
ALTER TABLE cms_chairman_message ADD COLUMN published_by TEXT;
ALTER TABLE cms_chairman_message ADD COLUMN version INTEGER NOT NULL DEFAULT 0 CHECK(version >= 0);

UPDATE cms_chairman_message
SET first_published_at = published_at,
    version = CASE WHEN status = 'published' THEN COALESCE(published_revision, 1) ELSE 0 END
WHERE first_published_at IS NULL;

UPDATE cms_chairman_message
SET published_json = json_set(
  published_json,
  '$.first_published_at',
  CASE WHEN published_at IS NULL THEN NULL ELSE strftime('%Y-%m-%dT%H:%M:%fZ', published_at / 1000.0, 'unixepoch') END,
  '$.last_published_at',
  NULL,
  '$.version',
  COALESCE(published_revision, 1)
)
WHERE published_json IS NOT NULL;

CREATE TRIGGER cms_chairman_changed AFTER UPDATE ON cms_chairman_message
BEGIN
  INSERT INTO cms_chairman_audit(id, actor, action, revision, at)
  VALUES(lower(hex(randomblob(16))), NEW.updated_by, NEW.status, NEW.revision, NEW.updated_at);
END;
