import tools from "./tools.json";
/**
 * Public route table.
 *
 * Preview / unbound environments (empty SITE_URL) are sitewide noindex,
 * nofollow (meta + X-Robots-Tag). Canonical and og:url are omitted until
 * SITE_URL is a confirmed official origin.
 *
 * When SITE_URL is set to the official domain, marketing pages listed in
 * CANDIDATE_INDEXABLE_AFTER_DOMAIN may become index,follow.
 *
 * /editor index/canonical is [待确认] — treat conservatively
 * (noindex, no invented canonical).
 */

export const LEGAL_ALIASES_308: Record<string, string> = {
  "/cookie": "/cookies",
  "/cookie-policy": "/cookies",
  "/cookies-policy": "/cookies",
  "/privacy-policy": "/privacy",
  "/privacy.html": "/privacy",
  "/terms-of-service": "/terms",
  "/terms-of-use": "/terms",
  "/tos": "/terms",
  "/terms.html": "/terms",
  "/acceptable-use-policy": "/acceptable-use",
  "/aup": "/acceptable-use",
  "/refunds": "/refund",
  "/refund-policy": "/refund",
};

export const PAGE_ROUTES = [
  "/",
  ...tools.map(tool => tool.path),
  "/how-to-apply",
  "/image-to-minecraft-skin",
  "/blog/chatgpt-image-to-minecraft-skin-png",
  "/faq",
  "/about",
  "/contact",
  "/privacy",
  "/terms",
  "/cookies",
  "/acceptable-use",
  "/pricing",
  "/refund",
  "/login",
  "/account",
  "/editor",
] as const;

/** Candidate indexable later, after a confirmed official domain only. */
export const CANDIDATE_INDEXABLE_AFTER_DOMAIN = [
  "/",
  ...tools.map(tool => tool.path),
  "/how-to-apply",
  "/image-to-minecraft-skin",
  "/blog/chatgpt-image-to-minecraft-skin-png",
  "/faq",
  "/about",
  "/contact",
  "/privacy",
  "/terms",
  "/cookies",
  "/acceptable-use",
  "/pricing",
] as const;

/** Remain noindex even after a domain is confirmed (until facts change). */
export const ALWAYS_NOINDEX_EVEN_LATER = [
  "/refund", // until a real refund flow is ready
  "/login",
  "/account",
] as const;

/** [待确认] — conservative noindex, no invented canonical. */
export const EDITOR_INDEX_PENDING = true;

export function normalizePath(pathname: string): string {
  if (!pathname) return "/";
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    /* keep raw */
  }
  if (pathname === "/") return "/";
  const noSlash = pathname.replace(/\/+$/, "");
  return noSlash || "/";
}

export function isKnownPage(pathname: string): boolean {
  return (PAGE_ROUTES as readonly string[]).includes(normalizePath(pathname));
}
