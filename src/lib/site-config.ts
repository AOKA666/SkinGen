// Site settings — the single source of truth for this repo's measurement ids.
// There is no lib/site-config.json here and no analytics id is hard-coded in
// client code: the owner analyticsTags JSON lives in the site's own D1
// settings table (migrations/0010_analytics_tags.sql) and is served by the
// Worker's site-config endpoint (worker/api.ts, GET /api/_site/config).
// siteConfig.analyticsTags stays null until loadSiteConfig() resolves with
// what the settings hold — null on preview or when nothing is configured.

export type PlausibleTags = {
  /** Vendor script source, e.g. https://plausible.shipsolo.io/js/script.js. */
  src?: string;
  /** data-domain the plausible script carries. */
  domain?: string;
};

export type AnalyticsTags = {
  ga4?: string;
  clarity?: string;
  gtm?: string;
  /** Cloudflare beacon token (data-cf-beacon). */
  cloudflare?: string;
  plausible?: PlausibleTags;
};

export type SiteConfig = {
  analyticsTags: AnalyticsTags | null;
};

export const SITE_CONFIG_ENDPOINT = "/api/_site/config";

export const siteConfig: SiteConfig = {
  analyticsTags: null,
};

let loadPromise: Promise<AnalyticsTags | null> | null = null;

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Fetch the site-config/settings endpoint once per page load and fill
 * siteConfig.analyticsTags from the Worker's D1 settings. Resolves null when
 * nothing is configured; never throws. The measurement kit's AnalyticsTags
 * component awaits this before reading siteConfig.analyticsTags.
 */
export function loadSiteConfig(): Promise<AnalyticsTags | null> {
  if (!loadPromise) {
    loadPromise = (async () => {
      try {
        const res = await fetch(SITE_CONFIG_ENDPOINT, {
          headers: { accept: "application/json" },
        });
        if (!res.ok) return null;
        const data = asRecord(await res.json());
        const tags = data ? (asRecord(data.analyticsTags) as AnalyticsTags | null) : null;
        if (!tags) return null;
        siteConfig.analyticsTags = tags;
        return tags;
      } catch {
        return null;
      }
    })();
  }
  return loadPromise;
}

// Warm the settings immediately so siteConfig.analyticsTags fills as early as
// possible. Safe during prerender: the relative fetch throws there and is
// caught above.
if (typeof fetch === "function") {
  void loadSiteConfig();
}
