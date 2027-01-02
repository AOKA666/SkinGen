import { ALWAYS_NOINDEX_EVEN_LATER, CANDIDATE_INDEXABLE_AFTER_DOMAIN, isKnownPage, LEGAL_ALIASES_308, normalizePath } from "../shared/routes";
import sitemapDates from "../shared/sitemap-dates.json";
import {
  absoluteUrl,
  confirmedProductionOrigin,
  hostnameFromRequest,
  isOfficialPublicHost,
} from "../shared/site-origin";
import { handleApi } from "./api";
import {
  handleSiteEventPost,
  reportCheckoutFailedFromResponse,
  reportCheckoutStartedFromResponse,
} from "./analytics-events";
import { readSignedInUser } from "./auth";
import { hasAnalyticsExcludedEmails, isAnalyticsExcludedEmail } from "./preview-unlimited";
import { cookieValue } from "./session";
import { injectShareMetaIntoHtml, loadShareOgMeta } from "./share";
import { cookieName, isPreview, type Env } from "./types";
import { bindJpegDecWasm } from "./jpeg-decode";
import { bindWebpDecWasm } from "./webp-decode";
import jpegDecWasm from "./vendor/mozjpeg_dec.wasm";
import webpDecWasm from "./vendor/webp_dec.wasm";

bindJpegDecWasm(jpegDecWasm);
bindWebpDecWasm(webpDecWasm);

const SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "SAMEORIGIN",
};

function productionOrigin(env: Env): string | null {
  return confirmedProductionOrigin(env.SITE_URL);
}

// Production-only CSP for the owner analytics. The ids live in the site's D1
// settings (migrations/0010_analytics_tags.sql, served by GET /api/_site/config);
// these are only the hosts those tags load from and report to. The permissive
// keywords ('self', inline/eval/wasm, blob:) keep every existing page behavior
// (bundled and inline scripts, WASM image codecs, blob workers) working.
// Preview (empty SITE_URL) gets no CSP at all, so preview is unchanged.
const ANALYTICS_SCRIPT_SOURCES = [
  "'self'",
  "'unsafe-inline'",
  "'unsafe-eval'",
  "'wasm-unsafe-eval'",
  "blob:",
  "https://www.googletagmanager.com",
  "https://www.clarity.ms",
  "https://*.clarity.ms",
  "https://static.cloudflareinsights.com",
  "https://plausible.shipsolo.io",
].join(" ");

const ANALYTICS_CONNECT_SOURCES = [
  "'self'",
  "https://www.googletagmanager.com",
  "https://www.google-analytics.com",
  "https://*.google-analytics.com",
  "https://region1.google-analytics.com",
  "https://analytics.google.com",
  "https://www.clarity.ms",
  "https://*.clarity.ms",
  "https://c.bing.com",
  "https://plausible.shipsolo.io",
  "https://static.cloudflareinsights.com",
  "https://cloudflareinsights.com",
].join(" ");

const ANALYTICS_IMAGE_SOURCES = [
  "'self'",
  "data:",
  "blob:",
  "https://www.google-analytics.com",
  "https://*.google-analytics.com",
  "https://region1.google-analytics.com",
  "https://plausible.shipsolo.io/api/event",
  "https://cloudflareinsights.com",
].join(" ");

function analyticsCsp(): string {
  return `script-src ${ANALYTICS_SCRIPT_SOURCES}; connect-src ${ANALYTICS_CONNECT_SOURCES}; img-src ${ANALYTICS_IMAGE_SOURCES}`;
}

async function isAnalyticsExcludedRequest(request: Request, env: Env): Promise<boolean> {
  if (!hasAnalyticsExcludedEmails(env)) return false;
  if (!cookieValue(request, cookieName(env, "session"))) return false;
  try {
    const user = await readSignedInUser(env, request);
    return isAnalyticsExcludedEmail(env, user?.email);
  } catch {
    return false;
  }
}

function htmlShouldNoindex(env: Env, path: string, status: number, host: string): boolean {
  if (status === 404 || path === "/404") return true;
  if ((ALWAYS_NOINDEX_EVEN_LATER as readonly string[]).includes(path)) return true;
  if (path === "/editor") return true;
  if (!productionOrigin(env)) return true;
  // Even when SITE_URL is set, non-official hosts (including *.workers.dev) stay noindex.
  if (!isOfficialPublicHost(host)) return true;
  return !(CANDIDATE_INDEXABLE_AFTER_DOMAIN as readonly string[]).includes(path);
}

function applyCommonHeaders(res: Response, env: Env, noindex: boolean): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(k)) headers.set(k, v);
  }
  // Owner analytics are loaded on production builds only; the CSP follows.
  if (productionOrigin(env) && !headers.has("content-security-policy")) {
    headers.set("content-security-policy", analyticsCsp());
  }
  if (isPreview(env)) {
    headers.set("x-robots-tag", "noindex, nofollow");
  } else if (noindex && !headers.has("x-robots-tag")) {
    headers.set("x-robots-tag", "noindex, nofollow");
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

function robotsTxt(env: Env): Response {
  const origin = productionOrigin(env);
  if (!origin) {
    const body = ["User-agent: *", "Disallow: /", ""].join("\n");
    return new Response(body, {
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
        "x-robots-tag": "noindex, nofollow",
      },
    });
  }
  const body = [
    "# SkinGen robots.txt — search and AI crawlers are welcome on public pages.",
    "User-agent: *",
    "Allow: /",
    "Disallow: /login",
    "Disallow: /account",
    "Disallow: /refund",
    "Disallow: /editor",
    `Sitemap: ${origin}/sitemap.xml`,
    "",
  ].join("\n");
  return new Response(body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=300",
    },
  });
}

function sitemapXml(env: Env): Response {
  const origin = productionOrigin(env);
  const dates = sitemapDates as Record<string, string>;
  const urls = origin
    ? (CANDIDATE_INDEXABLE_AFTER_DOMAIN as readonly string[])
        .map((path) => {
          const lastmod = dates[path];
          return `  <url><loc>${absoluteUrl(origin, path)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}</url>`;
        })
        .join("\n")
    : "";
  const comment = origin
    ? ""
    : "  <!-- Preview environment: this sitemap is not advertised to crawlers. -->\n";
  const inner = urls ? `\n${urls}\n` : `\n${comment}`;
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${inner}</urlset>
`;
  return new Response(body, {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": origin ? "public, max-age=300" : "no-store",
      ...(origin ? {} : { "x-robots-tag": "noindex, nofollow" }),
    },
  });
}

async function asset(env: Env, request: Request, path: string, status = 200): Promise<Response> {
  const url = new URL(request.url);
  url.pathname = path;
  const res = await env.ASSETS.fetch(new Request(url.toString(), { method: "GET", headers: request.headers }));
  if (status === 200) return res;
  return new Response(res.body, { status, headers: res.headers });
}

async function pageAsset(env: Env, request: Request, pathname: string, status = 200): Promise<Response> {
  const file = pathname === "/" ? "/index.html" : `${pathname}/index.html`;
  const res = await asset(env, request, file, status);
  if (res.status === 404 && pathname !== "/") {
    const index = await asset(env, request, "/index.html", status);
    return index;
  }
  return res;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = normalizePath(url.pathname);
    const host = hostnameFromRequest(request);

    if (request.method === "OPTIONS") {
      return applyCommonHeaders(new Response(null, { status: 204 }), env, true);
    }

    const prodOrigin = productionOrigin(env);
    if (prodOrigin) {
      const officialHost = new URL(prodOrigin).hostname.toLowerCase();
      if (host.toLowerCase() === `www.${officialHost}`) {
        const dest = new URL(url.pathname + url.search, prodOrigin);
        return applyCommonHeaders(Response.redirect(dest.toString(), 301), env, false);
      }
    }

    const alias = LEGAL_ALIASES_308[path] || LEGAL_ALIASES_308[url.pathname];
    if (alias) {
      const loc = new URL(alias, url.origin);
      loc.search = url.search;
      return applyCommonHeaders(Response.redirect(loc.toString(), 308), env, true);
    }

    if (path === "/robots.txt") {
      const preview = isPreview(env);
      return applyCommonHeaders(robotsTxt(env), env, preview);
    }
    if (path === "/sitemap.xml") {
      const preview = isPreview(env);
      return applyCommonHeaders(sitemapXml(env), env, preview);
    }
    if (path === "/llms.txt") {
      const preview = isPreview(env);
      const res = await env.ASSETS.fetch(request);
      const headers = new Headers(res.headers);
      headers.set("content-type", "text/plain; charset=utf-8");
      headers.set("cache-control", preview ? "no-store" : "public, max-age=300");
      return applyCommonHeaders(new Response(res.body, { status: res.status, headers }), env, preview);
    }

    if (path.startsWith("/api/")) {
      const isCheckoutPost = path === "/api/payments/checkout" && request.method === "POST";
      let checkoutReqClone: Request | undefined;
      if (isCheckoutPost) {
        try {
          if (!request.bodyUsed) checkoutReqClone = request.clone();
        } catch {
          checkoutReqClone = undefined;
        }
      }
      try {
        let res: Response;
        if (path === "/api/_site/events" && request.method === "POST") {
          // Shipsite measurement kit endpoint: must answer (never 404). Rows
          // go to the site's own D1 DB binding, table shipsite_events
          // (migrations/0009_shipsite_events.sql). Excluded owner accounts
          // receive a normal 200 without storing a row.
          if (await isAnalyticsExcludedRequest(request, env)) {
            res = new Response(JSON.stringify({ ok: true, received: true }), {
              status: 200,
              headers: { "content-type": "application/json; charset=utf-8" },
            });
          } else {
            res = await handleSiteEventPost(request, env, ctx);
          }
        } else {
          res = await handleApi(request, env, url, ctx);
          if (isCheckoutPost) {
            const excluded = await isAnalyticsExcludedRequest(request, env);
            if (excluded) {
              void checkoutReqClone?.body?.cancel().catch(() => undefined);
            } else if (res.status === 200) {
              void checkoutReqClone?.body?.cancel().catch(() => undefined);
              // checkout_started: once the provider checkout actually exists.
              res = await reportCheckoutStartedFromResponse(request, env, ctx, res, path);
            } else {
              res = await reportCheckoutFailedFromResponse(request, env, ctx, res, path, checkoutReqClone);
            }
          }
        }
        return applyCommonHeaders(res, env, true);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Internal error";
        const errRes = new Response(JSON.stringify({ ok: false, error: { code: "internal_error", message } }), {
          status: 500,
          headers: { "content-type": "application/json; charset=utf-8" },
        });
        if (isCheckoutPost) {
          if (await isAnalyticsExcludedRequest(request, env)) {
            void checkoutReqClone?.body?.cancel().catch(() => undefined);
          } else {
            await reportCheckoutFailedFromResponse(request, env, ctx, errRes, path, checkoutReqClone);
          }
        }
        return applyCommonHeaders(errRes, env, true);
      }
    }

    if (
      path.startsWith("/assets/") ||
      path.startsWith("/assets") ||
      /\.(js|css|map|png|jpg|jpeg|webp|svg|ttf|woff2?|ico|txt|json)$/i.test(path)
    ) {
      const res = await env.ASSETS.fetch(request);
      const publicImage =
        res.ok &&
        /^\/assets\/(illustrations|skins|examples|anime|tools|roblox|demo|logo)\/.+\.(png|jpe?g|webp)$/i.test(path);
      return applyCommonHeaders(res, env, !publicImage);
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return applyCommonHeaders(new Response("Method not allowed", { status: 405 }), env, true);
    }

    const shareRoute = path.match(/^\/s\/([A-Za-z0-9]{8,16})$/);
    if (shareRoute) {
      const shareId = shareRoute[1]!;
      const meta = await loadShareOgMeta(env, shareId);
      const baseRes = await asset(env, request, "/index.html", meta ? 200 : 404);
      const html = await baseRes.text();
      const origin = productionOrigin(env) || url.origin;
      const body = meta ? injectShareMetaIntoHtml(html, origin, meta) : html;
      const headers = new Headers(baseRes.headers);
      headers.set("content-type", "text/html; charset=utf-8");
      headers.set("cache-control", meta ? "public, max-age=60" : "no-store");
      headers.set("x-robots-tag", meta ? "noindex, follow" : "noindex, nofollow");
      return applyCommonHeaders(new Response(body, { status: meta ? 200 : 404, headers }), env, true);
    }

    if (isKnownPage(path) && url.pathname !== path && url.pathname.replace(/\/+$/, "") === path) {
      url.pathname = path;
      return applyCommonHeaders(Response.redirect(url.href, 308), env, isPreview(env));
    }

    if (isKnownPage(path)) {
      const res = await pageAsset(env, request, path, 200);
      const noindex = htmlShouldNoindex(env, path, 200, host);
      return applyCommonHeaders(res, env, noindex);
    }

    const notFound = await pageAsset(env, request, "/404", 404);
    if (notFound.status === 404 || notFound.ok === false) {
      const forced = await asset(env, request, "/404/index.html", 404);
      if (forced.status !== 404 && forced.body) {
        return applyCommonHeaders(new Response(forced.body, { status: 404, headers: forced.headers }), env, true);
      }
      if (forced.ok || forced.status === 404) {
        return applyCommonHeaders(new Response(forced.body, { status: 404, headers: forced.headers }), env, true);
      }
    }
    return applyCommonHeaders(new Response(notFound.body, { status: 404, headers: notFound.headers }), env, true);
  },
} satisfies ExportedHandler<Env>;
