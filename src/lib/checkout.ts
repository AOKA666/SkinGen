import { apiErrorMessage } from "./api";
import { track } from "./site-events";

export type PackSku = "emerald_20" | "emerald_100";

export const PACK_LABELS: Record<PackSku, { name: string; price: string }> = {
  emerald_20: { name: "20 Emeralds", price: "$5.00" },
  emerald_100: { name: "100 Emeralds", price: "$15.00" },
};

export function isPackSku(value: string | null | undefined): value is PackSku {
  return value === "emerald_20" || value === "emerald_100";
}

/**
 * Direct Google OAuth URL that returns to /pricing?buy=<sku> so checkout
 * starts automatically the moment sign-in finishes (zero extra clicks).
 */
export function googleAuthUrlForPack(sku: PackSku): string {
  return `/api/auth/google?next=${encodeURIComponent(`/pricing?buy=${sku}`)}`;
}

export type CheckoutAttemptResult =
  | { ok: true; redirected: "checkout" | "google_auth" }
  | { ok: false; message: string };

/**
 * Start a one-time Emerald pack checkout from any paywall, modal, or pricing card.
 * - Guests go straight to Google OAuth with /pricing?buy=<sku> as return path.
 * - Signed-in users call POST /api/payments/checkout and redirect straight to Waffo.
 * - If the session expired (401 auth_required / login_required), falls back seamlessly
 *   to Google OAuth with /pricing?buy=<sku>.
 */
export async function startPackCheckout(
  sku: PackSku,
  opts: {
    source: string;
    moment: string;
    guest?: boolean;
    skipCtaTrack?: boolean;
  },
): Promise<CheckoutAttemptResult> {
  if (!opts.skipCtaTrack) {
    track("cta_click", {
      source: opts.source,
      moment: opts.moment,
      action: "start_checkout",
      target: "checkout",
      plan: sku,
      plan_id: sku,
      offer_id: sku,
      guest: Boolean(opts.guest),
    });
  }

  if (opts.guest) {
    window.location.href = googleAuthUrlForPack(sku);
    return { ok: true, redirected: "google_auth" };
  }

  try {
    const res = await fetch("/api/payments/checkout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ sku_code: sku }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      checkout_url?: string;
      error?: { code?: string; message?: string };
    };
    const code = body.error?.code;
    if (res.status === 401 || code === "auth_required" || code === "login_required") {
      window.location.href = googleAuthUrlForPack(sku);
      return { ok: true, redirected: "google_auth" };
    }
    if (!res.ok || !body.checkout_url) {
      return {
        ok: false,
        message: code
          ? apiErrorMessage(code, body.error?.message)
          : "Checkout could not be started. Please try again in a moment.",
      };
    }
    window.location.href = body.checkout_url;
    return { ok: true, redirected: "checkout" };
  } catch {
    return {
      ok: false,
      message: "Checkout could not be started. Please check your connection and try again.",
    };
  }
}
