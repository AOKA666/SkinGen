-- SkinGen preview schema. Do not reuse table or cookie names from other products.

CREATE TABLE IF NOT EXISTS subjects (
  subject_id TEXT PRIMARY KEY,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('guest', 'user')),
  created_at TEXT NOT NULL,
  ip_hash TEXT
);

CREATE TABLE IF NOT EXISTS entitlements (
  subject_id TEXT PRIMARY KEY,
  plan_code TEXT NOT NULL,
  plan_status TEXT NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  gen_success_limit INTEGER NOT NULL,
  gen_success_used INTEGER NOT NULL DEFAULT 0,
  export_jobs_today_used INTEGER NOT NULL DEFAULT 0,
  export_day TEXT,
  watermark_on_skin_file INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (subject_id) REFERENCES subjects(subject_id)
);

CREATE TABLE IF NOT EXISTS ip_quota (
  ip_hash TEXT NOT NULL,
  period_start TEXT NOT NULL,
  gen_success_used INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (ip_hash, period_start)
);

CREATE TABLE IF NOT EXISTS jobs (
  job_id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL,
  job_type TEXT NOT NULL CHECK (job_type IN ('generate', 'export_png', 'export_mcpack')),
  job_status TEXT NOT NULL CHECK (job_status IN ('queued', 'running', 'succeeded', 'failed', 'canceled')),
  source TEXT,
  model TEXT,
  prompt TEXT,
  look_id TEXT,
  entitlement_charged INTEGER NOT NULL DEFAULT 0,
  backend TEXT,
  error_code TEXT,
  error_message TEXT,
  output_asset_key TEXT,
  upload_asset_key TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_jobs_subject ON jobs(subject_id, created_at);
CREATE INDEX IF NOT EXISTS idx_jobs_expires ON jobs(expires_at);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(subject_id, job_status);

CREATE TABLE IF NOT EXISTS rate_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip_hash TEXT NOT NULL,
  subject_id TEXT,
  kind TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_ip ON rate_events(ip_hash, kind, created_at);

CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  message TEXT NOT NULL,
  topic TEXT,
  ip_hash TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS exports (
  export_id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL,
  job_id TEXT,
  format TEXT NOT NULL CHECK (format IN ('png', 'mcpack')),
  asset_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
