-- Gem wallet backing for the one-time sign-in grant and per-generation debit.
-- emerald_wallets may already exist from migrations/0007_emerald_waffo_orders.sql;
-- this migration only adds the idempotency marker when it is missing.

CREATE TABLE IF NOT EXISTS emerald_wallets (
  user_id TEXT PRIMARY KEY,
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at TEXT NOT NULL,
  sign_in_grant_claimed INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (user_id) REFERENCES users(user_id)
);

ALTER TABLE emerald_wallets ADD COLUMN sign_in_grant_claimed INTEGER NOT NULL DEFAULT 0;
