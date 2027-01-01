import { recordWorkerEvent } from "../analytics-events";
import { hasAnalyticsExcludedEmails, isAnalyticsExcludedEmail } from "../preview-unlimited";
/**
 * Waffo HTTP webhook verification + order.completed → Emerald credit (idempotent).
 * Signature: X-Waffo-Signature = t=<ms>,v1=<base64 RSA-SHA256 of `${t}.${rawBody}`>
 * Docs: https://docs.waffo.ai/api-reference/webhooks.md
 * Nothing is credited without the receipt verified by the official
 * @waffo/pancake-ts SDK verifyWebhook(), which carries the built-in
 * per-environment (test/prod) RSA public keys (or an explicit Worker-bound
 * WAFFO_WEBHOOK_PUBLIC_KEY override during key rotation). Invalid or malformed
 * signatures are always refused with 401; nothing is ever credited or
 * recorded without a verified signature.
 */

import { verifyWebhook } from "@waffo/pancake-ts";
import type { Env } from "../types";
import { isPreview } from "../types";
import { EMERALD_PACKS, parseEmeraldSku } from "./catalog";
import { waffoEnvMode, waffoStoreId, waffoWebhookPublicKey, type WaffoEnvMode } from "./config";

/**
 * Full RSA-SHA256 receipt verification, delegated to the official
 * @waffo/pancake-ts SDK verifyWebhook() and its built-in per-environment
 * public keys (with optional Worker-env publicKey override for key rotation).
 * Any invalid signature, malformed signature header or SDK rejection resolves
 * to false so the caller refuses with 401 — the SDK result is never trusted
 * blindly and this helper never fails open.
 */
export async function verifyWaffoWebhookSignature(
  rawBody: string,
  signatureHeader: string,
  environment: WaffoEnvMode,
  publicKeyOverride?: string,
): Promise<boolean> {
  if (!signatureHeader || !signatureHeader.trim()) return false;
  try {
    const options: { environment: WaffoEnvMode; publicKey?: string } = { environment };
    const trimmedKey = typeof publicKeyOverride === "string" ? publicKeyOverride.trim() : "";
    if (trimmedKey) options.publicKey = trimmedKey;
    // @waffo/pancake-ts verifyWebhook() takes VerifyWebhookOptions ({ environment, publicKey? })
    // and returns the parsed WebhookEvent object on success, or throws on invalid signature.
    const result: unknown = await verifyWebhook(rawBody, signatureHeader, options);
    if (typeof result === "boolean") return result;
    if (result && typeof result === "object") {
      const obj = result as {
        verified?: unknown;
        valid?: unknown;
        ok?: unknown;
        success?: unknown;
        eventType?: unknown;
        eventId?: unknown;
        id?: unknown;
      };
      for (const flag of [obj.verified, obj.valid, obj.ok, obj.success]) {
        if (typeof flag === "boolean") return flag;
      }
      if (typeof obj.eventType === "string" && (typeof obj.eventId === "string" || typeof obj.id === "string")) {
        return true;
      }
    }
    // Unknown result shapes fail closed.
    return false;
  } catch {
    return false;
  }
}

export type CreditOrderOutcome =
  | { kind: "credited"; emeralds: number }
  | { kind: "duplicate"; emeralds: number }
  | { kind: "manual_review"; orderStatus: string }
  | { kind: "unmatched" }
  | { kind: "not_creditable" }
  | { kind: "failed" };

/**
 * Shared atomic, idempotent Emerald credit path for a verified paid Waffo order.
 * Used by both POST /api/payments/waffo-webhook (primary) and the signed Waffo
 * GraphQL reconciliation fallback on GET /api/payments/order (recovery when a
 * webhook is delayed or unregistered). Both paths share the exact same
 * `purchase:order:<orderId>` ledger idempotency key so an order can never be
 * credited more than once.
 */
async function isAnalyticsExcludedUserId(env: Env, userId: string | null | undefined): Promise<boolean> {
  if (!hasAnalyticsExcludedEmails(env) || !userId) return false;
  try {
    const row = await env.DB.prepare(`SELECT email FROM users WHERE user_id = ?`)
      .bind(userId)
      .first<{ email: string | null }>();
    return isAnalyticsExcludedEmail(env, row?.email);
  } catch {
    return false;
  }
}

export async function creditEmeraldOrderOnce(
  env: Env,
  args: {
    orderId: string;
    morOrderId: string | null;
    eventType: string;
    eventId: string | null;
    mode: WaffoEnvMode | null;
    analyticsPath: string;
  },
): Promise<CreditOrderOutcome> {
  const { orderId, morOrderId, eventType, eventId, mode, analyticsPath } = args;
  const now = new Date().toISOString();
  const ledgerId = crypto.randomUUID();
  const orderKey = `purchase:order:${orderId}`;

  try {
    const order = await env.DB.prepare(
      `SELECT order_id, user_id, sku_code, emeralds_granted, status FROM emerald_orders WHERE order_id = ?`,
    )
      .bind(orderId)
      .first<{ order_id: string; user_id: string; sku_code: string; emeralds_granted: number; status: string }>();
    if (!order) return { kind: "unmatched" };

    const orderStatus = String(order.status);
    if (orderStatus === "paid") {
      // Confirmed duplicate: the order was already credited by an earlier event or reconciliation.
      if (eventId) {
        await env.DB.prepare(
          `INSERT OR IGNORE INTO waffo_webhook_events (event_type, event_id, mode, payload_digest, processed_at)
           VALUES (?, ?, ?, NULL, ?)`,
        )
          .bind(eventType, eventId, mode || null, now)
          .run();
      }
      return { kind: "duplicate", emeralds: Number(order.emeralds_granted) || 0 };
    }
    if (orderStatus === "failed" || orderStatus === "refunded") {
      // Terminal local states: do not credit, do not make Waffo retry. Record the event with a
      // manual-review marker (outcome/review_reason/order_id) and acknowledge with 200.
      // INSERT OR IGNORE on (event_type, event_id) keeps repeat deliveries idempotent.
      if (eventId) {
        await env.DB.prepare(
          `INSERT OR IGNORE INTO waffo_webhook_events
             (event_type, event_id, mode, payload_digest, processed_at, outcome, review_reason, order_id)
           VALUES (?, ?, ?, NULL, ?, 'manual_review', ?, ?)`,
        )
          .bind(eventType, eventId, mode || null, now, `order_status_${orderStatus}`, orderId)
          .run();
      }
      return { kind: "manual_review", orderStatus };
    }
    if (orderStatus !== "created") {
      return { kind: "not_creditable" };
    }
    const sku = parseEmeraldSku(order.sku_code);
    if (!sku) return { kind: "not_creditable" };
    const pack = EMERALD_PACKS[sku];
    const userId = String(order.user_id);

    // One atomic batch. The ledger row (UNIQUE idempotency_key per ORDER, not per event) is
    // the claim: it is inserted only while the order is still 'created'. Wallet increment,
    // order → paid and event record all require that this attempt's ledger row exists.
    const statements = [
      env.DB.prepare(
        `INSERT INTO emerald_wallets (user_id, balance, updated_at) VALUES (?, 0, ?)
         ON CONFLICT(user_id) DO NOTHING`,
      ).bind(userId, now),
      env.DB.prepare(
        `INSERT OR IGNORE INTO emerald_ledger (
           ledger_id, user_id, entry_type, delta, balance_after, sku_code, order_id, job_id, idempotency_key, created_at
         )
         SELECT ?, ?, 'purchase', ?,
                (SELECT balance FROM emerald_wallets WHERE user_id = ?) + ?,
                ?, ?, NULL, ?, ?
         WHERE EXISTS (SELECT 1 FROM emerald_orders WHERE order_id = ? AND status = 'created')`,
      ).bind(ledgerId, userId, pack.emeralds, userId, pack.emeralds, sku, orderId, orderKey, now, orderId),
      env.DB.prepare(
        `UPDATE emerald_wallets SET balance = balance + ?, updated_at = ?
         WHERE user_id = ? AND EXISTS (SELECT 1 FROM emerald_ledger WHERE ledger_id = ?)`,
      ).bind(pack.emeralds, now, userId, ledgerId),
      env.DB.prepare(
        `UPDATE emerald_orders
         SET status = 'paid', mor_order_id = COALESCE(?, mor_order_id), waffo_event_id = COALESCE(?, waffo_event_id), paid_at = COALESCE(paid_at, ?)
         WHERE order_id = ? AND status = 'created'
           AND EXISTS (SELECT 1 FROM emerald_ledger WHERE ledger_id = ?)`,
      ).bind(morOrderId, eventId, now, orderId, ledgerId),
    ];
    if (eventId) {
      statements.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO waffo_webhook_events (event_type, event_id, mode, payload_digest, processed_at)
           SELECT ?, ?, ?, NULL, ?
           WHERE EXISTS (SELECT 1 FROM emerald_orders WHERE order_id = ? AND status = 'paid')`,
        ).bind(eventType, eventId, mode || null, now, orderId),
      );
    }

    const results = await env.DB.batch(statements);
    const claimed = (results[1]?.meta?.changes ?? 0) > 0;
    const after = await env.DB.prepare(`SELECT status FROM emerald_orders WHERE order_id = ?`)
      .bind(orderId)
      .first<{ status: string }>();
    if (!after || String(after.status) !== "paid") {
      return { kind: "failed" };
    }
    // Only the verified production delivery that won the ledger claim counts.
    if (claimed && webhookEnvironment(env) === "prod" && !(await isAnalyticsExcludedUserId(env, order.user_id))) {
      await Promise.all([
        recordWorkerEvent(env, {
          name: "purchase",
          path: analyticsPath,
          props: { plan: sku, amount_cents: pack.amountCents, currency: "USD" },
        }),
        recordWorkerEvent(env, {
          name: "checkout_completed",
          path: analyticsPath,
          props: {
            plan: sku,
            plan_id: sku,
            offer_id: sku,
            order_id: orderId,
            amount_cents: pack.amountCents,
            currency: "USD",
            provider: "waffo_pancake",
          },
        }),
      ]).catch(() => console.warn("purchase analytics write failed"));
    }
    return claimed
      ? { kind: "credited", emeralds: pack.emeralds }
      : { kind: "duplicate", emeralds: pack.emeralds };
  } catch {
    return { kind: "failed" };
  }
}

export type WebhookHandleResult = {
  status: number;
  body: string;
  credited?: boolean;
  duplicate?: boolean;
  manualReview?: boolean;
  refunded?: boolean;
};

export async function handleWaffoWebhook(
  env: Env,
  rawBody: string,
  signatureHeader: string | null,
  // Retained for call-site compatibility; signature freshness is enforced
  // inside the SDK verifyWebhook() call.
  deps: { nowMs?: () => number } = {},
): Promise<WebhookHandleResult> {
  void deps;
  // Webhooks may arrive even while checkout UI is closed. Preview accepts only test-mode
  // receipts; the production Worker accepts only prod-mode receipts.
  const environment = webhookEnvironment(env);
  if (!environment) {
    return { status: 403, body: "forbidden" };
  }
  // Nothing is credited or recorded without a verified signature. Missing,
  // malformed or invalid signature headers are always refused with 401; the
  // full RSA check runs against the SDK built-in per-environment public key
  // (or an explicitly bound WAFFO_WEBHOOK_PUBLIC_KEY override).
  if (!signatureHeader) return { status: 401, body: "unauthorized" };
  const verified = await verifyWaffoWebhookSignature(
    rawBody,
    signatureHeader,
    environment,
    waffoWebhookPublicKey(env) || undefined,
  );
  if (!verified) return { status: 401, body: "unauthorized" };

  let event: Record<string, unknown>;
  try {
    event = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return { status: 400, body: "bad_request" };
  }

  const eventType = typeof event.eventType === "string" ? event.eventType : "";
  const eventId = typeof event.eventId === "string" ? event.eventId : typeof event.id === "string" ? event.id : "";
  const mode = typeof event.mode === "string" ? event.mode : "";
  const storeId = typeof event.storeId === "string" ? event.storeId : "";
  if (!eventType || !eventId) return { status: 400, body: "bad_request" };
  if (mode && mode !== environment) return { status: 403, body: "forbidden" };
  const expectedStore = waffoStoreId(env);
  if (expectedStore && storeId && storeId !== expectedStore) return { status: 403, body: "forbidden" };

  const data = event.data && typeof event.data === "object" ? (event.data as Record<string, unknown>) : {};
  const morOrderId = typeof data.orderId === "string" ? data.orderId : null;
  const externalId =
    typeof data.orderMerchantExternalId === "string"
      ? data.orderMerchantExternalId
      : data.orderMetadata && typeof data.orderMetadata === "object"
        ? typeof (data.orderMetadata as Record<string, unknown>).skingen_order_id === "string"
          ? String((data.orderMetadata as Record<string, unknown>).skingen_order_id)
          : null
        : null;

  if (eventType === "refund.succeeded") {
    return handleWaffoRefundSucceeded(env, {
      eventType,
      eventId,
      mode: mode || environment,
      externalId,
      morOrderId,
    });
  }

  if (eventType !== "order.completed") {
    // Unhandled event types are acknowledged (non-2xx would trigger needless retries).
    return { status: 200, body: "ok" };
  }

  // A paid order we cannot match must not be silently acknowledged: retry later.
  if (!externalId) return { status: 500, body: "order_unmatched" };

  const outcome = await creditEmeraldOrderOnce(env, {
    orderId: externalId,
    morOrderId,
    eventType,
    eventId,
    mode: (mode === "test" || mode === "prod" ? mode : environment),
    analyticsPath: "/api/payments/waffo-webhook",
  });

  switch (outcome.kind) {
    case "credited":
      return { status: 200, body: "ok", credited: true };
    case "duplicate":
      return { status: 200, body: "ok", duplicate: true };
    case "manual_review":
      return { status: 200, body: "ok", manualReview: true };
    case "unmatched":
      return { status: 500, body: "order_unmatched" };
    case "not_creditable":
      return { status: 500, body: "order_not_creditable" };
    case "failed":
    default:
      return { status: 500, body: "credit_failed" };
  }
}

async function handleWaffoRefundSucceeded(
  env: Env,
  args: {
    eventType: string;
    eventId: string;
    mode: string;
    externalId: string | null;
    morOrderId: string | null;
  },
): Promise<WebhookHandleResult> {
  const now = new Date().toISOString();
  try {
    const order = args.externalId
      ? await env.DB.prepare(`SELECT order_id, user_id, sku_code, amount_cents, status FROM emerald_orders WHERE order_id = ?`)
          .bind(args.externalId)
          .first<{ order_id: string; user_id: string; sku_code: string; amount_cents: number; status: string }>()
      : args.morOrderId
        ? await env.DB.prepare(`SELECT order_id, user_id, sku_code, amount_cents, status FROM emerald_orders WHERE mor_order_id = ?`)
            .bind(args.morOrderId)
            .first<{ order_id: string; user_id: string; sku_code: string; amount_cents: number; status: string }>()
        : null;

    const inserted = await env.DB.prepare(
      `INSERT OR IGNORE INTO waffo_webhook_events
         (event_type, event_id, mode, payload_digest, processed_at, outcome, review_reason, order_id)
       VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`,
    )
      .bind(
        args.eventType,
        args.eventId,
        args.mode || null,
        now,
        order ? "refunded" : "manual_review",
        order ? null : "refund_order_unmatched",
        order?.order_id ?? args.externalId ?? null,
      )
      .run();

    const firstDelivery = (inserted?.meta?.changes ?? 0) > 0;
    if (order && String(order.status) !== "refunded") {
      await env.DB.prepare(`UPDATE emerald_orders SET status = 'refunded' WHERE order_id = ?`)
        .bind(order.order_id)
        .run();
    }
    if (firstDelivery && order && webhookEnvironment(env) === "prod" && !(await isAnalyticsExcludedUserId(env, order.user_id))) {
      await recordWorkerEvent(env, {
        name: "refund",
        path: "/api/payments/waffo-webhook",
        props: {
          plan: order.sku_code,
          order_id: order.order_id,
          amount_cents: Number(order.amount_cents) || 0,
          currency: "USD",
          provider: "waffo_pancake",
        },
      }).catch(() => console.warn("refund analytics write failed"));
    }
    return firstDelivery
      ? { status: 200, body: "ok", refunded: Boolean(order), manualReview: !order }
      : { status: 200, body: "ok", duplicate: true };
  } catch {
    return { status: 500, body: "refund_record_failed" };
  }
}

/**
 * Webhook receipt environment gate. Preview accepts only test-mode receipts;
 * the production Worker must never accept test-mode receipts. Returns the
 * accepted Waffo environment for verifyWebhook(), or null when the delivery
 * must be refused with 403 before any verification.
 */
export function webhookEnvironment(env: Env): WaffoEnvMode | null {
  const mode = waffoEnvMode(env);
  if (isPreview(env)) {
    // Never accept prod-mode events on preview.
    return mode === "test" ? "test" : null;
  }
  // The production Worker must never accept test-mode events.
  return mode === "prod" ? "prod" : null;
}
