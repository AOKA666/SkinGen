-- Public shareable Minecraft skins with permanent R2 storage (separate from 7-day jobs).
CREATE TABLE IF NOT EXISTS shared_skins (
  share_id TEXT PRIMARY KEY,
  job_id TEXT,
  subject_id TEXT,
  model TEXT NOT NULL CHECK (model IN ('classic', 'slim')),
  title TEXT,
  skin_asset_key TEXT NOT NULL,
  card_asset_key TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'hidden')),
  view_count INTEGER NOT NULL DEFAULT 0,
  download_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_shared_skins_job_id ON shared_skins(job_id);
CREATE INDEX IF NOT EXISTS idx_shared_skins_created_at ON shared_skins(created_at DESC);
