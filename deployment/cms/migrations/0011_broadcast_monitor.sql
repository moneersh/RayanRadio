-- Private, bounded progress snapshots. No transfer credentials or provider inventories.
CREATE TABLE cms_broadcast_monitor_runs (
  run_id TEXT NOT NULL CHECK (length(run_id) BETWEEN 1 AND 20 AND run_id NOT GLOB '*[^0-9]*'),
  attempt INTEGER NOT NULL CHECK (attempt BETWEEN 1 AND 1000),
  sequence INTEGER NOT NULL CHECK (sequence > 0),
  mode TEXT NOT NULL CHECK (mode IN ('apply', 'dry-run', 'initialize', 'verify-mirror')),
  status TEXT NOT NULL CHECK (status IN ('starting', 'running', 'complete', 'failed', 'conflicts')),
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  snapshot_json TEXT NOT NULL CHECK (json_valid(snapshot_json)),
  summary_json TEXT NOT NULL CHECK (json_valid(summary_json)),
  received_at INTEGER NOT NULL CHECK (received_at >= 0),
  PRIMARY KEY (run_id, attempt)
);
CREATE INDEX cms_broadcast_monitor_received ON cms_broadcast_monitor_runs(received_at);
