-- The debit and running job are committed together. Only a matching debit
-- can be refunded, and a terminal transition can refund that job just once.
CREATE INDEX IF NOT EXISTS idx_generation_account_hour ON jobs(subject_id, job_type, created_at);
CREATE TRIGGER IF NOT EXISTS refund_failed_generation
AFTER UPDATE OF job_status ON jobs
WHEN NEW.job_type = 'generate' AND OLD.job_status IN ('queued','running')
 AND NEW.job_status IN ('failed','canceled')
 AND EXISTS (SELECT 1 FROM emerald_ledger WHERE idempotency_key = 'generate:' || NEW.job_id AND user_id = NEW.subject_id)
 AND NOT EXISTS (SELECT 1 FROM emerald_ledger WHERE idempotency_key = 'restore:' || NEW.job_id)
BEGIN
  UPDATE emerald_wallets SET balance = balance + 1, updated_at = NEW.updated_at
   WHERE user_id = NEW.subject_id;
  INSERT INTO emerald_ledger (ledger_id,user_id,entry_type,delta,balance_after,job_id,idempotency_key,created_at)
    SELECT 'restore:' || NEW.job_id, NEW.subject_id, 'generation_refund', 1, balance,
           NEW.job_id, 'restore:' || NEW.job_id, NEW.updated_at
      FROM emerald_wallets WHERE user_id = NEW.subject_id;
END;
