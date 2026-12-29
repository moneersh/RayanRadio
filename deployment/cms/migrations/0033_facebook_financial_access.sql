CREATE TABLE cms_facebook_financial_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  visibility TEXT NOT NULL DEFAULT 'owner_only' CHECK (visibility IN ('owner_only', 'newsroom_viewers')),
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL
);

INSERT INTO cms_facebook_financial_settings(id, visibility, updated_at, updated_by)
VALUES (1, 'owner_only', 0, 'rayanfm90.2@gmail.com');
