/**
 * Fallback payment reconciliation via signed Waffo Pancake GraphQL query.
 *
 * Primary credit path is POST /api/payments/waffo-webhook. If a webhook is
 * delayed, dropped, or not yet registered on the Waffo store, the buyer's
 * return-page poll (GET /api/payments/order?id=<orderId>) calls this helper
 * when the local order is still 'created'. It queries Waffo directly using the
 * Worker's signed merchant credentials, verifies store + environment + payment
 * succeeded status, and credits via the exact same atomic idempotent
 * creditEmeraldOrderOnce() batch so webhook + poll can never double-credit.
 */

import type { Env } from "../types";
import { hasWaffoPaymentConfig, paymentMerchantId, paymentPrivateKey, waffoStoreId } from "./config";
import { waffoSignedPost } from "./waffo-http";
import { creditEmeraldOrderOnce, webhookEnvironment } from "./webhook";

const GRAPHQL_PATH = "/v1/graphql";

const RECONCILE_PAYMENTS_QUERY = `query ReconcileOrder($ref: String!) {
  payments(filter: { orderMerchantExternalId: { eq: $ref } }) {
    id
    orderId
    status
    orderMerchantExternalId
    onetimeOrder {
      id
      status
      testMode
      store { id }
    }
  }
}`;

type WaffoPaymentRecord = {
  id?: unknown;
  orderId?: unknown;
  status?: unknown;
  orderMerchantExternalId?: unknown;
  onetimeOrder?: {
    id?: unknown;
    status?: unknown;
    testMode?: unknown;
    store?: { id?: unknown } | null;
  } | null;
};

export type ReconcileResult =
  | { reconciled: true; status: "paid"; credited: number; duplicate: boolean }
  | { reconciled: false; reason: string };

export async function reconcileEmeraldOrderFromWaffo(
  env: Env,
  orderId: string,
  deps: { fetch?: typeof fetch; nowSeconds?: () => number } = {},
): Promise<ReconcileResult> {
  const environment = webhookEnvironment(env);
  if (!environment || !hasWaffoPaymentConfig(env)) {
    return { reconciled: false, reason: "payments_unconfigured" };
  }
  const cleanOrderId = orderId.trim();
  if (!cleanOrderId) return { reconciled: false, reason: "missing_order_id" };

  let res: { ok: boolean; status: number; json: unknown };
  try {
    res = await waffoSignedPost(
      {
        WAFFO_MERCHANT_ID: paymentMerchantId(env),
        WAFFO_PRIVATE_KEY: paymentPrivateKey(env),
      },
      GRAPHQL_PATH,
      {
        query: RECONCILE_PAYMENTS_QUERY,
        variables: { ref: cleanOrderId },
      },
      deps,
    );
  } catch {
    return { reconciled: false, reason: "network_error" };
  }
  if (!res.ok || !res.json || typeof res.json !== "object") {
    return { reconciled: false, reason: "waffo_query_failed" };
  }

  const root = res.json as { data?: { payments?: unknown }; errors?: unknown };
  const payments = Array.isArray(root.data?.payments) ? (root.data!.payments as WaffoPaymentRecord[]) : [];
  const expectedStore = waffoStoreId(env);
  const expectedTestMode = environment === "test";

  const matched = payments.find((p) => {
    if (!p || typeof p !== "object") return false;
    if (String(p.status || "").toLowerCase() !== "succeeded") return false;
    if (typeof p.orderMerchantExternalId === "string" && p.orderMerchantExternalId !== cleanOrderId) return false;
    const order = p.onetimeOrder;
    if (order && typeof order === "object") {
      if (typeof order.testMode === "boolean" && order.testMode !== expectedTestMode) return false;
      const orderStoreId = typeof order.store?.id === "string" ? order.store.id : "";
      if (expectedStore && orderStoreId && orderStoreId !== expectedStore) return false;
    }
    return true;
  });

  if (!matched) {
    return { reconciled: false, reason: "not_paid_yet" };
  }

  const morOrderId =
    typeof matched.orderId === "string" && matched.orderId
      ? matched.orderId
      : typeof matched.onetimeOrder?.id === "string" && matched.onetimeOrder.id
        ? matched.onetimeOrder.id
        : null;
  const paymentId = typeof matched.id === "string" && matched.id ? `reconcile:${matched.id}` : null;

  const outcome = await creditEmeraldOrderOnce(env, {
    orderId: cleanOrderId,
    morOrderId,
    eventType: "order.reconciled",
    eventId: paymentId,
    mode: environment,
    analyticsPath: "/api/payments/order",
  });

  if (outcome.kind === "credited") {
    return { reconciled: true, status: "paid", credited: outcome.emeralds, duplicate: false };
  }
  if (outcome.kind === "duplicate") {
    return { reconciled: true, status: "paid", credited: outcome.emeralds, duplicate: true };
  }
  return { reconciled: false, reason: outcome.kind };
}
