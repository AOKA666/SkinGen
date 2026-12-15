-- Site settings (key/value) for the site's own D1 database. The binding is
-- "DB" in wrangler.toml for both environments (skingen-preview and skingen);
-- migrations_dir is "migrations", so this file applies beside 0001-0009.
-- First setting: analyticsTags — the owner analytics ids Shipsite supplies
-- (ga4, clarity, cloudflare beacon token, plausible src + domain). The
-- Worker's GET /api/_site/config serves it to the client; client code never
-- hard-codes these values. Idempotent: an existing analyticsTags row is left
-- untouched.

CREATE TABLE IF NOT EXISTS site_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT INTO site_settings (key, value)
  SELECT
    'analyticsTags',
    '{"ga4":"G-R8BCB9HB00","clarity":"zrpl185x4e","cloudflare":"b096911c91c94f6fbcb9bb6c66dde45b","plausible":{"src":"https://plausible.shipsolo.io/js/script.js","domain":"skingenerator.site"}}'
  WHERE NOT EXISTS (SELECT 1 FROM site_settings WHERE key = 'analyticsTags');
