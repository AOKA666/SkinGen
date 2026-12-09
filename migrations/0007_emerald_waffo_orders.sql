-- Emerald wallet + Waffo Pancake test-checkout orders (preview).
-- Bind wallets to Google users only. Never store private keys or card data.

CREATE TABLE IF NOT EXISTS emerald_wallets (
  user_id TEXT PRIMARY KEY,
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(user_id)
);

CREATE TABLE IF NOT EXISTS emerald_ledger (
  ledger_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  entry_type TEXT NOT NULL,
  delta INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  sku_code TEXT,
  order_id TEXT,
  job_id TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(user_id)
);

CREATE INDEX IF NOT EXISTS idx_emerald_ledger_user ON emerald_ledger(user_id, created_at);

CREATE TABLE IF NOT EXISTS emerald_orders (
  order_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  sku_code TEXT NOT NULL CHECK (sku_code IN ('emerald_20', 'emerald_100')),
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

CREATE INDEX IF NOT EXISTS idx_emerald_orders_user ON emerald_orders(user_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_emerald_orders_mor_order ON emerald_orders(mor_order_id) WHERE mor_order_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS waffo_webhook_events (
  event_type TEXT NOT NULL,
  event_id TEXT NOT NULL,
  mode TEXT,
  payload_digest TEXT,
  processed_at TEXT NOT NULL,
  PRIMARY KEY (event_type, event_id)
);
