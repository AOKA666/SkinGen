/**
 * Public route table.
 *
 * Preview / unbound environments are sitewide noindex, nofollow
 * (meta + X-Robots-Tag). Canonical and og:url are omitted because
 * the official domain is unconfirmed — do not invent a domain.
 *
 * Later, only after a confirmed official domain, the marketing pages
 * listed in CANDIDATE_INDEXABLE_AFTER_DOMAIN may become index,follow.
 * This preview keeps them noindex.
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
  "/how-to-apply",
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
  "/how-to-apply",
  "/faq",
  "/about",
  "/contact",
  "/privacy",
  "/terms",
  "/cookies",
  "/acceptable-use",
] as const;

/** Remain noindex even after a domain is confirmed (until facts change). */
export const ALWAYS_NOINDEX_EVEN_LATER = [
  "/pricing",
  "/refund", // until paid checkout exists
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
