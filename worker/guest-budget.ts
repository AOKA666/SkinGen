/**
 * Site-wide daily guest AI generation cost budget guardrail
 * (migrations/0018_guest_daily_budget.sql).
 *
 * Scope:
 * - Applies ONLY to signed-out guest live AI generation attempts before
 *   calling upstream vision/generation models.
 * - Counts ALL guest AI attempts — successes, failures, and retries — by
 *   debiting estimated attempt cost (in RMB fen) atomically before invocation.
 * - Default thresholds (configurable via wrangler.toml vars):
 *     GUEST_AI_DAILY_WARN_CENTS  = 300 (¥3.00 / UTC day) -> warn once/day
 *     GUEST_AI_DAILY_PAUSE_CENTS = 500 (¥5.00 / UTC day; 0 disables) -> pause guest AI
 *     GUEST_AI_COST_CENTS_TEXT   = 5   (¥0.05 per guest text attempt)
 *     GUEST_AI_COST_CENTS_IMAGE  = 10  (¥0.10 per guest image attempt)
 * - NEVER blocks signed-in users, editing, 3D preview, importing, or downloads.
 * - Fails soft if migration 0018 has not been applied yet on a database.
 */

import type { GenerateSource } from "../contracts/types";
import { recordWorkerEvent } from "./analytics-events";
import { num, type Env } from "./types";

export const GUEST_AI_DAILY_WARN_CENTS_DEFAULT = 300;
export const GUEST_AI_DAILY_PAUSE_CENTS_DEFAULT = 500;
export const GUEST_AI_COST_CENTS_TEXT_DEFAULT = 5;
export const GUEST_AI_COST_CENTS_IMAGE_DEFAULT = 10;

export const GUEST_AI_BUDGET_PAUSED_MESSAGE =
  "Free guest AI generation has reached today's site-wide daily limit and will resume tomorrow (UTC). You can still edit, preview, and download skins for free, or sign in with Google to use Emeralds.";

export function utcDayKey(nowIso: string): string {
  return nowIso.slice(0, 10);
}

export function nextUtcDayIso(nowIso: string): string {
  const d = new Date(nowIso);
  const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1));
  return next.toISOString();
}

export function guestBudgetConfig(env: Env): {
  warnCents: number;
  pauseCents: number;
  textCostCents: number;
  imageCostCents: number;
} {
  return {
    warnCents: Math.max(0, Math.floor(num(env, "GUEST_AI_DAILY_WARN_CENTS", GUEST_AI_DAILY_WARN_CENTS_DEFAULT))),
    pauseCents: Math.max(0, Math.floor(num(env, "GUEST_AI_DAILY_PAUSE_CENTS", GUEST_AI_DAILY_PAUSE_CENTS_DEFAULT))),
    textCostCents: Math.max(1, Math.floor(num(env, "GUEST_AI_COST_CENTS_TEXT", GUEST_AI_COST_CENTS_TEXT_DEFAULT))),
    imageCostCents: Math.max(1, Math.floor(num(env, "GUEST_AI_COST_CENTS_IMAGE", GUEST_AI_COST_CENTS_IMAGE_DEFAULT))),
  };
}

export function estimateGuestAttemptCostCents(env: Env, source: GenerateSource): number {
  const cfg = guestBudgetConfig(env);
  return source === "image" ? cfg.imageCostCents : cfg.textCostCents;
}

export type GuestBudgetDecision =
  | {
      allowed: true;
      day: string;
      dailyCostCents: number;
      attempts: number;
      warned: boolean;
      justWarned: boolean;
      justPausedAfterAttempt: boolean;
      warnCents: number;
      pauseCents: number;
    }
  | {
      allowed: false;
      reason: "guest_ai_budget_paused";
      day: string;
      dailyCostCents: number;
      attempts: number;
      warnCents: number;
      pauseCents: number;
      resetsAt: string;
    };

type GuestDailyBudgetRow = {
  day: string;
  ai_cost_cents: number;
  attempts: number;
  warned_at: string | null;
  paused_at: string | null;
};

/**
 * Atomically checks the site-wide UTC daily guest AI budget and charges one
 * attempt (before model invocation so failures and retries are included).
 * Call ONLY for signed-out guest live AI generation attempts.
 */
export async function checkAndRecordGuestAiBudget(
  env: Env,
  source: GenerateSource,
  nowIso: string,
): Promise<GuestBudgetDecision> {
  const cfg = guestBudgetConfig(env);
  const day = utcDayKey(nowIso);
  if (cfg.pauseCents <= 0) {
    return {
      allowed: true,
      day,
      dailyCostCents: 0,
      attempts: 0,
      warned: false,
      justWarned: false,
      justPausedAfterAttempt: false,
      warnCents: cfg.warnCents,
      pauseCents: 0,
    };
  }

  const costCents = estimateGuestAttemptCostCents(env, source);
  try {
    await env.DB.prepare(
      `INSERT INTO guest_daily_budget (day, ai_cost_cents, attempts, warned_at, paused_at, updated_at)
       VALUES (?, 0, 0, NULL, NULL, ?)
       ON CONFLICT(day) DO NOTHING`,
    )
      .bind(day, nowIso)
      .run();

    // Atomic conditional debit: succeeds only while today's accumulated spend
    // is strictly below pauseCents. Concurrent requests cannot silently exceed
    // the gate once paused.
    const updated = await env.DB.prepare(
      `UPDATE guest_daily_budget
          SET ai_cost_cents = ai_cost_cents + ?,
              attempts = attempts + 1,
              warned_at = CASE WHEN warned_at IS NULL AND ? > 0 AND ai_cost_cents + ? >= ? THEN ? ELSE warned_at END,
              paused_at = CASE WHEN paused_at IS NULL AND ai_cost_cents + ? >= ? THEN ? ELSE paused_at END,
              updated_at = ?
        WHERE day = ? AND ai_cost_cents < ?`,
    )
      .bind(
        costCents,
        cfg.warnCents,
        costCents,
        cfg.warnCents,
        nowIso,
        costCents,
        cfg.pauseCents,
        nowIso,
        nowIso,
        day,
        cfg.pauseCents,
      )
      .run();

    const row = await env.DB.prepare(
      `SELECT day, ai_cost_cents, attempts, warned_at, paused_at
         FROM guest_daily_budget
        WHERE day = ?`,
    )
      .bind(day)
      .first<GuestDailyBudgetRow>();

    const changes = updated?.meta && typeof updated.meta.changes === "number" ? updated.meta.changes : 0;
    const total = Number(row?.ai_cost_cents ?? 0);
    const attempts = Number(row?.attempts ?? 0);

    if (changes === 0) {
      return {
        allowed: false,
        reason: "guest_ai_budget_paused",
        day,
        dailyCostCents: total,
        attempts,
        warnCents: cfg.warnCents,
        pauseCents: cfg.pauseCents,
        resetsAt: nextUtcDayIso(nowIso),
      };
    }

    const justWarned = row?.warned_at === nowIso;
    const justPausedAfterAttempt = row?.paused_at === nowIso;
    if (justWarned) {
      console.warn(
        `[guest_daily_budget] warn threshold reached on ${day}: ${total} fen >= ${cfg.warnCents} fen (${attempts} attempts)`,
      );
      await recordWorkerEvent(env, {
        name: "guest_budget_warn",
        path: "/api/generate",
        props: { day, cost_cents: total, warn_cents: cfg.warnCents, attempts },
      }).catch(() => undefined);
    }
    if (justPausedAfterAttempt) {
      console.warn(
        `[guest_daily_budget] pause threshold reached on ${day}: ${total} fen >= ${cfg.pauseCents} fen (${attempts} attempts)`,
      );
      await recordWorkerEvent(env, {
        name: "guest_budget_paused",
        path: "/api/generate",
        props: { day, cost_cents: total, pause_cents: cfg.pauseCents, attempts },
      }).catch(() => undefined);
    }

    return {
      allowed: true,
      day,
      dailyCostCents: total,
      attempts,
      warned: Boolean(row?.warned_at),
      justWarned,
      justPausedAfterAttempt,
      warnCents: cfg.warnCents,
      pauseCents: cfg.pauseCents,
    };
  } catch {
    // Migration 0018 not applied yet: fail soft so guest traffic is not broken
    // before the D1 migration runs.
    return {
      allowed: true,
      day,
      dailyCostCents: 0,
      attempts: 0,
      warned: false,
      justWarned: false,
      justPausedAfterAttempt: false,
      warnCents: cfg.warnCents,
      pauseCents: cfg.pauseCents,
    };
  }
}
