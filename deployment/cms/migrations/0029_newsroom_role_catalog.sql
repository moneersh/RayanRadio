-- Mutable lower roles never convey the immutable bootstrap Owner identity.
CREATE TABLE newsroom_roles (
 id TEXT PRIMARY KEY CHECK(length(id) BETWEEN 1 AND 80 AND id NOT IN ('owner','admin','editor')),
 name_ar TEXT NOT NULL CHECK(length(name_ar) BETWEEN 1 AND 100),
 name_en TEXT NOT NULL CHECK(length(name_en) BETWEEN 1 AND 100),
 profile TEXT NOT NULL CHECK(profile IN ('writer','publisher','broadcaster','manager')),
 permissions_json TEXT NOT NULL CHECK(json_valid(permissions_json) AND json_type(permissions_json)='array'),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 built_in INTEGER NOT NULL DEFAULT 0 CHECK(built_in IN (0,1)),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL, mutation_token TEXT NOT NULL,
 deleted_at INTEGER,
 CHECK(deleted_at IS NULL OR active=0),
 CHECK(id!='legacy-owner' OR (active=0 AND deleted_at IS NOT NULL))
);
INSERT INTO newsroom_roles(id,name_ar,name_en,profile,permissions_json,active,built_in,updated_at,updated_by,mutation_token,deleted_at) VALUES
('writer','كاتب','Writer','writer','["newsroom.access","newsroom.posts.read","newsroom.posts.create","newsroom.posts.edit-own","newsroom.posts.submit","newsroom.categories.read","newsroom.settings.read","newsroom.reviewers.read"]',1,1,0,'system','seed-role-writer',NULL),
('publisher','ناشر','Publisher','publisher','["newsroom.access","newsroom.posts.read","newsroom.posts.create","newsroom.posts.edit-own","newsroom.posts.submit","newsroom.categories.read","newsroom.settings.read","newsroom.reviewers.read","newsroom.posts.read-all","newsroom.posts.review","newsroom.posts.edit-direct","newsroom.posts.publish-unrestricted","newsroom.posts.schedule","newsroom.posts.stop","newsroom.posts.delete","newsroom.posts.restore"]',1,1,0,'system','seed-role-publisher',NULL),
('broadcaster','مذيع','Broadcaster','broadcaster','["newsroom.access","newsroom.posts.read","newsroom.posts.create","newsroom.posts.edit-own","newsroom.posts.submit","newsroom.categories.read","newsroom.settings.read","newsroom.reviewers.read","newsroom.announcements.read","newsroom.announcements.live"]',1,1,0,'system','seed-role-broadcaster',NULL),
('manager','مدير','Manager','manager','["newsroom.access","newsroom.posts.read","newsroom.posts.create","newsroom.posts.edit-own","newsroom.posts.submit","newsroom.categories.read","newsroom.settings.read","newsroom.reviewers.read","newsroom.posts.read-all","newsroom.posts.review","newsroom.posts.edit-direct","newsroom.posts.schedule","newsroom.posts.stop","newsroom.posts.delete","newsroom.posts.restore","newsroom.posts.publish","newsroom.posts.edit-request","newsroom.posts.breaking-direct","newsroom.announcements.read","newsroom.announcements.create","newsroom.announcements.publish","newsroom.announcements.live","newsroom.categories.manage","newsroom.members.assign-writers"]',1,1,0,'system','seed-role-manager',NULL),
('legacy-owner','دور مالك قديم معطّل','Retired legacy owner','writer','[]',0,1,0,'system','seed-retired-owner',0);
CREATE TABLE newsroom_memberships_new (
 email TEXT PRIMARY KEY,
 role TEXT NOT NULL REFERENCES newsroom_roles(id),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 category_ids_json TEXT CHECK(category_ids_json IS NULL OR (json_valid(category_ids_json) AND json_type(category_ids_json)='array' AND json_array_length(category_ids_json) BETWEEN 1 AND 50)),
 can_publish INTEGER NOT NULL DEFAULT 0 CHECK(can_publish IN (0,1)),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 updated_at INTEGER NOT NULL,updated_by TEXT NOT NULL,mutation_token TEXT NOT NULL,
 can_publish_announcements INTEGER NOT NULL DEFAULT 0 CHECK(can_publish_announcements IN (0,1)),
 can_publish_breaking_news INTEGER NOT NULL DEFAULT 0 CHECK(can_publish_breaking_news IN (0,1)),
 display_name TEXT NOT NULL DEFAULT '' CHECK(length(display_name)<=120)
);
INSERT INTO newsroom_memberships_new SELECT email,CASE role WHEN 'editor' THEN 'writer' WHEN 'admin' THEN 'manager' WHEN 'manager' THEN 'publisher' ELSE 'legacy-owner' END,active,category_ids_json,can_publish,revision,updated_at,updated_by,mutation_token,can_publish_announcements,can_publish_breaking_news,display_name FROM newsroom_memberships;
DROP TABLE newsroom_memberships;
ALTER TABLE newsroom_memberships_new RENAME TO newsroom_memberships;
CREATE INDEX newsroom_memberships_role ON newsroom_memberships(role,active,email);
ALTER TABLE newsroom_announcements ADD COLUMN kind TEXT NOT NULL DEFAULT 'general' CHECK(kind IN ('general','livestream'));
ALTER TABLE newsroom_announcements ADD COLUMN stream_url TEXT NOT NULL DEFAULT '' CHECK(length(stream_url)<=2048);
ALTER TABLE newsroom_post_workflow ADD COLUMN publication_requested_by TEXT;
UPDATE newsroom_post_workflow SET publication_requested_by=COALESCE((SELECT a.actor FROM cms_publishing_audit a WHERE a.post_id=newsroom_post_workflow.post_id AND a.action IN ('publish','schedule') ORDER BY a.at DESC,a.id DESC LIMIT 1),(SELECT p.updated_by FROM cms_publishing_posts p WHERE p.id=newsroom_post_workflow.post_id)) WHERE post_id IN (SELECT id FROM cms_publishing_posts WHERE state IN ('approved','scheduled'));
