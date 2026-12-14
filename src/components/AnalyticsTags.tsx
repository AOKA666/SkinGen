import { useEffect } from "react";
import { siteConfig } from "../lib/site-config";

// Vite SPA equivalent of a "use client" analytics component: it renders
// nothing; on production builds only (`npm run build:production`) it reads
// analyticsTags from the site's own settings (lib/site-config.json, loaded
// through ../lib/site-config) and appends each vendor present in the config
// to document.head with document.createElement("script"). Preview builds
// (`npm run build`, SITE_URL empty) and the dev server load no analytics, so
// nothing is injected outside production. Every id comes from the config, so
// a later id change needs no code change. No address is named here except the
// vendor loaders themselves; Plausible's src is read from the config.

type AnalyticsTagsConfig = {
  ga4?: string;
  gtm?: string;
  clarity?: string;
  cloudflare?: string;
  plausible?: { src?: string; domain?: string };
};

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

// Guard against double injection if the SPA root ever remounts.
let injected = false;

function appendAnalyticsScript(src: string, attrs?: Record<string, string>) {
  const script = document.createElement("script");
  script.src = src;
  script.async = true;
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

export default function AnalyticsTags() {
  useEffect(() => {
    if (!isProductionBuild || injected) return;
    injected = true;

    const tags = (siteConfig.analyticsTags ?? {}) as unknown as AnalyticsTagsConfig;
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
        `https://www.googletagmanager.com/gtag/js?id=${tags.ga4}`,
      );
    }

    // Google Tag Manager: the dataLayer gtm.start event, then the loader.
    if (tags.gtm) {
      dataLayerOf(w).push({ "gtm.start": Date.now(), event: "gtm.js" });
      appendAnalyticsScript(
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
      appendAnalyticsScript(`https://www.clarity.ms/tag/${tags.clarity}`);
    }

    // Cloudflare Web Analytics: beacon with the token as a data attribute.
    if (tags.cloudflare) {
      appendAnalyticsScript(
        "https://static.cloudflareinsights.com/beacon.min.js",
        { "data-cf-beacon": JSON.stringify({ token: tags.cloudflare }) },
      );
    }

    // Plausible: script src and data-domain come from the config, never here.
    if (tags.plausible?.src && tags.plausible?.domain) {
      appendAnalyticsScript(tags.plausible.src, {
        "data-domain": tags.plausible.domain,
      });
    }
  }, []);

  return null;
}
