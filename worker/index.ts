import { isKnownPage, LEGAL_ALIASES_308, normalizePath } from "../shared/routes";
import { handleApi } from "./api";
import { isPreview, type Env } from "./types";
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

function applyCommonHeaders(res: Response, env: Env, noindex: boolean): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(k)) headers.set(k, v);
  }
  // Preview / unbound: sitewide noindex, nofollow. Do not invent a canonical.
  if (noindex || isPreview(env)) {
    headers.set("x-robots-tag", "noindex, nofollow");
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

function robotsTxt(): Response {
  // Preview: disallow crawling. Do not advertise a sitemap.
  const body = ["User-agent: *", "Disallow: /", ""].join("\n");
  return new Response(body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}

function sitemapXml(): Response {
  // Implemented but not advertised in robots.txt while the official domain is unconfirmed.
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <!-- Preview environment: this sitemap is not advertised to crawlers. Official domain is unconfirmed. -->
</urlset>
`;
  return new Response(body, {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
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
    // Fall back to the SPA shell only if the prerendered file is missing.
    const index = await asset(env, request, "/index.html", status);
    return index;
  }
  return res;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = normalizePath(url.pathname);

    if (request.method === "OPTIONS") {
      return applyCommonHeaders(new Response(null, { status: 204 }), env, true);
    }

    // Legal aliases: HTTP 308 to canonical routes (not a second body, not client-only).
    const alias = LEGAL_ALIASES_308[path] || LEGAL_ALIASES_308[url.pathname];
    if (alias) {
      const loc = new URL(alias, url.origin);
      loc.search = url.search;
      return applyCommonHeaders(Response.redirect(loc.toString(), 308), env, true);
    }

    if (path === "/robots.txt") {
      return applyCommonHeaders(robotsTxt(), env, true);
    }
    if (path === "/sitemap.xml") {
      return applyCommonHeaders(sitemapXml(), env, true);
    }

    if (path.startsWith("/api/")) {
      try {
        const res = await handleApi(request, env, url, ctx);
        return applyCommonHeaders(res, env, true);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Internal error";
        return applyCommonHeaders(
          new Response(JSON.stringify({ ok: false, error: { code: "internal_error", message } }), {
            status: 500,
            headers: { "content-type": "application/json; charset=utf-8" },
          }),
          env,
          true,
        );
      }
    }

    // Static hashed assets, fonts, images.
    if (
      path.startsWith("/assets/") ||
      path.startsWith("/assets") ||
      /\.(js|css|map|png|jpg|jpeg|webp|svg|ttf|woff2?|ico|txt|json)$/i.test(path)
    ) {
      const res = await env.ASSETS.fetch(request);
      return applyCommonHeaders(res, env, true);
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return applyCommonHeaders(new Response("Method not allowed", { status: 405 }), env, true);
    }

    if (isKnownPage(path)) {
      const res = await pageAsset(env, request, path, 200);
      return applyCommonHeaders(res, env, true);
    }

    const notFound = await pageAsset(env, request, "/404", 404);
    if (notFound.status === 404 || notFound.ok === false) {
      // If /404/index.html exists it may come back 200 from ASSETS; force 404 status.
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
