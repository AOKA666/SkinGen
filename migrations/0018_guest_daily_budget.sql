-- Site-wide daily guest AI generation cost budget guardrail (worker/guest-budget.ts).
-- One row per UTC calendar day (YYYY-MM-DD). Every guest AI generation attempt
-- (including failures and retries) increments ai_cost_cents (RMB fen) before
-- model invocation. At >= GUEST_AI_DAILY_WARN_CENTS (default 300 = ¥3) a once-per-day
-- warning is logged/recorded; at >= GUEST_AI_DAILY_PAUSE_CENTS (default 500 = ¥5)
-- guest AI generation is paused until the next UTC day.
-- Signed-in users, 3D editing, preview, importing, and downloads are never affected.

CREATE TABLE IF NOT EXISTS guest_daily_budget (
  day TEXT PRIMARY KEY,
  ai_cost_cents INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  warned_at TEXT,
  paused_at TEXT,
  updated_at TEXT NOT NULL
);
