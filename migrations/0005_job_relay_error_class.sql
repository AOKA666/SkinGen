-- Sanitized relay error type/code/short message on generate jobs.
-- Never persist raw bodies, secrets, cookies, subject_id, or emails.
ALTER TABLE jobs ADD COLUMN relay_error_type TEXT;
ALTER TABLE jobs ADD COLUMN relay_error_code TEXT;
ALTER TABLE jobs ADD COLUMN relay_error_summary TEXT;
