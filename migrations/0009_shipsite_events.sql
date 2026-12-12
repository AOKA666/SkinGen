-- Site measurement events recorded by the site's own measurement kit.
-- Payment-owned events use a separate id prefix and are never accepted here.
CREATE TABLE IF NOT EXISTS shipsite_events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  props TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  sid TEXT
);

CREATE INDEX IF NOT EXISTS idx_shipsite_events_occurred_at
  ON shipsite_events(occurred_at);
