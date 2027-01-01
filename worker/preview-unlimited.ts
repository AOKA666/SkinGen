export function unlimitedGenerationEmails(env: { SITE_URL?: string; PRODUCTION_UNLIMITED_GEN_EMAILS?: string; PREVIEW_UNLIMITED_GEN_EMAILS?: string }): string | undefined {
  return env.SITE_URL === "https://skingenerator.site"
    ? env.PRODUCTION_UNLIMITED_GEN_EMAILS
    : env.PREVIEW_UNLIMITED_GEN_EMAILS;
}

/**
 * Preview-only successful-generation allowlist.
 * The allowlisted address(es) must come from the Worker secret/env
 * PREVIEW_UNLIMITED_GEN_EMAILS (default empty). Never bake an address
 * into this file or the frontend bundle.
 */
export const PREVIEW_UNLIMITED_GEN_EMAILS_ENV = "PREVIEW_UNLIMITED_GEN_EMAILS";

export function previewUnlimitedEmailList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[,;\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.includes("@"));
}

/**
 * Match a full email from D1 users.email, case-insensitively.
 * Never match a public email_hint.
 */
export function emailMatchesPreviewUnlimitedAllowlist(
  raw: string | null | undefined,
  email: string | null | undefined,
): boolean {
  if (!email || !email.includes("@")) return false;
  const needle = email.trim().toLowerCase();
  if (!needle) return false;
  return previewUnlimitedEmailList(raw).includes(needle);
}

/** Successful-generation remaining shown in session / UI. */
export function sessionGenRemaining(limit: number, used: number, unlimitedGen: boolean): number {
  if (unlimitedGen) return Math.max(limit, 1);
  return Math.max(0, limit - used);
}

/** True when ANALYTICS_EXCLUDED_EMAILS contains at least one valid email entry. */
export function hasAnalyticsExcludedEmails(env: { ANALYTICS_EXCLUDED_EMAILS?: string }): boolean {
  return previewUnlimitedEmailList(env.ANALYTICS_EXCLUDED_EMAILS).length > 0;
}

/**
 * Match a full email from D1 users.email against ANALYTICS_EXCLUDED_EMAILS,
 * case-insensitively. Never match a public email_hint.
 */
export function isAnalyticsExcludedEmail(
  env: { ANALYTICS_EXCLUDED_EMAILS?: string },
  email: string | null | undefined,
): boolean {
  return emailMatchesPreviewUnlimitedAllowlist(env.ANALYTICS_EXCLUDED_EMAILS, email);
}
