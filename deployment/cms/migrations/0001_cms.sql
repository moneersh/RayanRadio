CREATE TABLE cms_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL CHECK(json_valid(value))
);

CREATE TABLE cms_staff (
  id TEXT PRIMARY KEY,
  name_en TEXT NOT NULL CHECK(length(name_en) BETWEEN 1 AND 120),
  name_ar TEXT NOT NULL CHECK(length(name_ar) BETWEEN 1 AND 120),
  position_en TEXT NOT NULL CHECK(length(position_en) BETWEEN 1 AND 160),
  position_ar TEXT NOT NULL CHECK(length(position_ar) BETWEEN 1 AND 640),
  bio_en TEXT NOT NULL CHECK(length(bio_en) BETWEEN 1 AND 600),
  bio_ar TEXT NOT NULL CHECK(length(bio_ar) BETWEEN 1 AND 2400),
  image TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK(sort_order BETWEEN 0 AND 1000),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
  extras_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(extras_json)),
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_by TEXT NOT NULL DEFAULT 'seed:current-website'
);
CREATE INDEX cms_staff_public_order ON cms_staff(active, sort_order, id);

CREATE TABLE cms_audit (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('create', 'update', 'archive')),
  revision INTEGER NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX cms_audit_at ON cms_audit(at);

CREATE TABLE cms_media (
  key TEXT PRIMARY KEY,
  content_type TEXT NOT NULL CHECK(content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  bytes BLOB NOT NULL CHECK(length(bytes) BETWEEN 1 AND 786432),
  created_at INTEGER NOT NULL,
  created_by TEXT NOT NULL
);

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

CREATE TABLE cms_rate_limits (
  actor TEXT NOT NULL,
  bucket TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(actor, bucket, window_start)
);
