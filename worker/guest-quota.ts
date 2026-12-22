import { calendarMonthUtc } from "./session";
import { type Env } from "./types";

/**
 * Guest quota (migrations/0013_guest_quota.sql).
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
 *   Default limit comes from FREE_GEN_SUCCESS_LIMIT (1).
 * - Editing, preview and download/export are never gated or paused by this
 *   module; only guest AI generation consults it.
 */

function envNum(env: Env, key: string, fallback: number): number {
  const raw = (env as unknown as Record<string, string | undefined>)[key];
  if (typeof raw === "string" && raw.trim() !== "" && Number.isFinite(Number(raw))) {
    return Number(raw);
  }
  return fallback;
}

export interface GuestQuotaRow {
  month_start: string;
  gen_success_used: number;
}

async function loadRow(env: Env, subjectId: string): Promise<GuestQuotaRow | null> {
  try {
    return await env.DB.prepare(
      `SELECT month_start, gen_success_used
       FROM guest_quota WHERE subject_id = ?`,
    )
      .bind(subjectId)
      .first<GuestQuotaRow>();
  } catch {
    // Migration not applied yet: degrade to "no record" instead of failing the request.
    return null;
  }
}

/** Insert the row if missing, then roll monthly periods that have elapsed. */
export async function rollGuestQuotaPeriod(env: Env, subjectId: string, nowIso: string): Promise<GuestQuotaRow> {
  const period = calendarMonthUtc(new Date(nowIso));
  await env.DB.prepare(
    `INSERT INTO guest_quota (subject_id, month_start, gen_success_used, updated_at)
     VALUES (?, ?, 0, ?)
     ON CONFLICT(subject_id) DO NOTHING`,
  )
    .bind(subjectId, period.start, nowIso)
    .run();
  await env.DB.prepare(
    `UPDATE guest_quota
     SET month_start = ?, gen_success_used = 0,
         updated_at = ?
     WHERE subject_id = ?
       AND month_start < ?`,
  )
    .bind(period.start, nowIso, subjectId, period.start)
    .run();
  return (await loadRow(env, subjectId))!;
}

export type GuestGenDecision =
  | { allowed: true; used: number; limit: number }
  | {
      allowed: false;
      reason: "monthly_quota";
      used: number;
      limit: number;
    };

/**
 * Quota verdict for one guest AI generate attempt. Returns allowed=false when
 * the current calendar month already reached the success limit (so the next
 * success would be the blocked (limit+1)-th) only. Guests only; never call for signed-in users
 * and never for edit/preview/download paths.
 */
export async function checkGuestGenerateQuota(
  env: Env,
  subjectId: string,
  nowIso: string,
  opts?: { unlimitedGen?: boolean },
): Promise<GuestGenDecision> {
  const row = await rollGuestQuotaPeriod(env, subjectId, nowIso);
  const limit = envNum(env, "FREE_GEN_SUCCESS_LIMIT", 1);
  if (!opts?.unlimitedGen) {
    if (row.gen_success_used >= limit) {
      return { allowed: false, reason: "monthly_quota", used: row.gen_success_used, limit };
    }
  }
  return {
    allowed: true,
    used: row.gen_success_used,
    limit,
  };
}

/** Count one successful guest generation against the monthly allowance. */
export async function recordGuestGenSuccess(env: Env, subjectId: string, nowIso: string): Promise<void> {
  const period = calendarMonthUtc(new Date(nowIso));
  await env.DB.prepare(
    `UPDATE guest_quota SET gen_success_used = gen_success_used + 1, updated_at = ?
     WHERE subject_id = ? AND month_start = ?`,
  )
    .bind(nowIso, subjectId, period.start)
    .run();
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
 * same monthly FREE_GEN_SUCCESS_LIMIT (default 1) as the guest session quota.
 * Clears browser storage or a fresh guest cookie cannot reset it.
 */
export async function checkGuestIpQuota(env: Env, ipHash: string, nowIso: string): Promise<GuestIpQuotaDecision> {
  const period = calendarMonthUtc(new Date(nowIso));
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
  const limit = envNum(env, "FREE_GEN_SUCCESS_LIMIT", 1);
  return { allowed: used < limit, used, limit };
}

/** Count one successful guest generation against the IP-hash monthly allowance. Never call for signed-in users. */
export async function recordGuestIpQuotaSuccess(env: Env, ipHash: string, nowIso: string): Promise<void> {
  const period = calendarMonthUtc(new Date(nowIso));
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
