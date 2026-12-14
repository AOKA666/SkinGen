import { useEffect } from "react";
import { siteConfig } from "../lib/site-config";

// Client component (Vite SPA: no server-component boundary). Renders nothing;
// on production builds only it reads siteConfig.analyticsTags and appends the
// owner's analytics tags to document.head via document.createElement("script").
// Preview builds (`npm run build`, SITE_URL empty) and the dev server load no
// analytics.

type GtagFn = (...args: unknown[]) => void;
type ClarityFn = ((...args: unknown[]) => void) & { q?: unknown[] };

// The app tsconfig has no vite/client types, so read import.meta.env through a
// defensive cast instead of requiring them.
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

function appendAnalyticsScript(src: string) {
  const script = document.createElement("script");
  script.src = src;
  script.async = true;
  document.head.appendChild(script);
}

export default function AnalyticsTags() {
  useEffect(() => {
    if (!isProductionBuild || injected) return;
    injected = true;

    const { ga4, clarity } = siteConfig.analyticsTags;

    if (ga4) {
      const w = window as typeof window & {
        dataLayer?: unknown[];
        gtag?: GtagFn;
      };
      w.dataLayer = w.dataLayer || [];
      const gtag: GtagFn = function () {
        w.dataLayer?.push(arguments);
      };
      w.gtag = gtag;
      gtag("js", new Date());
      gtag("config", ga4);
      appendAnalyticsScript(`https://www.googletagmanager.com/gtag/js?id=${ga4}`);
    }

    if (clarity) {
      const w = window as typeof window & { clarity?: ClarityFn };
      if (!w.clarity) {
        const clarityQueue: ClarityFn = function () {
          if (!clarityQueue.q) clarityQueue.q = [];
          clarityQueue.q.push(arguments);
        };
        w.clarity = clarityQueue;
      }
      appendAnalyticsScript(`https://www.clarity.ms/tag/${clarity}`);
    }
  }, []);

  return null;
}
