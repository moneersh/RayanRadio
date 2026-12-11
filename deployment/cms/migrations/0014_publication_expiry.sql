-- Existing publications retain no deadline. Expiry never purges editorial,
-- delivery, audit, or shared media records.
ALTER TABLE cms_publishing_posts ADD COLUMN remove_at INTEGER;

CREATE TABLE cms_publishing_removals (
  delivery_id TEXT PRIMARY KEY REFERENCES cms_publishing_deliveries(id),
  due_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','removed','failed','uncertain','manual_required','cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  next_attempt_at INTEGER NOT NULL,
  lease_token TEXT,
  lease_until INTEGER,
  error_code TEXT,
  removed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  mutation_token TEXT NOT NULL
);
CREATE INDEX cms_publishing_removal_due ON cms_publishing_removals(status,next_attempt_at,due_at);
CREATE INDEX cms_publishing_removal_lease ON cms_publishing_removals(status,lease_until);
