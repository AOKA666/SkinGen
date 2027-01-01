import { CONCURRENT_LIMIT_MESSAGE, type Entitlement, type Job, type SessionResponse, type SubjectType } from "../contracts/types";
import { STUB_LABEL } from "../contracts/types";
import {
  isAnalyticsExcludedEmail,
  unlimitedGenerationEmails,
  emailMatchesPreviewUnlimitedAllowlist,
  sessionGenRemaining,
} from "./preview-unlimited";
import { backendMode, cookieName, flag, num, type Env } from "./types";
import { previewTestCheckoutOpen, waffoEnvMode } from "./payments";

export { STUB_LABEL };

export { CONCURRENT_LIMIT_MESSAGE };

export function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(data), { ...init, headers });
}

export function apiError(status: number, code: string, message: string, details?: Record<string, unknown>): Response {
  return json({ ok: false, error: { code, message, details } }, { status });
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function ipHash(env: Env, request: Request): Promise<string> {
  const ip =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "0.0.0.0";
  const salt = env.APP_IP_HASH_SALT || "skingen-preview-ip-salt-unset";
  return sha256Hex(`${salt}:${ip}`);
}

export function cookieValue(request: Request, name: string): string | null {
  const raw = request.headers.get("cookie") || "";
  const parts = raw.split(/;\s*/);
  for (const p of parts) {
    const eq = p.indexOf("=");
    if (eq === -1) continue;
    if (p.slice(0, eq) === name) return decodeURIComponent(p.slice(eq + 1));
  }
  return null;
}

export function calendarMonthUtc(now = new Date()): { start: string; end: string } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { start: start.toISOString(), end: end.toISOString() };
}

export interface SubjectCtx {
  subjectId: string;
  subjectType: SubjectType;
  isNew: boolean;
  setCookie: string | string[] | null;
  displayName?: string | null;
  emailHint?: string | null;
  /** Full email from D1 users.email. Server-only; never put in session payloads. */
  email?: string | null;
  authProvider?: "google" | null;
}

export function isUnlimitedGenSubject(env: Env, subject: SubjectCtx): boolean {
  return subject.subjectType === "user" && emailMatchesPreviewUnlimitedAllowlist(unlimitedGenerationEmails(env), subject.email);
}

export function readGuest(env: Env, request: Request): SubjectCtx {
  const name = cookieName(env, "guest");
  const existing = cookieValue(request, name);
  if (existing && /^[a-zA-Z0-9_-]{8,80}$/.test(existing)) {
    return { subjectId: existing, subjectType: "guest", isNew: false, setCookie: null };
  }
  const subjectId = crypto.randomUUID();
  // 40 days covers a calendar month plus buffer. TTL is [待确认].
  const maxAge = 40 * 24 * 60 * 60;
  const cookie = `${name}=${encodeURIComponent(subjectId)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
  return { subjectId, subjectType: "guest", isNew: true, setCookie: cookie };
}

export function withCookies(res: Response, setCookie: string | string[] | null): Response {
  const cookies = !setCookie ? [] : Array.isArray(setCookie) ? setCookie : [setCookie];
  if (!cookies.length) return res;
  const headers = new Headers(res.headers);
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export async function ensureSubject(env: Env, ctx: SubjectCtx, ip: string, nowIso: string): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO subjects (subject_id, subject_type, created_at, ip_hash)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(subject_id) DO UPDATE SET ip_hash = excluded.ip_hash`,
  )
    .bind(ctx.subjectId, ctx.subjectType, nowIso, ip)
    .run();

  const period = calendarMonthUtc();
  const limit = num(env, "FREE_GEN_SUCCESS_LIMIT", 1);
  await env.DB.prepare(
    `INSERT INTO entitlements (
       subject_id, plan_code, plan_status, period_start, period_end,
       gen_success_limit, gen_success_used, export_jobs_today_used, export_day,
       watermark_on_skin_file, updated_at
     ) VALUES (?, 'free_guest', 'none', ?, ?, ?, 0, 0, NULL, 0, ?)
     ON CONFLICT(subject_id) DO NOTHING`,
  )
    .bind(ctx.subjectId, period.start, period.end, limit, nowIso)
    .run();

  // Roll the calendar month if needed.
  const row = await env.DB.prepare(`SELECT period_end FROM entitlements WHERE subject_id = ?`)
    .bind(ctx.subjectId)
    .first<{ period_end: string }>();
  if (row && new Date(row.period_end).getTime() <= Date.now()) {
    await env.DB.prepare(
      `UPDATE entitlements SET period_start = ?, period_end = ?, gen_success_used = 0,
       export_jobs_today_used = 0, export_day = NULL, gen_success_limit = ?, updated_at = ?
       WHERE subject_id = ?`,
    )
      .bind(period.start, period.end, limit, nowIso, ctx.subjectId)
      .run();
  }
}

/** True when this signed-in user has NOT yet claimed their one-time free AI Refine try. */
export async function hasFreeRefineTrial(env: Env, userId: string): Promise<boolean> {
  try {
    const row = await env.DB.prepare(
      "SELECT 1 FROM emerald_ledger WHERE idempotency_key = ? LIMIT 1",
    )
      .bind(`refine_trial:${userId}`)
      .first();
    return !row;
  } catch {
    return false;
  }
}

export async function loadEntitlementForSubject(env: Env, subject: SubjectCtx): Promise<Entitlement> {
  const entitlement = await loadEntitlement(env, subject.subjectId, { unlimitedGen: isUnlimitedGenSubject(env, subject) });
  if (subject.subjectType === "user") {
    const [gems, paid, refineFree] = await Promise.all([
      loadGemState(env, subject.subjectId),
      env.DB.prepare("SELECT 1 FROM emerald_orders WHERE user_id = ? AND status = 'paid' LIMIT 1")
        .bind(subject.subjectId).first(),
      hasFreeRefineTrial(env, subject.subjectId),
    ]);
    if (paid) entitlement.gen_jobs_per_hour_limit = num(env, "PAID_GEN_JOBS_PER_HOUR_LIMIT", 60);
    entitlement.gem_balance = gems ? gems.balance : null;
    entitlement.gem_grant_claimed = Boolean(gems?.grantClaimed);
    entitlement.refine_free_available = refineFree;
  }
  return entitlement;
}

/** Gem wallet snapshot for a signed-in user; null when no wallet row exists. */
export interface GemWalletState {
  balance: number;
  grantClaimed: boolean;
}

/**
 * Read the gem wallet. Gems and Emeralds are one balance (emerald_wallets);
 * sign_in_grant_claimed marks the one-time sign-in grant
 * (migrations/0012_user_gems.sql). Fails soft to null so a not-yet-applied
 * migration degrades to "no wallet" instead of failing the request.
 */
export async function loadGemState(env: Env, userId: string): Promise<GemWalletState | null> {
  try {
    const row = await env.DB.prepare(
      `SELECT balance, sign_in_grant_claimed FROM emerald_wallets WHERE user_id = ?`,
    )
      .bind(userId)
      .first<{ balance: number; sign_in_grant_claimed: number }>();
    if (!row) return null;
    return { balance: row.balance, grantClaimed: row.sign_in_grant_claimed === 1 };
  } catch {
    try {
      const fallback = await env.DB.prepare(
        `SELECT balance FROM emerald_wallets WHERE user_id = ?`,
      )
        .bind(userId)
        .first<{ balance: number }>();
      if (!fallback) return null;
      return { balance: fallback.balance, grantClaimed: false };
    } catch {
      return null;
    }
  }
}

/** Gems charged for one custom generation (x-pending custom_gem_cost: [待确认]). */
export const CUSTOM_GENERATE_GEM_COST = 1;

export const INSUFFICIENT_GEMS_MESSAGE =
  "You need a gem to generate a custom skin. Sign in for your free gem or top up on the pricing page.";

/**
 * One-gem debit for a custom generate, as a statement for env.DB.batch().
 * Batch it with the job INSERT so the wallet CHECK (balance >= 0) fails the
 * whole transaction when a concurrent spend empties the wallet — the job
 * rolls back with the debit, so a gem is always charged exactly on job
 * creation and a broke wallet can never create a free custom job.
 */
export function spendGemStatement(env: Env, userId: string, nowIso: string) {
  return env.DB.prepare(
    `UPDATE emerald_wallets SET balance = balance - ?, updated_at = ? WHERE user_id = ?`,
  ).bind(CUSTOM_GENERATE_GEM_COST, nowIso, userId);
}

export async function loadEntitlement(
  env: Env,
  subjectId: string,
  opts?: { unlimitedGen?: boolean },
): Promise<Entitlement> {
  const row = await env.DB.prepare(
    `SELECT plan_code, plan_status, period_start, period_end, gen_success_limit,
            gen_success_used, export_jobs_today_used, export_day, watermark_on_skin_file
     FROM entitlements WHERE subject_id = ?`,
  )
    .bind(subjectId)
    .first<{
      plan_code: Entitlement["plan_code"];
      plan_status: Entitlement["plan_status"];
      period_start: string;
      period_end: string;
      gen_success_limit: number;
      gen_success_used: number;
      export_jobs_today_used: number;
      export_day: string | null;
      watermark_on_skin_file: number;
    }>();

  const limit = num(env, "FREE_GEN_SUCCESS_LIMIT", 1);
  const used = row?.gen_success_used ?? 0;
  const today = new Date().toISOString().slice(0, 10);
  const exportUsed = row && row.export_day === today ? row.export_jobs_today_used : 0;
  const unlimitedGen = Boolean(opts?.unlimitedGen);

  // Payments closed: never report an active Pro plan.
  const planStatus = "none" as const;
  const planCode = "free_guest" as const;

  return {
    plan_code: planCode,
    plan_status: planStatus,
    period_start: row?.period_start ?? calendarMonthUtc().start,
    period_end: row?.period_end ?? calendarMonthUtc().end,
    gen_success_limit: limit,
    gen_success_limit_pending: false,
    gen_success_used: used,
    gen_remaining: sessionGenRemaining(limit, used, unlimitedGen),
    gen_unlimited: unlimitedGen,
    max_concurrent_jobs: num(env, "MAX_CONCURRENT_JOBS", 1),
    max_upload_bytes: num(env, "MAX_UPLOAD_BYTES", 8388608),
    max_upload_bytes_pending: true,
    gen_jobs_per_hour_limit: num(env, "GEN_JOBS_PER_HOUR_LIMIT", 2),
    export_jobs_per_day_limit: num(env, "EXPORT_JOBS_PER_DAY_LIMIT", 20),
    export_jobs_today_used: exportUsed,
    mcpack_export_enabled: true,
    watermark_on_skin_file: false,
    cloud_save_enabled: false,
    payments_closed: !previewTestCheckoutOpen(env),
    remix_consumes_quota: flag(env, "REMIX_CONSUMES_QUOTA", true),
    remix_consumes_quota_pending: true,
  };
}

export function sessionPayload(
  env: Env,
  subject: SubjectCtx,
  entitlement: Entitlement,
  currentGenerate: Job | null = null,
  emeraldBalance: number | null = null,
): SessionResponse {
  const signedIn = subject.subjectType === "user";
  const checkoutOpen = previewTestCheckoutOpen(env);
  const envMode = waffoEnvMode(env);
  const payments: SessionResponse["payments"] = checkoutOpen
    ? envMode === "prod"
      ? { status: "open", provider: "waffo_pancake", mode: "prod" }
      : { status: "test_open", provider: "waffo_pancake", mode: "test" }
    : { status: "closed", provider: null, mode: null };
  return {
    ok: true,
    backend: backendMode(env),
    payments,
    subject: {
      subject_type: subject.subjectType,
      subject_id: subject.subjectId,
      auth_provider: signedIn ? subject.authProvider || "google" : null,
      display_name: signedIn ? subject.displayName || null : null,
      email_hint: signedIn ? subject.emailHint || null : null,
    },
    entitlement,
    emerald_balance: signedIn ? emeraldBalance : null,
    gem_balance: entitlement.gem_balance ?? null,
    analytics: {
      ga4_configured: Boolean(env.GA4_MEASUREMENT_ID && env.GA4_MEASUREMENT_ID.trim()),
      ...(isAnalyticsExcludedEmail(env, subject.email) ? { excluded: true } : {}),
    },
    turnstile: { configured: Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SITE_KEY.trim()) },
    current_generate: currentGenerate,
  };
}

export async function countRecent(env: Env, ip: string, kind: string, sinceIso: string): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM rate_events WHERE ip_hash = ? AND kind = ? AND created_at >= ?`,
  )
    .bind(ip, kind, sinceIso)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function recordRate(env: Env, ip: string, subjectId: string, kind: string, nowIso: string): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO rate_events (ip_hash, subject_id, kind, created_at) VALUES (?, ?, ?, ?)`,
  )
    .bind(ip, subjectId, kind, nowIso)
    .run();
}

export async function ipUsedThisPeriod(env: Env, ip: string, periodStart: string): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT gen_success_used FROM ip_quota WHERE ip_hash = ? AND period_start = ?`,
  )
    .bind(ip, periodStart)
    .first<{ gen_success_used: number }>();
  return row?.gen_success_used ?? 0;
}

export async function chargeSuccess(env: Env, subjectId: string, ip: string, periodStart: string, nowIso: string): Promise<void> {
  await env.DB.prepare(
    `UPDATE entitlements SET gen_success_used = gen_success_used + 1, updated_at = ? WHERE subject_id = ?`,
  )
    .bind(nowIso, subjectId)
    .run();
  await env.DB.prepare(
    `INSERT INTO ip_quota (ip_hash, period_start, gen_success_used) VALUES (?, ?, 1)
     ON CONFLICT(ip_hash, period_start) DO UPDATE SET gen_success_used = gen_success_used + 1`,
  )
    .bind(ip, periodStart)
    .run();
}

/** Reverse one successful generation charge (subject + IP period). Floor at 0. */
export async function refundSuccess(env: Env, subjectId: string, ip: string, periodStart: string, nowIso: string): Promise<void> {
  await env.DB.prepare(
    `UPDATE entitlements SET gen_success_used = CASE WHEN gen_success_used > 0 THEN gen_success_used - 1 ELSE 0 END, updated_at = ? WHERE subject_id = ?`,
  )
    .bind(nowIso, subjectId)
    .run();
  await env.DB.prepare(
    `UPDATE ip_quota SET gen_success_used = CASE WHEN gen_success_used > 0 THEN gen_success_used - 1 ELSE 0 END
     WHERE ip_hash = ? AND period_start = ?`,
  )
    .bind(ip, periodStart)
    .run();
}

export async function bumpExportCount(env: Env, subjectId: string, nowIso: string): Promise<void> {
  const today = nowIso.slice(0, 10);
  const row = await env.DB.prepare(`SELECT export_day, export_jobs_today_used FROM entitlements WHERE subject_id = ?`)
    .bind(subjectId)
    .first<{ export_day: string | null; export_jobs_today_used: number }>();
  if (!row || row.export_day !== today) {
    await env.DB.prepare(
      `UPDATE entitlements SET export_day = ?, export_jobs_today_used = 1, updated_at = ? WHERE subject_id = ?`,
    )
      .bind(today, nowIso, subjectId)
      .run();
  } else {
    await env.DB.prepare(
      `UPDATE entitlements SET export_jobs_today_used = export_jobs_today_used + 1, updated_at = ? WHERE subject_id = ?`,
    )
      .bind(nowIso, subjectId)
      .run();
  }
}
