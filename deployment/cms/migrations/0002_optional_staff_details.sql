-- Keep current profiles and audit history while allowing a title-only profile.
-- Rebuild the table because SQLite cannot alter an existing CHECK constraint.
-- Restore audit triggers only after copying rows, so migration is not an edit.
DROP TRIGGER cms_staff_capacity;
DROP TRIGGER cms_staff_created;
DROP TRIGGER cms_staff_changed;

ALTER TABLE cms_staff RENAME TO cms_staff_required_details;

CREATE TABLE cms_staff (
  id TEXT PRIMARY KEY,
  name_en TEXT NOT NULL CHECK(length(name_en) BETWEEN 1 AND 120),
  name_ar TEXT NOT NULL CHECK(length(name_ar) BETWEEN 1 AND 120),
  position_en TEXT NOT NULL CHECK(length(position_en) BETWEEN 1 AND 160),
  position_ar TEXT NOT NULL CHECK(length(position_ar) BETWEEN 1 AND 640),
  bio_en TEXT NOT NULL DEFAULT '' CHECK(length(bio_en) BETWEEN 0 AND 600),
  bio_ar TEXT NOT NULL DEFAULT '' CHECK(length(bio_ar) BETWEEN 0 AND 2400),
  image TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK(sort_order BETWEEN 0 AND 1000),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
  extras_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(extras_json)),
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_by TEXT NOT NULL DEFAULT 'seed:current-website'
);

INSERT INTO cms_staff(id, name_en, name_ar, position_en, position_ar, bio_en, bio_ar,
  image, sort_order, revision, active, extras_json, created_at, updated_at, updated_by)
SELECT id, name_en, name_ar, position_en, position_ar, bio_en, bio_ar,
  image, sort_order, revision, active, extras_json, created_at, updated_at, updated_by
FROM cms_staff_required_details;

DROP TABLE cms_staff_required_details;
CREATE INDEX cms_staff_public_order ON cms_staff(active, sort_order, id);

CREATE TRIGGER cms_staff_capacity BEFORE INSERT ON cms_staff
WHEN NEW.active = 1 AND (SELECT COUNT(*) FROM cms_staff WHERE active = 1) >= 100
BEGIN SELECT RAISE(ABORT, 'cms:staff_capacity'); END;

CREATE TRIGGER cms_staff_created AFTER INSERT ON cms_staff
BEGIN
  INSERT INTO cms_audit(id, staff_id, actor, action, revision, at)
    VALUES(lower(hex(randomblob(16))), NEW.id, NEW.updated_by, 'create', NEW.revision, NEW.updated_at);
END;

CREATE TRIGGER cms_staff_changed AFTER UPDATE ON cms_staff
BEGIN
  INSERT INTO cms_audit(id, staff_id, actor, action, revision, at)
    VALUES(lower(hex(randomblob(16))), NEW.id, NEW.updated_by,
      CASE WHEN OLD.active = 1 AND NEW.active = 0 THEN 'archive' ELSE 'update' END,
      NEW.revision, NEW.updated_at);
END;
