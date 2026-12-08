/**
 * Confirmed production origin rules, shared by the Worker and prerender.
 * Never emit https://[DOMAIN], preview hosts, or localhost as canonical.
 */

const PLACEHOLDER_RE = /\[DOMAIN\]/i;

export const OFFICIAL_PRODUCTION_ORIGIN = "https://skingenerator.site";
export const OFFICIAL_APEX_HOST = "skingenerator.site";
export const OFFICIAL_WWW_HOST = "www.skingenerator.site";
export const PUBLIC_CONTACT_EMAIL = "hello@skingenerator.site";

export function normalizeOrigin(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().replace(/\/+$/, "");
  return trimmed || null;
}

export function hostnameOf(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return "";
  let host = trimmed;
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    if (end !== -1) host = host.slice(0, end + 1);
  } else {
    host = host.split(":")[0] ?? host;
  }
  return host.replace(/\.$/, "");
}

export function isOfficialPublicHost(raw: unknown): boolean {
  const host = hostnameOf(raw);
  return host === OFFICIAL_APEX_HOST || host === OFFICIAL_WWW_HOST;
}

export function hostnameFromRequest(request: Request): string {
  const header = request.headers.get("host") ?? "";
  if (header) return hostnameOf(header);
  try {
    return hostnameOf(new URL(request.url).hostname);
  } catch {
    return "";
  }
}

export function confirmedProductionOrigin(raw: unknown): string | null {
  const origin = normalizeOrigin(raw);
  if (!origin) return null;
  if (PLACEHOLDER_RE.test(origin)) return null;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (url.pathname && url.pathname !== "/") return null;
  if (url.search || url.hash) return null;
  const host = url.hostname.toLowerCase();
  if (!host) return null;
  if (host === "workers.dev" || host.endsWith(".workers.dev")) return null;
  if (host === "pages.dev" || host.endsWith(".pages.dev")) return null;
  if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]") return null;
  return origin;
}

export function absoluteUrl(origin: string, path: string): string {
  if (path === "/") return `${origin}/`;
  return `${origin}${path.startsWith("/") ? path : `/${path}`}`;
}
