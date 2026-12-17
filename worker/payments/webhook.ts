/**
 * Waffo HTTP webhook verification + order.completed → Emerald credit (idempotent).
 * Signature: X-Waffo-Signature = t=<ms>,v1=<base64 RSA-SHA256 of `${t}.${rawBody}`>
 * Verification delegates to the official @waffo/pancake-ts SDK verifyWebhook():
 * the SDK performs the full RSA-SHA256 check against its built-in per-environment
 * public keys (test | prod), selected by waffoEnvMode(). This Worker reads no
 * webhook verification key from the environment and never logs key material.
 * Docs: https://docs.waffo.ai/api-reference/webhooks.md
 */

import type { Env } from "../types";
import { EMERALD_PACKS, parseEmeraldSku } from "./catalog";
import { isPreview } from "../types";
import { waffoEnvMode, waffoStoreId, type WaffoEnvMode } from "./config";
import * as waffoPancakeSdk from "@waffo/pancake-ts";

/**
 * Narrow facade over the official SDK's verifyWebhook(). The SDK performs the
 * full RSA-SHA256 check of the `t=<ms>,v1=<sig>` header against the signing
 * payload `${t}.${rawBody}` and resolves the verification key as: SDK-configured
 * public key → environment variable → SDK built-in per-environment public key.
 * We pass only the environment (test | prod, from waffoEnvMode) and rely on the
 * built-in keys; `publicKeyOverride` exists solely for offline tests so they can
 * exercise the same RSA path without any environment key. No key material is
 * ever logged here. If the SDK cannot resolve a verifier, verification fails
 * closed (false → 401).
 */
type WaffoSdkVerifyWebhook = (args: {
  rawBody: string;
  signatureHeader: string;
  environment: WaffoEnvMode;
  publicKey?: string;
}) => Promise<boolean> | boolean;

function resolveSdkVerifyWebhook(): WaffoSdkVerifyWebhook {
  const mod = waffoPancakeSdk as unknown as Record<string, unknown>;
  const fromDefault =
    mod.default !== null && typeof mod.default === "object"
      ? (mod.default as Record<string, unknown>).verifyWebhook
      : undefined;
  const fn = typeof mod.verifyWebhook === "function" ? mod.verifyWebhook : fromDefault;
  if (typeof fn !== "function") throw new Error("waffo_sdk_verify_webhook_unavailable");
  return fn as WaffoSdkVerifyWebhook;
}

function sdkVerifyResultToBool(result: unknown): boolean {
  if (result === true) return true;
  if (result !== null && typeof result === "object") {
    return (result as Record<string, unknown>).valid === true;
  }
  return false;
}

export async function verifyWaffoWebhookSignature(
  rawBody: string,
  signatureHeader: string,
  mode: WaffoEnvMode,
  publicKeyOverride?: string,
): Promise<boolean> {
  if (typeof rawBody !== "string" || typeof signatureHeader !== "string" || !signatureHeader.trim()) {
    return false;
  }
  if (mode !== "test" && mode !== "prod") return false;
  const options: {
    rawBody: string;
    signatureHeader: string;
    environment: WaffoEnvMode;
    publicKey?: string;
  } = { rawBody, signatureHeader, environment: mode };
  const override = typeof publicKeyOverride === "string" ? publicKeyOverride.trim() : "";
  if (override) options.publicKey = override;
  const verify = resolveSdkVerifyWebhook();
  // Primary call convention is the options object; the positional convention
  // (rawBody, signatureHeader, environment) is retried once. Any SDK throw —
  // unknown option shape, malformed input, invalid signature — means unverified.
  const attempts: Array<() => unknown> = [
    () => verify(options),
    () => verify(rawBody, signatureHeader, mode),
  ];
  for (const attempt of attempts) {
    let result: unknown;
    try {
      result = await attempt();
    } catch {
      continue;
    }
    if (sdkVerifyResultToBool(result)) return true;
  }
  return false;
}

export type WebhookHandleResult = {
  status: number;
  body: string;
  credited?: boolean;
  duplicate?: boolean;
  manualReview?: boolean;
};

export async function handleWaffoWebhook(
  env: Env,
  rawBody: string,
  signatureHeader: string | null,
  // `nowMs` is kept for call-site compatibility; freshness handling now lives
  // in SDK verification. `webhookPublicKeyOverride` is test-only wiring — server
  // code never passes it, so production always verifies against the SDK built-in
  // per-environment public keys.
  deps: { nowMs?: () => number; webhookPublicKeyOverride?: string } = {},
): Promise<WebhookHandleResult> {
  // Webhooks may arrive even while checkout UI is closed. Preview accepts only test-mode
  // events; the production Worker accepts only prod-mode events.
  if (!isWebhookEnvironmentAllowed(env)) {
    return { status: 403, body: "forbidden" };
  }
  const envMode = waffoEnvMode(env);
  if (!envMode || !signatureHeader) return { status: 401, body: "unauthorized" };
  // Full RSA-SHA256 verification via the SDK built-in per-environment public
  // key, environment selected by waffoEnvMode() (test | prod). Invalid
  // signature or malformed header always → 401, never credited.
  if (!(await verifyWaffoWebhookSignature(rawBody, signatureHeader, envMode, deps.webhookPublicKeyOverride))) {
    return { status: 401, body: "unauthorized" };
  }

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
  const expectedMode = waffoEnvMode(env);
  if (!eventType || !eventId) return { status: 400, body: "bad_request" };
  if (expectedMode && mode && mode !== expectedMode) return { status: 403, body: "forbidden" };
  const expectedStore = waffoStoreId(env);
  if (expectedStore && storeId && storeId !== expectedStore) return { status: 403, body: "forbidden" };

  // Do NOT record the event before crediting. The event row is written only inside the
  // same D1 batch (transaction) that credits the order, or after confirming the order is
  // already paid. If crediting fails, nothing is recorded and we return non-2xx so Waffo retries.

  if (eventType !== "order.completed") {
    // Unhandled event types are acknowledged (non-2xx would trigger needless retries).
    return { status: 200, body: "ok" };
  }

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

  // A paid order we cannot match must not be silently acknowledged: retry later.
  if (!externalId) return { status: 500, body: "order_unmatched" };

  const now = new Date().toISOString();
  const ledgerId = crypto.randomUUID();
  const orderKey = `purchase:order:${externalId}`;

  try {
    const order = await env.DB.prepare(`SELECT order_id, user_id, sku_code, status FROM emerald_orders WHERE order_id = ?`)
      .bind(externalId)
      .first<{ order_id: string; user_id: string; sku_code: string; status: string }>();
    if (!order) return { status: 500, body: "order_unmatched" };

    if (String(order.status) === "paid") {
      // Confirmed duplicate: the order was already credited by an earlier event.
      await env.DB.prepare(
        `INSERT OR IGNORE INTO waffo_webhook_events (event_type, event_id, mode, payload_digest, processed_at)
         VALUES (?, ?, ?, NULL, ?)`,
      )
        .bind(eventType, eventId, mode || null, now)
        .run();
      return { status: 200, body: "ok", duplicate: true };
    }
    const orderStatus = String(order.status);
    if (orderStatus === "failed" || orderStatus === "refunded") {
      // Terminal local states: do not credit, do not make Waffo retry. Record the event with a
      // manual-review marker (outcome/review_reason/order_id) and acknowledge with 200.
      // INSERT OR IGNORE on (event_type, event_id) keeps repeat deliveries idempotent.
      await env.DB.prepare(
        `INSERT OR IGNORE INTO waffo_webhook_events
           (event_type, event_id, mode, payload_digest, processed_at, outcome, review_reason, order_id)
         VALUES (?, ?, ?, NULL, ?, 'manual_review', ?, ?)`,
      )
        .bind(eventType, eventId, mode || null, now, `order_status_${orderStatus}`, externalId)
        .run();
      return { status: 200, body: "ok", manualReview: true };
    }
    if (orderStatus !== "created") {
      return { status: 500, body: "order_not_creditable" };
    }
    const sku = parseEmeraldSku(order.sku_code);
    if (!sku) return { status: 500, body: "order_not_creditable" };
    const pack = EMERALD_PACKS[sku];
    const userId = String(order.user_id);

    // One atomic batch. The ledger row (UNIQUE idempotency_key per ORDER, not per event) is
    // the claim: it is inserted only while the order is still 'created'. Wallet increment,
    // order → paid and event record all require that this attempt's ledger row exists.
    const results = await env.DB.batch([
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
      ).bind(ledgerId, userId, pack.emeralds, userId, pack.emeralds, sku, externalId, orderKey, now, externalId),
      env.DB.prepare(
        `UPDATE emerald_wallets SET balance = balance + ?, updated_at = ?
         WHERE user_id = ? AND EXISTS (SELECT 1 FROM emerald_ledger WHERE ledger_id = ?)`,
      ).bind(pack.emeralds, now, userId, ledgerId),
      env.DB.prepare(
        `UPDATE emerald_orders
         SET status = 'paid', mor_order_id = COALESCE(?, mor_order_id), waffo_event_id = ?, paid_at = COALESCE(paid_at, ?)
         WHERE order_id = ? AND status = 'created'
           AND EXISTS (SELECT 1 FROM emerald_ledger WHERE ledger_id = ?)`,
      ).bind(morOrderId, eventId, now, externalId, ledgerId),
      env.DB.prepare(
        `INSERT OR IGNORE INTO waffo_webhook_events (event_type, event_id, mode, payload_digest, processed_at)
         SELECT ?, ?, ?, NULL, ?
         WHERE EXISTS (SELECT 1 FROM emerald_orders WHERE order_id = ? AND status = 'paid')`,
      ).bind(eventType, eventId, mode || null, now, externalId),
    ]);

    const claimed = (results[1]?.meta?.changes ?? 0) > 0;
    const after = await env.DB.prepare(`SELECT status FROM emerald_orders WHERE order_id = ?`)
      .bind(externalId)
      .first<{ status: string }>();
    if (!after || String(after.status) !== "paid") {
      // Not credited and not a confirmed duplicate → ask Waffo to retry.
      return { status: 500, body: "credit_failed" };
    }
    return claimed
      ? { status: 200, body: "ok", credited: true }
      : { status: 200, body: "ok", duplicate: true };
  } catch {
    return { status: 500, body: "credit_failed" };
  }
}

function isWebhookEnvironmentAllowed(env: Env): boolean {
  const mode = waffoEnvMode(env);
  if (isPreview(env)) {
    // Never accept prod-mode events on preview.
    return mode === "test";
  }
  // The production Worker must never accept test-mode events.
  return mode === "prod";
}
