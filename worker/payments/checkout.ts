import type { Env } from "../types";
import { EMERALD_PACKS, EMERALD_TAX_CATEGORY, type EmeraldSku } from "./catalog";
import { paymentMerchantId, paymentPrivateKey, previewTestCheckoutOpen, productIdForSku, waffoStoreId } from "./config";
import { waffoSignedPost } from "./waffo-http";
import { readSignedInUser } from "../auth";

const CREATE_SESSION_PATH = "/v1/actions/checkout/create-session";

export type CreateCheckoutResult =
  | {
      ok: true;
      orderId: string;
      sessionId: string;
      checkoutUrl: string;
      expiresAt: string | null;
      sku: EmeraldSku;
    }
  | { ok: false; code: string; message: string; status: number };

export type CreateCheckoutDeps = {
  fetch?: typeof fetch;
  nowIso?: () => string;
  randomId?: () => string;
};

export async function createEmeraldCheckoutSession(
  env: Env,
  args: {
    userId: string;
    buyerEmail: string | null;
    sku: EmeraldSku;
    successUrl: string;
    /** Raw request; when provided the signed-in Google session is verified. */
    request?: Request;
  },
  deps: CreateCheckoutDeps = {},
): Promise<CreateCheckoutResult> {
  // Checkout gate: production (WAFFO_ENV=prod + PAYMENTS_CLOSED=false + the
  // saved payment credentials) and the preview/test fallback both pass;
  // everything else — including preview without full test config — stays
  // safely closed. Checkout itself carries no production-specific blocker;
  // missing store/product vars fail closed as payments_not_configured below.
  if (!previewTestCheckoutOpen(env)) {
    return {
      ok: false,
      status: 403,
      code: "payments_closed",
      message: "Purchases are not open on this site.",
    };
  }
  // Login gate: gems can only be bought by a signed-in Google user. When the
  // raw request is available, verify the session itself (not just a claimed
  // userId); a guest or a session/user mismatch is refused with 401
  // login_required before any order row is written. Guests keep full access
  // to generate, preview, edit and download — this gate only blocks checkout.
  if (args.request) {
    const user = await readSignedInUser(env, args.request);
    if (!user || user.userId !== args.userId) {
      return {
        ok: false,
        status: 401,
        code: "login_required",
        message: "Sign in with Google to buy gems.",
      };
    }
  }
  const pack = EMERALD_PACKS[args.sku];
  const productId = productIdForSku(env, args.sku);
  const storeId = waffoStoreId(env);
  if (!productId || !storeId) {
    return { ok: false, status: 503, code: "payments_not_configured", message: "Checkout is not configured yet." };
  }
  const now = (deps.nowIso ?? (() => new Date().toISOString()))();
  const orderId = (deps.randomId ?? (() => crypto.randomUUID()))();

  const starter = pack.sku === "emerald_10";
  if (starter) {
    const paid = await env.DB.prepare("SELECT 1 FROM emerald_orders WHERE user_id=? AND status IN ('paid','refunded')")
      .bind(args.userId).first();
    if (paid) return {ok:false, status:409, code:"starter_used", message:"This pack is for first purchases only."};
    const pending = await env.DB.prepare(
      "SELECT o.order_id, o.mor_checkout_session_id, s.checkout_url, s.expires_at FROM emerald_orders o JOIN starter_sessions s ON s.order_id=o.order_id WHERE o.user_id=? AND o.sku_code='emerald_10' AND o.status='created'"
    ).bind(args.userId).first<{order_id:string; mor_checkout_session_id:string; checkout_url:string; expires_at:string|null}>();
    if (pending) {
      if (!pending.expires_at || !(Date.parse(pending.expires_at) <= Date.now())) {
        return {ok:true, orderId:pending.order_id, sessionId:pending.mor_checkout_session_id,
          checkoutUrl:pending.checkout_url, expiresAt:pending.expires_at, sku:pack.sku};
      }
      await env.DB.prepare("UPDATE emerald_orders SET status='failed' WHERE order_id=? AND status='created'")
        .bind(pending.order_id).run();
    }
  }
  const inserted = await env.DB.prepare(
    `INSERT INTO emerald_orders (
       order_id, user_id, sku_code, amount_cents, emeralds_granted, currency, status,
       payment_provider, created_at
     ) ${starter ? "SELECT ?, ?, ?, ?, ?, 'USD', 'created', 'waffo_pancake', ? WHERE NOT EXISTS (SELECT 1 FROM emerald_orders WHERE user_id=? AND status IN ('paid','refunded')) ON CONFLICT DO NOTHING" : "VALUES (?, ?, ?, ?, ?, 'USD', 'created', 'waffo_pancake', ?)"}`,
  )
    .bind(orderId, args.userId, pack.sku, pack.amountCents, pack.emeralds, now, ...(starter ? [args.userId] : []))
    .run();

  if (starter && !inserted.meta.changes) {
    return {ok:false, status:409, code:"starter_pending", message:"Please check your existing order."};
  }
  const body: Record<string, unknown> = {
    productId,
    storeId,
    currency: "USD",
    language: "en",
    successUrl: args.successUrl + (args.successUrl.includes("?") ? "&" : "?") + "order=" + encodeURIComponent(orderId),
    expiresInSeconds: 3600,
    orderMerchantExternalId: orderId,
    metadata: { sku_code: pack.sku, skingen_order_id: orderId },
    priceSnapshot: {
      amount: pack.amountUsd,
      taxIncluded: false,
      taxCategory: EMERALD_TAX_CATEGORY,
    },
  };
  if (args.buyerEmail) body.buyerEmail = args.buyerEmail;

  // Resolve the payment platform secrets (PAYMENT_MERCHANT_ID /
  // PAYMENT_PRIVATE_KEY, legacy WAFFO_* fallback) for the signed Waffo call.
  const res = await waffoSignedPost(
    {
      WAFFO_MERCHANT_ID: paymentMerchantId(env),
      WAFFO_PRIVATE_KEY: paymentPrivateKey(env),
    },
    CREATE_SESSION_PATH,
    body,
    { fetch: deps.fetch },
  ).catch(() => null);
  if (!res?.ok) {
    await env.DB.prepare(`UPDATE emerald_orders SET status = 'failed' WHERE order_id = ?`).bind(orderId).run();
    return {
      ok: false,
      status: 502,
      code: "checkout_unavailable",
      message: "Checkout could not be started. Please try again shortly.",
    };
  }
  const root = res.json && typeof res.json === "object" ? (res.json as Record<string, unknown>) : null;
  const data = root && root.data && typeof root.data === "object" ? (root.data as Record<string, unknown>) : root;
  const sessionId = data && typeof data.sessionId === "string" ? data.sessionId : "";
  const checkoutUrl = data && typeof data.checkoutUrl === "string" ? data.checkoutUrl : "";
  const expiresAt = data && typeof data.expiresAt === "string" ? data.expiresAt : null;
  if (!sessionId || !checkoutUrl) {
    await env.DB.prepare(`UPDATE emerald_orders SET status = 'failed' WHERE order_id = ?`).bind(orderId).run();
    return {
      ok: false,
      status: 502,
      code: "checkout_unavailable",
      message: "Checkout could not be started. Please try again shortly.",
    };
  }
  await env.DB.prepare(`UPDATE emerald_orders SET mor_checkout_session_id = ? WHERE order_id = ?`)
    .bind(sessionId, orderId)
    .run();
  if (starter) await env.DB.prepare("INSERT INTO starter_sessions VALUES (?, ?, ?)")
    .bind(orderId, checkoutUrl, expiresAt).run();
  return { ok: true, orderId, sessionId, checkoutUrl, expiresAt, sku: pack.sku };
}
