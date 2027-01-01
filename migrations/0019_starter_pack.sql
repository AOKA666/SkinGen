-- Preserve existing orders while widening the SKU check.
CREATE TABLE emerald_orders_new (
  order_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  sku_code TEXT NOT NULL CHECK (sku_code IN ('emerald_10', 'emerald_20', 'emerald_100')),
  amount_cents INTEGER NOT NULL,
  emeralds_granted INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL CHECK (status IN ('created', 'paid', 'failed', 'refunded')),
  payment_provider TEXT NOT NULL DEFAULT 'waffo_pancake',
  mor_checkout_session_id TEXT,
  mor_order_id TEXT,
  waffo_event_id TEXT,
  created_at TEXT NOT NULL,
  paid_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(user_id)
);

INSERT INTO emerald_orders_new SELECT * FROM emerald_orders;
DROP TABLE emerald_orders;
ALTER TABLE emerald_orders_new RENAME TO emerald_orders;
CREATE INDEX IF NOT EXISTS idx_emerald_orders_user ON emerald_orders(user_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_emerald_orders_mor_order ON emerald_orders(mor_order_id) WHERE mor_order_id IS NOT NULL;


CREATE UNIQUE INDEX starter_once ON emerald_orders(user_id)
 WHERE sku_code='emerald_10' AND status IN ('created','paid','refunded');
CREATE TABLE starter_sessions (
 order_id TEXT PRIMARY KEY, checkout_url TEXT NOT NULL, expires_at TEXT
);
