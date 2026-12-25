-- Newsroom permissions are checked by the Worker for every request. Memberships
-- do not grant access to the station-wide CMS or the independent HR workspace.
CREATE TABLE newsroom_memberships (
  email TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK(role IN ('owner','admin','manager','editor')),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  category_ids_json TEXT CHECK(category_ids_json IS NULL OR (json_valid(category_ids_json) AND json_type(category_ids_json)='array' AND json_array_length(category_ids_json) BETWEEN 1 AND 50)),
  can_publish INTEGER NOT NULL DEFAULT 0 CHECK(can_publish IN (0,1)),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  mutation_token TEXT NOT NULL,
  CHECK(role NOT IN ('manager','editor') OR can_publish=0),
  CHECK(role!='owner' OR (category_ids_json IS NULL AND can_publish=1))
);
CREATE TABLE newsroom_categories (
  id TEXT PRIMARY KEY,
  name_ar TEXT NOT NULL CHECK(length(name_ar) BETWEEN 1 AND 100),
  name_en TEXT NOT NULL CHECK(length(name_en) BETWEEN 1 AND 100),
  owner_approval INTEGER NOT NULL DEFAULT 0 CHECK(owner_approval IN (0,1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  mutation_token TEXT NOT NULL
);
INSERT INTO newsroom_categories(id,name_ar,name_en,owner_approval,active,updated_at,updated_by,mutation_token) VALUES
  ('general','أخبار الريان','Rayan News',0,1,0,'system','seed-general'),
  ('breaking-news','أخبار عاجلة','Breaking News',1,1,0,'system','seed-breaking');
CREATE TABLE newsroom_settings (
  id INTEGER PRIMARY KEY CHECK(id=1),
  announcement_ar TEXT NOT NULL DEFAULT '' CHECK(length(announcement_ar)<=500),
  announcement_en TEXT NOT NULL DEFAULT '' CHECK(length(announcement_en)<=500),
  announcement_enabled INTEGER NOT NULL DEFAULT 0 CHECK(announcement_enabled IN (0,1)),
  live_now INTEGER NOT NULL DEFAULT 0 CHECK(live_now IN (0,1)),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  mutation_token TEXT NOT NULL
);
INSERT INTO newsroom_settings(id,updated_at,updated_by,mutation_token) VALUES(1,0,'system','seed-settings');
CREATE TABLE newsroom_audit (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX newsroom_audit_entity ON newsroom_audit(entity_type,entity_id,at,id);
CREATE TABLE newsroom_notifications (
  id TEXT PRIMARY KEY,
  dedupe_key TEXT NOT NULL UNIQUE,
  post_id TEXT REFERENCES cms_publishing_posts(id),
  recipient TEXT NOT NULL,
  event TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK(json_valid(payload_json) AND json_type(payload_json)='object'),
  locale TEXT NOT NULL DEFAULT 'ar' CHECK(locale IN ('ar','en')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','failed','ambiguous')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts>=0),
  next_attempt_at INTEGER NOT NULL,
  lease_until INTEGER,
  lease_token TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_error TEXT,
  provider_id TEXT
);
CREATE INDEX newsroom_notifications_due ON newsroom_notifications(status,next_attempt_at,id);
CREATE TABLE newsroom_post_workflow (
  post_id TEXT PRIMARY KEY REFERENCES cms_publishing_posts(id),
  category_id TEXT NOT NULL REFERENCES newsroom_categories(id),
  author_email TEXT NOT NULL,
  reviewer_email TEXT,
  owner_required INTEGER NOT NULL DEFAULT 0 CHECK(owner_required IN (0,1)),
  owner_approved_revision INTEGER,
  edit_requested_by TEXT,
  edit_approved_by TEXT,
  edit_approved_revision INTEGER,
  last_feedback TEXT NOT NULL DEFAULT '' CHECK(length(last_feedback)<=2000),
  mutation_token TEXT NOT NULL
);
INSERT INTO newsroom_post_workflow(post_id,category_id,author_email,mutation_token)
  SELECT id,'general','rayanfm90.2@gmail.com','migration-'||id FROM cms_publishing_posts;
CREATE INDEX newsroom_posts_category ON newsroom_post_workflow(category_id,post_id);
CREATE TABLE newsroom_editorial_events (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES cms_publishing_posts(id),
  revision INTEGER NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  feedback TEXT NOT NULL DEFAULT '' CHECK(length(feedback)<=2000),
  summary_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(summary_json) AND json_type(summary_json)='array'),
  at INTEGER NOT NULL,
  mutation_token TEXT NOT NULL
);
CREATE INDEX newsroom_editorial_events_post ON newsroom_editorial_events(post_id,at,id);
