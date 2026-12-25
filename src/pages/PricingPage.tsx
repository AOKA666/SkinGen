import { track } from "../lib/site-events";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import StaticPage from "./StaticPage";
import pricingHtml from "../content/pricing.html?raw";
import { apiErrorMessage, getGemBalance, getSession, safeVisitorErrorMessage } from "../lib/api";
import { applySession, clearGlobalError, reportGlobalError } from "../lib/workbench-store";
import { EmeraldIcon } from "../components/EmeraldIcon";

type PackSku = "emerald_20" | "emerald_100";
type CheckoutStatus = "loading" | "closed" | "open" | "signed_out";

type CatalogPack = {
  sku: PackSku;
  amountCents: number;
  amountUsd: string;
  emeralds: number;
  productName: string;
};

type CatalogResponse = {
  ok?: boolean;
  packs?: CatalogPack[];
  error?: { code?: string; message?: string };
};

const PUBLIC_CATALOG: CatalogPack[] = [
  { sku: "emerald_20", amountCents: 500, amountUsd: "5.00", emeralds: 20, productName: "20 Emeralds" },
  { sku: "emerald_100", amountCents: 1500, amountUsd: "15.00", emeralds: 100, productName: "100 Emeralds" },
];

function isPackSku(value: string): value is PackSku {
  return value === "emerald_20" || value === "emerald_100";
}

function formatUsd(amount: string): string {
  const amountNumber = Number(amount);
  return Number.isFinite(amountNumber) ? `$${amountNumber.toFixed(2)}` : `$${amount}`;
}

function sanitizeReturnTo(raw: string | null): string | null {
  if (!raw || !raw.startsWith("/")) return null;
  if (raw.startsWith("//") || raw.includes("://") || raw.startsWith("/api/")) return null;
  return raw;
}

export default function PricingPage() {
  const [params] = useSearchParams();
  // Guests arriving from the generator's quota interception carry their
  // original in-app path here (?next=…) so sign-in returns them to that flow
  // instead of dropping context; default stays this page.
  const returnTo = sanitizeReturnTo(params.get("next")) || "/pricing";
  const checkoutSuccess = params.get("checkout") === "success";
  const [status, setStatus] = useState<CheckoutStatus>("loading");
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [packs, setPacks] = useState<CatalogPack[]>(PUBLIC_CATALOG);
  const [busy, setBusy] = useState<PackSku | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [askSignIn, setAskSignIn] = useState(false);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const priceViewSent = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [sessionResponse, catalogResponse] = await Promise.all([
          getSession(),
          fetch("/api/payments/catalog", { credentials: "same-origin" }).then(async (res) => {
            const body = (await res.json()) as CatalogResponse;
            if (!res.ok) {
              throw new Error(
                body.error?.code
                  ? apiErrorMessage(body.error.code, body.error.message)
                  : body.error?.message && /^[\x20-\x7E]+$/.test(body.error.message)
                    ? body.error.message
                    : "The purchase catalog could not be loaded. Please try again in a moment.",
              );
            }
            return body;
          }),
        ]);
        if (cancelled) return;
        clearGlobalError();
        if (!checkoutSuccess) {
          applySession(sessionResponse);
          setWalletBalance(getGemBalance(sessionResponse));
        }

        const serverPacks = catalogResponse.packs?.filter((pack) => isPackSku(pack.sku));
        if (serverPacks?.length) setPacks(serverPacks);

        const isSignedIn = sessionResponse.subject?.subject_type === "user";
        setSignedIn(isSignedIn);
        const paymentStatus = sessionResponse.payments?.status;
        if (paymentStatus === "open" || paymentStatus === "test_open") {
          setStatus(isSignedIn ? "open" : "signed_out");
        } else {
          setStatus("closed");
        }
      } catch (err) {
        // Leave availability undecided: both pack buttons stay purchasable and
        // the checkout endpoint itself reports any closure as a clear error.
        if (!cancelled) {
          reportGlobalError(
            safeVisitorErrorMessage(err, "The purchase catalog could not be loaded. Please try again in a moment."),
            () => window.location.reload(),
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (checkoutSuccess || status === "loading" || priceViewSent.current) return;
    priceViewSent.current = true;
    track("price_view", {
      moment: "pricing",
      signed_in: signedIn ?? status === "open",
      checkout_status: status === "open" ? "open" : status === "signed_out" ? "signed_out" : "closed",
    });
  }, [checkoutSuccess, status, signedIn]);

  const orderId = params.get("order");
  const [round, setRound] = useState(0);
  const [receipt, setReceipt] = useState({ status: "checking", credited: 0 });
  useEffect(() => {
    if (!checkoutSuccess) return;
    const controller = new AbortController();
    let timer = 0;
    let attempts = 0;
    const show = (status: string, credited = 0) => {
      if (!controller.signal.aborted) setReceipt({ status, credited });
    };
    async function check() {
      if (!orderId) return show("unknown");
      try {
        const response = await fetch("/api/payments/order?id=" + encodeURIComponent(orderId), {
          cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        });
        if (response.status === 401) return show("login");
        if (response.status === 404) return show("unknown");
        if (!response.ok) throw new Error("Order unavailable");
        const result = await response.json() as { status: string; credited: number };
        if (controller.signal.aborted) return;
        if (result.status === "paid") {
          show("paid", result.credited);
          setWalletBalance(null);
          const updated = await getSession().catch(() => null);
          if (updated && !controller.signal.aborted) {
            applySession(updated);
            setWalletBalance(getGemBalance(updated));
          }
          return;
        }
        if (result.status === "failed" || result.status === "refunded") return show(result.status);
      } catch {
        if (controller.signal.aborted) return;
      }
      if (++attempts >= 14) return show("pending");
      timer = window.setTimeout(check, attempts < 4 ? 2000 : 5000);
    }
    show("checking");
    void check();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [checkoutSuccess, orderId, round]);

  useEffect(() => {
    const root = document.querySelector(".pricing-grid");
    if (!root) return;

    const cards = root.querySelectorAll<HTMLElement>("[data-sku]");
    cards.forEach((card) => {
      const sku = card.getAttribute("data-sku") || "";
      const pack = packs.find((candidate) => candidate.sku === sku);
      const button = card.querySelector<HTMLButtonElement>("button.btn-primary");
      if (!pack || !button) return;

      const price = card.querySelector<HTMLElement>(".price-amount");
      if (price) price.textContent = `${formatUsd(pack.amountUsd)}`;
      card.setAttribute("data-price", (pack.amountCents / 100).toFixed(2));
      card.setAttribute("data-product-name", pack.productName);
      card.setAttribute("aria-label", `${pack.productName} for ${formatUsd(pack.amountUsd)}`);

      const count = card.querySelector<HTMLElement>(".gem-count");
      if (count) count.textContent = String(pack.emeralds);

      const startCheckout = async (checkoutPack: CatalogPack) => {
        if (busy) return;
        const isGuest = signedIn === null ? status === "signed_out" : !signedIn;
        track("cta_click", {
          source: "pricing",
          moment: "pricing",
          action: "start_checkout",
          target: "checkout",
          plan: checkoutPack.sku,
          plan_id: checkoutPack.sku,
          offer_id: checkoutPack.sku,
          guest: isGuest,
        });
        if (status === "signed_out") {
          // Checkout is gated on Google sign-in: show the English sign-in
          // prompt instead of starting checkout. The Google link keeps
          // /pricing as the return path to this purchase entry.
          setNote(null);
          setAskSignIn(true);
          return;
        }

        setBusy(pack.sku);
        setNote(null);
        setAskSignIn(false);
        try {
          const res = await fetch("/api/payments/checkout", {
            method: "POST",
            headers: { "content-type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({ sku_code: pack.sku }),
          });
          const body = (await res.json()) as { ok?: boolean; checkout_url?: string; error?: { code?: string; message?: string } };
          if (body.error?.code === "auth_required") {
            // The session is not a signed-in user: show the same sign-in
            // prompt instead of continuing toward checkout.
            setNote(null);
            setAskSignIn(true);
            return;
          }
          if (!res.ok || !body.checkout_url) {
            reportGlobalError(
              body.error?.code
                ? apiErrorMessage(body.error.code, body.error.message)
                : "Checkout could not be started. Please try again in a moment.",
              () => void startCheckout(checkoutPack),
            );
            return;
          }
          window.location.href = body.checkout_url;
        } catch {
          reportGlobalError(
            "Checkout could not be started. Please try again in a moment.",
            () => void startCheckout(checkoutPack),
          );
        } finally {
          setBusy(null);
        }
      };
      button.onclick = () => void startCheckout(pack);

      if (checkoutSuccess && ["checking", "pending"].includes(receipt.status)) {
        button.disabled = true;
        button.textContent = "Awaiting confirmation";
      } else if (busy === pack.sku) {
        button.disabled = true;
        button.setAttribute("aria-disabled", "true");
        button.textContent = "Starting checkout…";
      } else {
        // Packs are always purchasable from this page: signed-in visitors go
        // straight to checkout, and any server-side closure surfaces as a
        // clear error message instead of a permanently disabled button.
        button.disabled = false;
        button.removeAttribute("aria-disabled");
        button.textContent = status === "signed_out" ? "Sign in to buy" : "Buy once";
      }
    });

    const cta = document.querySelector(".pricing-cta-note");
    if (cta) {
      cta.innerHTML =
        status === "signed_out"
          ? "<strong>Sign in to buy.</strong> Packs are one-time purchases with no subscription or auto-renewal."
          : status === "open"
            ? "<strong>Checkout is open.</strong> Packs are one-time purchases with no subscription or auto-renewal."
            : "<strong>Packs are one-time purchases</strong> with no subscription or auto-renewal.";
    }
  }, [status, signedIn, busy, packs, checkoutSuccess, receipt.status]);

  // Checkout failures render above the static pricing content; bring the
  // message into view immediately so the visitor actually sees it.
  useEffect(() => {
    if (note || askSignIn) document.querySelector("[role='alert']")?.scrollIntoView({ block: "center" });
  }, [note, askSignIn]);

  return (
    <>
      {checkoutSuccess ? (
        <div className={receipt.status === "paid" ? "callout callout-ok" : "callout callout-warn"} role="status" style={{ margin: "1.25rem auto 1.5rem", maxWidth: "40rem" }}>
          <p className="title">
            <EmeraldIcon size={20} /> {receipt.status === "paid" ? "Payment confirmed" :
              receipt.status === "failed" ? "Checkout failed" :
              receipt.status === "refunded" ? "Payment refunded" :
              receipt.status === "login" ? "Sign in to check your purchase" :
              receipt.status === "unknown" ? "Order unavailable" :
              receipt.status === "pending" ? "Payment not yet confirmed" : "Checking payment..."}
          </p>
          <p>
            {receipt.status === "paid" ? (
              <>{receipt.credited} Emeralds added to your wallet.
                {walletBalance !== null && <> Current balance: <strong>{walletBalance}</strong>.</>}
              </>
            ) : receipt.status === "login" ? "Use the Google account you used at checkout."
              : receipt.status === "unknown" ? "We could not find this order for your account. Contact support if you were charged."
              : receipt.status === "failed" || receipt.status === "refunded" ? "Contact support if you have questions about this order."
              : "Please do not pay again. Your Emeralds will appear automatically once payment is confirmed."}
          </p>
          <div className="btn-row">
            {receipt.status === "paid" && walletBalance === null && <button className="btn" onClick={() => setRound(n => n + 1)}>Refresh balance</button>}
            {receipt.status === "login" && <Link className="btn" to={"/login?next=" + encodeURIComponent("/pricing?" + params.toString())}>Sign in</Link>}
            {["pending", "unknown"].includes(receipt.status) && <button className="btn" onClick={() => setRound(n => n + 1)}>Check again</button>}
            {!["checking", "paid"].includes(receipt.status) && <Link className="btn" to="/contact">Contact support</Link>}
            <Link className="btn btn-primary" to="/">
              Back to the generator
            </Link>
          </div>
        </div>
      ) : null}
      {askSignIn ? (
        <div className="callout callout-warn" role="alert" style={{ margin: "0 auto 2rem", maxWidth: "40rem" }}>
          <p className="title">Sign in to buy</p>
          <p>
            Google sign-in is required before checkout. After you sign in, you will return to where you left off —
            including an interrupted generation, if you came here from the free-quota notice.
          </p>
          <div className="btn-row">
            <a
              className="btn btn-primary"
              href={`/api/auth/google?next=${encodeURIComponent(returnTo)}`}
              onClick={() =>
                track("cta_click", {
                  source: "pricing",
                  moment: "pricing",
                  action: "sign_in",
                  target: "login",
                  guest: true,
                })
              }
            >
              Sign in with Google
            </a>
            <a
              className="btn"
              href={`/login?next=${encodeURIComponent(returnTo)}`}
              onClick={() =>
                track("cta_click", {
                  source: "pricing",
                  moment: "pricing",
                  action: "sign_in",
                  target: "login",
                  guest: true,
                })
              }
            >
              Go to sign-in
            </a>
          </div>
        </div>
      ) : null}
      <StaticPage body={pricingHtml} />
    </>
  );
}
