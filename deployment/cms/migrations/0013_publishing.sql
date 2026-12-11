-- Editorial drafts and channel delivery state are independent of staff, analytics,
-- and Messenger. Only an explicitly published website delivery is public.
CREATE TABLE cms_publishing_posts (
  id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 180),
  slug TEXT NOT NULL UNIQUE CHECK(length(slug) BETWEEN 1 AND 100),
  summary TEXT NOT NULL DEFAULT '' CHECK(length(summary) <= 320),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 20000),
  image_url TEXT NOT NULL DEFAULT '' CHECK(length(image_url) <= 300),
  author TEXT NOT NULL DEFAULT '' CHECK(length(author) <= 120),
  facebook_caption TEXT NOT NULL DEFAULT '' CHECK(length(facebook_caption) <= 5000),
  instagram_caption TEXT NOT NULL DEFAULT '' CHECK(length(instagram_caption) <= 2200),
  channels_json TEXT NOT NULL CHECK(json_valid(channels_json) AND json_type(channels_json) = 'array' AND json_array_length(channels_json) BETWEEN 1 AND 3),
  state TEXT NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','review','approved','scheduled','cancelled')),
  scheduled_at INTEGER,
  approved_revision INTEGER,
  approved_at INTEGER,
  approved_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  mutation_token TEXT NOT NULL
);
CREATE INDEX cms_publishing_posts_updated ON cms_publishing_posts(updated_at DESC,id);

CREATE TABLE cms_publishing_deliveries (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES cms_publishing_posts(id),
  channel TEXT NOT NULL CHECK(channel IN ('website','facebook','instagram')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','processing','waiting','published','failed','uncertain','cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  next_attempt_at INTEGER NOT NULL,
  lease_token TEXT,
  lease_until INTEGER,
  external_id TEXT,
  public_url TEXT,
  container_id TEXT,
  error_code TEXT,
  published_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  mutation_token TEXT NOT NULL,
  UNIQUE(post_id,channel)
);
CREATE INDEX cms_publishing_delivery_due ON cms_publishing_deliveries(status,next_attempt_at,post_id);
CREATE INDEX cms_publishing_delivery_lease ON cms_publishing_deliveries(status,lease_until);

CREATE TABLE cms_publishing_audit (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES cms_publishing_posts(id),
  delivery_id TEXT,
  revision INTEGER NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  code TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX cms_publishing_audit_post ON cms_publishing_audit(post_id,at,id);
