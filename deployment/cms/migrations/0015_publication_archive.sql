-- Deleted publications remain recoverable. Delivery attempts moved out of a
-- never-published cancelled cycle retain their original IDs for audit lookup.
ALTER TABLE cms_publishing_posts ADD COLUMN deleted_at INTEGER;
CREATE INDEX cms_publishing_posts_archive ON cms_publishing_posts(deleted_at,updated_at DESC,id);

CREATE TABLE cms_publishing_delivery_history (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES cms_publishing_posts(id),
  revision INTEGER NOT NULL CHECK(revision > 0),
  actor TEXT NOT NULL,
  archived_at INTEGER NOT NULL,
  snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json))
);
CREATE INDEX cms_publishing_delivery_history_post ON cms_publishing_delivery_history(post_id,archived_at,id);
