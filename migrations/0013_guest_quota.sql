-- Guest quota + daily AI cost guardrails, keyed by the existing guest cookie
-- subject_id only. No fingerprinting; same-IP subjects are never merged (the
-- IP-level monthly/hour limits in ip_quota / rate_events stay unchanged).
-- gen_success_used counts successful generations per calendar month (UTC);
-- the guest is blocked when a 4th success would be charged (limit from
-- FREE_GEN_SUCCESS_LIMIT, default 3). Editing, preview and download are not
-- gated by this table.
-- ai_cost_cents accumulates the day's AI generation cost in cents (fen):
-- successes, failures and retries all count. At >= warn threshold (default
-- 300 = ¥3) a warning is recorded; at >= pause threshold (default 500 = ¥5)
-- guest AI generation is paused until the next UTC day. Editing and download
-- are never paused.

CREATE TABLE IF NOT EXISTS guest_quota (
  subject_id TEXT PRIMARY KEY,
  month_start TEXT NOT NULL,
  gen_success_used INTEGER NOT NULL DEFAULT 0,
  day TEXT,
  ai_cost_cents INTEGER NOT NULL DEFAULT 0,
  ai_warned INTEGER NOT NULL DEFAULT 0,
  ai_paused INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
