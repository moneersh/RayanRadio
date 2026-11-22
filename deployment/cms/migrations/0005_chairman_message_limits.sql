-- Widen only the chairman's bilingual content capacity. SQLite requires a table
-- rebuild to change CHECK constraints. Preserve all current manager edits,
-- revisions, publication dates and the approved snapshot without reseeding.
-- Restore the audit trigger after copying so migration creates no fake edits.
DROP TRIGGER cms_chairman_changed;
ALTER TABLE cms_chairman_message RENAME TO cms_chairman_message_previous_limit;

CREATE TABLE cms_chairman_message (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  name_ar TEXT NOT NULL CHECK(length(name_ar) BETWEEN 1 AND 120),
  name_en TEXT NOT NULL CHECK(length(name_en) BETWEEN 1 AND 120),
  message_ar TEXT NOT NULL DEFAULT '' CHECK(length(message_ar) <= 50000),
  message_en TEXT NOT NULL DEFAULT '' CHECK(length(message_en) <= 50000),
  photo_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published')),
  translation_status TEXT NOT NULL DEFAULT 'current' CHECK(translation_status IN ('current', 'needed', 'unavailable')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0),
  published_revision INTEGER CHECK(published_revision > 0),
  published_at INTEGER,
  published_json TEXT CHECK(published_json IS NULL OR json_valid(published_json)),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_by TEXT NOT NULL DEFAULT 'seed:current-website',
  CHECK((published_json IS NULL AND published_at IS NULL AND published_revision IS NULL)
    OR (published_json IS NOT NULL AND published_at IS NOT NULL AND published_revision IS NOT NULL))
);

INSERT INTO cms_chairman_message(id, name_ar, name_en, message_ar, message_en, photo_url,
  status, translation_status, revision, published_revision, published_at, published_json, updated_at, updated_by)
SELECT id, name_ar, name_en, message_ar, message_en, photo_url,
  status, translation_status, revision, published_revision, published_at, published_json, updated_at, updated_by
FROM cms_chairman_message_previous_limit;

DROP TABLE cms_chairman_message_previous_limit;

CREATE TRIGGER cms_chairman_changed AFTER UPDATE ON cms_chairman_message
BEGIN
  INSERT INTO cms_chairman_audit(id, actor, action, revision, at)
  VALUES(lower(hex(randomblob(16))), NEW.updated_by, NEW.status, NEW.revision, NEW.updated_at);
END;
