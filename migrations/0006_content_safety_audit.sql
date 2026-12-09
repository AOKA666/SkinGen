-- Content-safety audit columns for generate jobs.
-- Stores Prompt Sift request metadata, local lexicon version/hits, and output review.
-- Never store private keys or raw secret material in these columns.
ALTER TABLE jobs ADD COLUMN has_user_text INTEGER;
ALTER TABLE jobs ADD COLUMN local_lexicon_version TEXT;
ALTER TABLE jobs ADD COLUMN local_lexicon_hit INTEGER;
ALTER TABLE jobs ADD COLUMN local_lexicon_categories TEXT;
ALTER TABLE jobs ADD COLUMN sift_request_id TEXT;
ALTER TABLE jobs ADD COLUMN sift_action TEXT;
ALTER TABLE jobs ADD COLUMN sift_reason_code TEXT;
ALTER TABLE jobs ADD COLUMN sift_matched_categories TEXT;
ALTER TABLE jobs ADD COLUMN sift_transport TEXT;
ALTER TABLE jobs ADD COLUMN output_moderation_verdict TEXT;
ALTER TABLE jobs ADD COLUMN output_moderation_reason TEXT;
ALTER TABLE jobs ADD COLUMN output_moderation_at TEXT;
