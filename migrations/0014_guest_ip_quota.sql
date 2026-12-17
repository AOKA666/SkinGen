-- Salted IP-hash free-quota layer for guest generation (worker/guest-quota.ts).
-- Only sha256(APP_IP_HASH_SALT + ':' + CF-Connecting-IP) is stored: no plaintext
-- IP, no reversible data, no fingerprinting. gen_success_used counts successful
-- guest generations per calendar month (UTC) for one network; cleared browsers
-- or new guest cookies on the same IP stay blocked past the monthly limit
-- (FREE_GEN_SUCCESS_LIMIT, default 3). Signed-in users bypass this table.
-- Only successful generations increment; failures, cancellations and content
-- safety blocks never consume quota.

CREATE TABLE IF NOT EXISTS guest_ip_quota (
  ip_hash TEXT PRIMARY KEY,
  month_start TEXT NOT NULL,
  gen_success_used INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
