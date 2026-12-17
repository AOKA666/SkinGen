import { calendarMonthUtc } from "./session";
import { type Env } from "./types";

/**
 * Guest quota + daily AI cost guardrails (migrations/0013_guest_quota.sql).
 *
 * Identity is the existing guest cookie subject_id only: no fingerprinting.
 * In addition to the per-session monthly quota, a salted IP-hash free-quota
 * layer (guest_ip_quota, migrations/0014_guest_ip_quota.sql) stores only
 * sha256(APP_IP_HASH_SALT + ':' + CF-Connecting-IP) — never plaintext IPs —
 * and blocks signed-out guests beyond the same monthly success limit. Signed-in
 * users bypass it. The hourly limits (ip_quota / rate_events) stay enforced
 * elsewhere.
 *
 * Gating:
 * - Monthly: the guest's (limit+1)-th successful generation is rejected.
 *   Default limit comes from FREE_GEN_SUCCESS_LIMIT (3).
 * - Daily cost: every guest AI generation attempt — success, failure, or
 *   retry — records its cost in cents. At GUEST_AI_DAILY_WARN_CENTS
 *   (default 300 = ¥3) a warning flag is recorded; at
 *   GUEST_AI_DAILY_PAUSE_CENTS (default 500 = ¥5) guest AI generation is
 *   paused until the next UTC day.
 * - Editing, preview and download/export are never gated or paused by this
 *   module; only guest AI generation consults it.
 */

export const GUEST_AI_DAILY_WARN_CENTS_DEFAULT = 300;
export const GUEST_AI_DAILY_PAUSE_CENTS_DEFAULT = 500;

function envNum(env: Env, key: string, fallback: number): number {
  const raw = (env as unknown as Record<string, string | undefined>)[key];
  if (typeof raw === "string" && raw.trim() !== "" && Number.isFinite(Number(raw))) {
    return Number(raw);
  }
  return fallback;
}

export function guestDailyWarnCents(env: Env): number {
  return envNum(env, "GUEST_AI_DAILY_WARN_CENTS", GUEST_AI_DAILY_WARN_CENTS_DEFAULT);
}

export function guestDailyPauseCents(env: Env): number {
  return envNum(env, "GUEST_AI_DAILY_PAUSE_CENTS", GUEST_AI_DAILY_PAUSE_CENTS_DEFAULT);
}

export function utcDay(nowIso: string): string {
  return nowIso.slice(0, 10);
}

export interface GuestQuotaRow {
  month_start: string;
  gen_success_used: number;
  day: string | null;
  ai_cost_cents: number;
  ai_warned: number;
  ai_paused: number;
}

async function loadRow(env: Env, subjectId: string): Promise<GuestQuotaRow | null> {
  try {
    return await env.DB.prepare(
      `SELECT month_start, gen_success_used, day, ai_cost_cents, ai_warned, ai_paused
       FROM guest_quota WHERE subject_id = ?`,
    )
      .bind(subjectId)
      .first<GuestQuotaRow>();
  } catch {
    // Migration not applied yet: degrade to "no record" instead of failing the request.
    return null;
  }
}

/** Insert the row if missing, then roll month/day periods that have elapsed. */
export async function rollGuestQuotaPeriod(env: Env, subjectId: string, nowIso: string): Promise<GuestQuotaRow> {
  const period = calendarMonthUtc();
  const today = utcDay(nowIso);
  await env.DB.prepare(
    `INSERT INTO guest_quota (subject_id, month_start, gen_success_used, day, ai_cost_cents, ai_warned, ai_paused, updated_at)
     VALUES (?, ?, 0, ?, 0, 0, 0, ?)
     ON CONFLICT(subject_id) DO NOTHING`,
  )
    .bind(subjectId, period.start, today, nowIso)
    .run();
  await env.DB.prepare(
    `UPDATE guest_quota
     SET month_start = ?, gen_success_used = 0,
         day = CASE WHEN day IS NULL OR day < ? THEN ? ELSE day END,
         ai_cost_cents = CASE WHEN day IS NULL OR day < ? THEN 0 ELSE ai_cost_cents END,
         ai_warned = CASE WHEN day IS NULL OR day < ? THEN 0 ELSE ai_warned END,
         ai_paused = CASE WHEN day IS NULL OR day < ? THEN 0 ELSE ai_paused END,
         updated_at = ?
     WHERE subject_id = ?
       AND (month_start < ? OR day IS NULL OR day < ?)`,
  )
    .bind(
      period.start,
      today, today,
      today,
      today,
      today,
      nowIso,
      subjectId,
      period.start,
      today,
    )
    .run();
  return (await loadRow(env, subjectId))!;
}

export type GuestGenDecision =
  | { allowed: true; used: number; limit: number; dailyCostCents: number; warn: boolean }
  | {
      allowed: false;
      reason: "monthly_quota" | "guest_paused";
      used: number;
      limit: number;
      dailyCostCents: number;
    };

/**
 * Quota verdict for one guest AI generate attempt. Returns allowed=false when
 * the current calendar month already reached the success limit (so the next
 * success would be the blocked (limit+1)-th) or when today's accumulated AI
 * cost hit the pause threshold. Guests only; never call for signed-in users
 * and never for edit/preview/download paths.
 */
export async function checkGuestGenerateQuota(
  env: Env,
  subjectId: string,
  nowIso: string,
  opts?: { unlimitedGen?: boolean },
): Promise<GuestGenDecision> {
  const row = await rollGuestQuotaPeriod(env, subjectId, nowIso);
  const limit = envNum(env, "FREE_GEN_SUCCESS_LIMIT", 3);
  const dailyCostCents = row.day === utcDay(nowIso) ? row.ai_cost_cents : 0;
  if (!opts?.unlimitedGen) {
    if (row.gen_success_used >= limit) {
      return { allowed: false, reason: "monthly_quota", used: row.gen_success_used, limit, dailyCostCents };
    }
    if (dailyCostCents >= guestDailyPauseCents(env)) {
      return { allowed: false, reason: "guest_paused", used: row.gen_success_used, limit, dailyCostCents };
    }
  }
  return {
    allowed: true,
    used: row.gen_success_used,
    limit,
    dailyCostCents,
    warn: dailyCostCents >= guestDailyWarnCents(env),
  };
}

/** Count one successful guest generation against the monthly allowance. */
export async function recordGuestGenSuccess(env: Env, subjectId: string, nowIso: string): Promise<void> {
  const period = calendarMonthUtc();
  await env.DB.prepare(
    `UPDATE guest_quota SET gen_success_used = gen_success_used + 1, updated_at = ?
     WHERE subject_id = ? AND month_start = ?`,
  )
    .bind(nowIso, subjectId, period.start)
    .run();
}

/**
 * Accumulate the AI cost of one guest generation attempt in cents.
 * Successes, failures and retries all record here. Sets the pause flag once
 * today's total reaches the pause threshold; sets the warn flag at the warn
 * threshold. Editing and download are unaffected.
 */
export async function recordGuestAiCost(
  env: Env,
  subjectId: string,
  costCents: number,
  nowIso: string,
): Promise<{ warned: boolean; paused: boolean; dailyCostCents: number }> {
  const today = utcDay(nowIso);
  await env.DB.prepare(
    `UPDATE guest_quota
     SET ai_cost_cents = CASE WHEN day = ? THEN ai_cost_cents + ? ELSE ? END,
         day = ?,
         ai_warned = CASE WHEN ai_cost_cents + ? >= ? THEN 1 ELSE ai_warned END,
         ai_paused = CASE WHEN ai_cost_cents + ? >= ? THEN 1 ELSE ai_paused END,
         updated_at = ?
     WHERE subject_id = ?`,
  )
    .bind(
      today,
      costCents,
      costCents,
      today,
      costCents,
      guestDailyWarnCents(env),
      costCents,
      guestDailyPauseCents(env),
      nowIso,
      subjectId,
    )
    .run();
  const row = await loadRow(env, subjectId);
  const total = row && row.day === today ? row.ai_cost_cents : costCents;
  return {
    warned: total >= guestDailyWarnCents(env),
    paused: total >= guestDailyPauseCents(env),
    dailyCostCents: total,
  };
}

export interface GuestIpQuotaDecision {
  allowed: boolean;
  used: number;
  limit: number;
}

async function loadGuestIpRow(env: Env, ipHash: string): Promise<{ month_start: string; gen_success_used: number } | null> {
  try {
    return await env.DB.prepare(
      `SELECT month_start, gen_success_used FROM guest_ip_quota WHERE ip_hash = ?`,
    )
      .bind(ipHash)
      .first<{ month_start: string; gen_success_used: number }>();
  } catch {
    // Migration not applied yet: degrade to "no record" instead of failing the request.
    return null;
  }
}

/**
 * Salted IP-hash free-quota verdict for one guest generate attempt. Guests only;
 * signed-in users must bypass this layer. Identity is sha256(salt:IP) from
 * worker/session.ts ipHash() — no plaintext IP is stored or logged. Uses the
 * same monthly FREE_GEN_SUCCESS_LIMIT (default 3) as the guest session quota.
 * Clears browser storage or a fresh guest cookie cannot reset it.
 */
export async function checkGuestIpQuota(env: Env, ipHash: string, nowIso: string): Promise<GuestIpQuotaDecision> {
  const period = calendarMonthUtc();
  try {
    await env.DB.prepare(
      `INSERT INTO guest_ip_quota (ip_hash, month_start, gen_success_used, updated_at)
       VALUES (?, ?, 0, ?)
       ON CONFLICT(ip_hash) DO UPDATE SET
         month_start = ?, gen_success_used = 0, updated_at = ?
       WHERE guest_ip_quota.month_start < ?`,
    )
      .bind(ipHash, period.start, nowIso, period.start, nowIso, period.start)
      .run();
  } catch {
    // Migration not applied yet.
  }
  const row = await loadGuestIpRow(env, ipHash);
  const used = row && row.month_start === period.start ? row.gen_success_used : 0;
  const limit = envNum(env, "FREE_GEN_SUCCESS_LIMIT", 3);
  return { allowed: used < limit, used, limit };
}

/** Count one successful guest generation against the IP-hash monthly allowance. Never call for signed-in users. */
export async function recordGuestIpQuotaSuccess(env: Env, ipHash: string, nowIso: string): Promise<void> {
  const period = calendarMonthUtc();
  await env.DB.prepare(
    `INSERT INTO guest_ip_quota (ip_hash, month_start, gen_success_used, updated_at)
     VALUES (?, ?, 1, ?)
     ON CONFLICT(ip_hash) DO UPDATE SET
       month_start = ?,
       gen_success_used = CASE WHEN guest_ip_quota.month_start = ? THEN guest_ip_quota.gen_success_used + 1 ELSE 1 END,
       updated_at = ?`,
  )
    .bind(ipHash, period.start, nowIso, period.start, period.start, nowIso)
    .run();
}

/** Daily cost snapshot for session payloads; editing/download never consult pause state. */
export async function guestDailyCostCents(env: Env, subjectId: string, nowIso: string): Promise<number> {
  const row = await loadRow(env, subjectId);
  return row && row.day === utcDay(nowIso) ? row.ai_cost_cents : 0;
}
