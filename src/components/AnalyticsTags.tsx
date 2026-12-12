import { useEffect } from "react";
import siteConfig from "../../lib/site-config.json";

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

export function AnalyticsTags() {
  useEffect(() => {
    if (import.meta.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;

    const tags = (siteConfig.siteConfig?.analyticsTags ?? {}) as AnalyticsTags;

    if (tags.ga4) {
      const ga4 = tags.ga4;
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () {
        window.dataLayer.push(arguments);
      };
      window.gtag("js", new Date());
      window.gtag("config", ga4);
      appendScript(`https://www.googletagmanager.com/gtag/js?id=${ga4}`);
    }

    if (tags.clarity) {
      const clarity = tags.clarity;
      window.clarity =
        window.clarity ||
        function () {
          (window.clarity.q = window.clarity.q || []).push(arguments);
        };
      appendScript(`https://www.clarity.ms/tag/${clarity}`);
    }

    if (tags.gtm) {
      const gtm = tags.gtm;
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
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
