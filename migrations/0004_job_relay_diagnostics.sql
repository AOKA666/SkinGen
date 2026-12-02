-- Persist bound-relay diagnostics on generate jobs. No secrets, bodies, cookies, subject_id, or emails.
-- Idempotent only on a fresh database if the columns are absent; apply once on preview D1.
ALTER TABLE jobs ADD COLUMN relay_http_status INTEGER;
ALTER TABLE jobs ADD COLUMN relay_model TEXT;
ALTER TABLE jobs ADD COLUMN relay_endpoint TEXT;
ALTER TABLE jobs ADD COLUMN relay_outcome TEXT;
