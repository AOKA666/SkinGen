-- One-time sign-in gem grant marker on the gem wallet (gem = Emerald, one
-- balance in emerald_wallets). worker/auth.ts grants with a single atomic
-- upsert keyed by user_id: the user's first sign-in inserts/credits the
-- wallet and sets sign_in_grant_claimed = 1; repeat sign-ins fail the
-- DO UPDATE ... WHERE sign_in_grant_claimed = 0 guard, change 0 rows, and
-- never re-grant. Existing accounts are granted on their first sign-in after
-- this migration. Additive column with a constant default; existing balances,
-- the CHECK (balance >= 0), and emerald_ledger rows are untouched.

ALTER TABLE emerald_wallets ADD COLUMN sign_in_grant_claimed INTEGER NOT NULL DEFAULT 0;
