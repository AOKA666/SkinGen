-- Record how a generate was accepted (uv or packed). Used when completing from a persisted raw.
-- Idempotent on a fresh database only if the column is absent; apply once on preview D1.
ALTER TABLE jobs ADD COLUMN conversion_method TEXT;
