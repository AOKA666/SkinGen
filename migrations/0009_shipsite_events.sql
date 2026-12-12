-- Shipsite measurement events (shipsite_events).
-- Applies to the site's own Worker D1 for preview (skingen-preview) and
-- production (skingen) via `wrangler d1 migrations apply` (shared
-- migrations_dir). Rows come from POST /api/_site/events (browser kit,
-- id "evt_" + 16 lowercase hex) and from the Worker's own payment handlers
-- (checkout_started, purchase, refund, checkout_completed, id "evs_" + 16
-- lowercase hex). sid stays empty in aggregate mode; the events route prunes
-- rows older than 90 days (occurred_at is the Worker's ISO time).

CREATE TABLE IF NOT EXISTS shipsite_events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  props TEXT,
  occurred_at TEXT NOT NULL,
  sid TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_shipsite_events_occurred_at ON shipsite_events (occurred_at);
CREATE INDEX IF NOT EXISTS idx_shipsite_events_sid ON shipsite_events (sid);
