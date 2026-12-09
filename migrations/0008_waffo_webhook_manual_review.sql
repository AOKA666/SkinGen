-- Waffo webhook handling outcome for manual review (preview test mode).
-- Additive columns only: the (event_type, event_id) primary key used for
-- deduplication is unchanged, so existing idempotency is preserved.
-- outcome: 'credited' | 'duplicate_paid' | 'manual_review' | NULL (legacy rows)
-- review_reason: e.g. 'order_status_failed', 'order_status_refunded'
-- order_id: local emerald_orders.order_id referenced by the event
-- reviewed_at: set by an operator after manual review (nullable)

ALTER TABLE waffo_webhook_events ADD COLUMN outcome TEXT;
ALTER TABLE waffo_webhook_events ADD COLUMN review_reason TEXT;
ALTER TABLE waffo_webhook_events ADD COLUMN order_id TEXT;
ALTER TABLE waffo_webhook_events ADD COLUMN reviewed_at TEXT;

CREATE INDEX IF NOT EXISTS idx_waffo_webhook_events_review
  ON waffo_webhook_events(outcome, reviewed_at);
