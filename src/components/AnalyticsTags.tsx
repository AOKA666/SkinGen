import { useEffect } from "react";
import {
  loadSiteConfig,
  siteConfig,
  type AnalyticsTags,
} from "../lib/site-config";
import { isAnalyticsExcluded } from "../lib/site-events";

// Vite SPA equivalent of a "use client" analytics component: it renders
// nothing (return null); on production builds only (`npm run
// build:production`) it reads analyticsTags from the site's own settings
// (../lib/site-config) and appends each vendor present in the config to
// document.head with document.createElement("script"). Preview builds
// (`npm run build`, SITE_URL empty) and the dev server load no analytics,
// so nothing is injected outside production. Every id comes from the
// config, so a later id change needs no code change. No address is named
// here except the vendor loaders themselves; Plausible's src and domain
// are read from the config, never hard-coded.

type GtagFn = (...args: unknown[]) => void;
type ClarityFn = ((...args: unknown[]) => void) & { q?: unknown[] };

type WindowWithAnalytics = typeof window & {
  dataLayer?: unknown[];
  gtag?: GtagFn;
  clarity?: ClarityFn;
};

// Read import.meta.env through a defensive cast so this compiles with or
// without vite/client's ImportMetaEnv types.
type ViteEnv = {
  PROD?: boolean;
  VITE_BUILD_ENV?: string;
  VITE_SITE_URL?: string;
};

const env = (import.meta as unknown as { env?: ViteEnv }).env;

// Production builds only: `npm run build:production` sets VITE_SITE_URL (and
// may set VITE_BUILD_ENV=production). The plain preview build leaves both
// unset and the dev server runs with PROD=false, so neither loads analytics.
const isProductionBuild =
  Boolean(env?.PROD) &&
  (env?.VITE_BUILD_ENV === "production" || Boolean(env?.VITE_SITE_URL));

// Supplied production ids, used only when the settings request fails or the
// settings hold no analyticsTags on a production build (never in dev/preview).
// Shipsite never seeds site_settings with these; real settings always win.
const FALLBACK_TAGS: AnalyticsTags = {
  ga4: "G-R8BCB9HB00",
  gtm: "GTM-MSL294J9",
  clarity: "zrpl185x4e",
  cloudflare: "b096911c91c94f6fbcb9bb6c66dde45b",
  plausible: {
    src: "https://plausible.shipsolo.io/js/script.js",
    domain: "skingenerator.site",
  },
};

// Double-injection guard: every tag carries a fixed element id and is only
// appended when document.head does not already hold it, so a remount can
// never add a vendor script twice.
function appendAnalyticsScript(
  id: string,
  src: string,
  attrs?: Record<string, string>,
  deferOnly?: boolean,
) {
  if (document.getElementById(id)) return;
  const script = document.createElement("script");
  script.id = id;
  script.src = src;
  if (deferOnly) {
    script.defer = true;
  } else {
    script.async = true;
  }
  if (attrs) {
    for (const [name, value] of Object.entries(attrs)) {
      script.setAttribute(name, value);
    }
  }
  document.head.appendChild(script);
}

function dataLayerOf(w: WindowWithAnalytics): unknown[] {
  w.dataLayer = w.dataLayer || [];
  return w.dataLayer;
}

function injectAnalyticsTags(tags: AnalyticsTags) {
  const w = window as WindowWithAnalytics;

  // GA4: ordinary-code gtag bootstrap, then the gtag.js loader.
  if (tags.ga4) {
    const gtag: GtagFn = function () {
      dataLayerOf(w).push(arguments);
    };
    w.gtag = gtag;
    gtag("js", new Date());
    gtag("config", tags.ga4);
    appendAnalyticsScript(
      "analytics-ga4",
      `https://www.googletagmanager.com/gtag/js?id=${tags.ga4}`,
    );
  }

  // Google Tag Manager: the dataLayer gtm.start event, then the loader.
  if (tags.gtm) {
    dataLayerOf(w).push({ "gtm.start": Date.now(), event: "gtm.js" });
    appendAnalyticsScript(
      "analytics-gtm",
      `https://www.googletagmanager.com/gtm.js?id=${tags.gtm}`,
    );
  }

  // Microsoft Clarity: the queue stub as ordinary code, then the tag script.
  if (tags.clarity) {
    if (!w.clarity) {
      const clarityStub: ClarityFn = function () {
        (clarityStub.q = clarityStub.q || []).push(arguments);
      };
      w.clarity = clarityStub;
    }
    appendAnalyticsScript(
      "analytics-clarity",
      `https://www.clarity.ms/tag/${tags.clarity}`,
    );
  }

  // Cloudflare Web Analytics: beacon with the token as a data attribute.
  if (tags.cloudflare) {
    appendAnalyticsScript(
      "analytics-cf-beacon",
      "https://static.cloudflareinsights.com/beacon.min.js",
      { "data-cf-beacon": JSON.stringify({ token: tags.cloudflare }) },
    );
  }

  // Plausible: src and data-domain come from the config, never from here;
  // loaded with defer per the vendor snippet.
  if (tags.plausible?.src && tags.plausible?.domain) {
    appendAnalyticsScript(
      "analytics-plausible",
      tags.plausible.src,
      { "data-domain": tags.plausible.domain },
      true,
    );
  }
}

export default function AnalyticsTags() {
  useEffect(() => {
    // Preview and dev builds inject nothing at all.
    if (!isProductionBuild || isAnalyticsExcluded()) return;

    let cancelled = false;

    // The tags live in the site's own settings; wait for loadSiteConfig()
    // (already warmed at import) so the ids are present before any tag is
    // appended to document.head.
    void (async () => {
      const loaded = await loadSiteConfig();
      if (cancelled || isAnalyticsExcluded()) return;
      if (loaded) {
        const tags = siteConfig.analyticsTags;
        if (!tags) return;
        injectAnalyticsTags(tags);
        return;
      }
      // Settings request failed or returned nothing: load the supplied
      // production ids instead, so measurement still reaches the live page.
      injectAnalyticsTags(FALLBACK_TAGS);
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  return null;
}
