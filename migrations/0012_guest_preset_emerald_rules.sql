-- Gem wallet backing for the one-time sign-in grant and per-generation debit.
-- emerald_wallets already exists from migrations/0007_emerald_waffo_orders.sql;
-- migrations/0012_user_gems.sql adds the sign_in_grant_claimed column.

CREATE TABLE IF NOT EXISTS emerald_wallets (
  user_id TEXT PRIMARY KEY,
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(user_id)
);
