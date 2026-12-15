-- Site settings seed for analyticsTags (owner analytics ids), idempotent.
-- The site_settings key/value table lives in the D1 the Worker binds as "DB"
-- in wrangler.toml (skingen-preview and skingen); migrations_dir is
-- "migrations", so this file applies beside 0001-0010. The Worker's
-- GET /api/_site/config serves the stored JSON unchanged to the client
-- (worker/api.ts); client code never hard-codes these values and no
-- lib/site-config.json exists. Idempotent: the row is inserted only when
-- absent and an existing analyticsTags row is left untouched, so applying
-- this beside 0010_analytics_tags.sql still leaves exactly one row.

CREATE TABLE IF NOT EXISTS site_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT INTO site_settings (key, value)
  SELECT
    'analyticsTags',
    '{"ga4":"G-R8BCB9HB00","clarity":"zrpl185x4e","cloudflare":"b096911c91c94f6fbcb9bb6c66dde45b","plausible":{"src":"https://plausible.shipsolo.io/js/script.js","domain":"skingenerator.site"}}'
  WHERE NOT EXISTS (SELECT 1 FROM site_settings WHERE key = 'analyticsTags');
