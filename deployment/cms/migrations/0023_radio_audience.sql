-- Public audience estimates only. Provider statistics and history stay raw.
CREATE TABLE cms_radio_audience (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL DEFAULT 0 CHECK (typeof(revision) = 'integer' AND revision >= 0),
  snapshot_json TEXT CHECK (snapshot_json IS NULL OR json_valid(snapshot_json)),
  updated_at INTEGER CHECK (updated_at IS NULL OR (typeof(updated_at) = 'integer' AND updated_at >= 0)),
  CHECK (
    (revision = 0 AND snapshot_json IS NULL AND updated_at IS NULL) OR
    (revision > 0 AND snapshot_json IS NOT NULL AND updated_at IS NOT NULL)
  )
);
INSERT INTO cms_radio_audience(id) VALUES(1);
