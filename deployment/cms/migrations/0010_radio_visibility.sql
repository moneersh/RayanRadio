-- Public listener counts stay hidden until a manager explicitly enables them.
CREATE TABLE cms_radio_visibility (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  listeners_visible INTEGER NOT NULL DEFAULT 0 CHECK (listeners_visible IN (0, 1)),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_at INTEGER CHECK (updated_at >= 0),
  updated_by TEXT NOT NULL DEFAULT 'seed:hidden'
);
INSERT INTO cms_radio_visibility(id) VALUES(1);
