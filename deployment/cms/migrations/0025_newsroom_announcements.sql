-- Explicit publishing capabilities start disabled for existing staff.
ALTER TABLE newsroom_memberships ADD COLUMN can_publish_announcements INTEGER NOT NULL DEFAULT 0
  CHECK(can_publish_announcements IN (0,1) AND (role IN ('owner','admin') OR can_publish_announcements=0));
ALTER TABLE newsroom_memberships ADD COLUMN can_publish_breaking_news INTEGER NOT NULL DEFAULT 0
  CHECK(can_publish_breaking_news IN (0,1) AND (can_publish_breaking_news=0 OR role='owner' OR (role='admin' AND can_publish=1)));

-- A direct Breaking News grant is bound to the exact approved article revision.
ALTER TABLE newsroom_post_workflow ADD COLUMN breaking_direct_revision INTEGER CHECK(breaking_direct_revision IS NULL OR breaking_direct_revision>0);
ALTER TABLE newsroom_post_workflow ADD COLUMN breaking_direct_by TEXT
  CHECK((breaking_direct_revision IS NULL AND breaking_direct_by IS NULL) OR (breaking_direct_revision IS NOT NULL AND breaking_direct_by IS NOT NULL AND breaking_direct_revision>0 AND length(breaking_direct_by) BETWEEN 3 AND 254));

-- Drafts and owner review requests never change the live banner until publish.
CREATE TABLE newsroom_announcements (
  id TEXT PRIMARY KEY CHECK(length(id)=36),
  author_email TEXT NOT NULL CHECK(length(author_email) BETWEEN 3 AND 254),
  announcement_ar TEXT NOT NULL DEFAULT '' CHECK(length(announcement_ar)<=500),
  announcement_en TEXT NOT NULL DEFAULT '' CHECK(length(announcement_en)<=500),
  announcement_enabled INTEGER NOT NULL DEFAULT 0 CHECK(announcement_enabled IN (0,1)),
  live_now INTEGER NOT NULL DEFAULT 0 CHECK(live_now IN (0,1)),
  state TEXT NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','in_review','published','changes_requested')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
  live_revision INTEGER NOT NULL CHECK(live_revision>0),
  feedback TEXT NOT NULL DEFAULT '' CHECK(length(feedback)<=2000),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  submitted_at INTEGER,
  published_at INTEGER,
  published_by TEXT CHECK(published_by IS NULL OR length(published_by) BETWEEN 3 AND 254),
  mutation_token TEXT NOT NULL,
  CHECK(state!='published' OR (published_at IS NOT NULL AND published_by IS NOT NULL))
);
CREATE INDEX newsroom_announcements_review ON newsroom_announcements(state,updated_at,id);
CREATE INDEX newsroom_announcements_author ON newsroom_announcements(author_email,updated_at,id);
