/** In-site path used after Google login when `next` is missing or unsafe. */
export const DEFAULT_RETURN_TO = "/";

/**
 * Sanitize a post-login return path. Defaults to `/`. `/account` is not a
 * landing page (sign-out lives in the username menu), so it also returns `/`.
 */
export function safeReturnTo(raw: string | null | undefined): string {
  if (!raw) return DEFAULT_RETURN_TO;
  let value = raw.trim();
  try {
    value = decodeURIComponent(value);
  } catch {
    return DEFAULT_RETURN_TO;
  }
  if (!value.startsWith("/")) return DEFAULT_RETURN_TO;
  if (value.startsWith("//") || value.includes("://")) return DEFAULT_RETURN_TO;
  if (value.startsWith("/api/")) return DEFAULT_RETURN_TO;
  if (value.length > 200) return DEFAULT_RETURN_TO;
  const pathOnly = value.split("?")[0].split("#")[0];
  if (pathOnly === "/account") return DEFAULT_RETURN_TO;
  return value;
}
