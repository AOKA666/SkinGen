import { useEffect } from "react";
import siteConfigJson from "../../lib/site-config.json";

type AnalyticsTags = {
  ga4?: string;
  clarity?: string;
  gtm?: string;
  cloudflare?: string;
  plausible?: {
    src?: string;
    domain?: string;
  };
};

type AnalyticsWindow = {
  dataLayer: unknown[];
  gtag: (...args: unknown[]) => void;
  clarity: ((...args: unknown[]) => void) & { q?: unknown[] };
};

function appendScript(src: string, attributes: Record<string, string> = {}): void {
  const script = document.createElement("script");
  script.src = src;
  script.async = true;
  script.defer = true;
  for (const [name, value] of Object.entries(attributes)) {
    script.setAttribute(name, value);
  }
  document.head.appendChild(script);
}

/**
 * Production build only: never on dev servers or preview deploys. Vite's PROD
 * flag rules out `vite dev`; the release build (build:production) injects the
 * public production origin (VITE_SITE_URL), and the platform may additionally
 * inject NEXT_PUBLIC_BUILD_ENV=production. Plain `npm run build` (preview)
 * leaves both unset, so no analytics tags load there.
 */
function isProductionBuild(): boolean {
  const env = import.meta.env as unknown as Record<string, string | boolean | undefined>;
  if (env.PROD !== true) return false;
  const buildEnv = env.NEXT_PUBLIC_BUILD_ENV;
  if (typeof buildEnv === "string" && buildEnv !== "") {
    return buildEnv === "production";
  }
  return typeof env.VITE_SITE_URL === "string" && env.VITE_SITE_URL !== "";
}

export function AnalyticsTags() {
  useEffect(() => {
    if (!isProductionBuild()) return;

    const siteConfig = siteConfigJson as { siteConfig?: { analyticsTags?: AnalyticsTags } };
    const tags = siteConfig.siteConfig?.analyticsTags ?? {};

    const analyticsWindow = window as unknown as AnalyticsWindow;

    if (tags.ga4) {
      const ga4 = tags.ga4;
      analyticsWindow.dataLayer = analyticsWindow.dataLayer || [];
      analyticsWindow.gtag = function () {
        analyticsWindow.dataLayer.push(arguments);
      };
      analyticsWindow.gtag("js", new Date());
      analyticsWindow.gtag("config", ga4);
      appendScript(`https://www.googletagmanager.com/gtag/js?id=${ga4}`);
    }

    if (tags.clarity) {
      const clarity = tags.clarity;
      analyticsWindow.clarity =
        analyticsWindow.clarity ||
        function () {
          const clarity = analyticsWindow.clarity;
          if (!clarity) return;
          (clarity.q = clarity.q || []).push(arguments);
        };
      appendScript(`https://www.clarity.ms/tag/${clarity}`);
    }

    if (tags.gtm) {
      const gtm = tags.gtm;
      analyticsWindow.dataLayer = analyticsWindow.dataLayer || [];
      analyticsWindow.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      appendScript(`https://www.googletagmanager.com/gtm.js?id=${gtm}`);
    }

    if (tags.cloudflare) {
      appendScript("https://static.cloudflareinsights.com/beacon.min.js", {
        "data-cf-beacon": JSON.stringify({ token: tags.cloudflare }),
      });
    }

    if (tags.plausible?.src) {
      appendScript(tags.plausible.src, {
        "data-domain": tags.plausible.domain ?? "",
      });
    }
  }, []);

  return null;
}
