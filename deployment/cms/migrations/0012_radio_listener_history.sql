-- Raw aggregate provider counts only; no listener identities or display scaling.
CREATE TABLE cms_radio_listener_history (
  sampled_at INTEGER PRIMARY KEY CHECK (typeof(sampled_at)='integer' AND sampled_at>=0 AND sampled_at%900000=0),
  observed_at INTEGER NOT NULL CHECK (typeof(observed_at)='integer' AND observed_at>=sampled_at AND observed_at<sampled_at+900000),
  current_listeners INTEGER CHECK (current_listeners IS NULL OR (typeof(current_listeners)='integer' AND current_listeners BETWEEN 0 AND 2147483647)),
  peak_listeners INTEGER CHECK (peak_listeners IS NULL OR (typeof(peak_listeners)='integer' AND peak_listeners BETWEEN 0 AND 2147483647)),
  CHECK (current_listeners IS NOT NULL OR peak_listeners IS NOT NULL)
);
CREATE INDEX cms_radio_listener_history_observed ON cms_radio_listener_history(observed_at);
