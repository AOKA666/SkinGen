import { track } from "../lib/site-events";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import StaticPage from "./StaticPage";
import pricingHtml from "../content/pricing.html?raw";
import { apiErrorMessage, getGemBalance, getSession, safeVisitorErrorMessage } from "../lib/api";
import { isPackSku, PACK_LABELS, startPackCheckout, type PackSku } from "../lib/checkout";
import { applySession, clearGlobalError, reportGlobalError } from "../lib/workbench-store";
import { EmeraldIcon } from "../components/EmeraldIcon";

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
  checkoutOpen?: boolean;
  starterAvailable?: boolean;
  packs?: CatalogPack[];
  error?: { code?: string; message?: string };
};

const PUBLIC_CATALOG: CatalogPack[] = [
  { sku: "emerald_10", amountCents: 99, amountUsd: "0.99", emeralds: 10, productName: "10 Emeralds" },
  { sku: "emerald_20", amountCents: 500, amountUsd: "5.00", emeralds: 20, productName: "20 Emeralds" },
  { sku: "emerald_100", amountCents: 1500, amountUsd: "15.00", emeralds: 100, productName: "100 Emeralds" },
];

function formatUsd(amount: string): string {
  const amountNumber = Number(amount);
  return Number.isFinite(amountNumber) ? `$${amountNumber.toFixed(2)}` : `$${amount}`;
}

export default function PricingPage() {
  const [params] = useSearchParams();
  const preview = import.meta.env.VITE_PACK_PREVIEW === "1";
  const [starterAvailable, setStarterAvailable] = useState(false);
  const [review, setReview] = useState<PackSku | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const requested = params.get("review");
    if (preview && isPackSku(requested)) setReview(requested);
  }, [params, preview]);
  useEffect(() => {
    if (review) dialog.current?.showModal();
  }, [review]);
  const checkoutSuccess = params.get("checkout") === "success";
  const pendingBuyParam = params.get("buy");
  const pendingBuySku: PackSku | null = isPackSku(pendingBuyParam) ? pendingBuyParam : null;
  const welcomeGem = params.get("welcomeGem") === "1";
  const [status, setStatus] = useState<CheckoutStatus>("loading");
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [packs, setPacks] = useState<CatalogPack[]>(PUBLIC_CATALOG);
  const [busy, setBusy] = useState<PackSku | null>(null);
  const [resumingSku, setResumingSku] = useState<PackSku | null>(null);
  const [resumeError, setResumeError] = useState<string | null>(null);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const priceViewSent = useRef(false);
  const autoBuyStarted = useRef(false);

  useEffect(() => {
    // The read-only preview has no checkout dependency.
    if (preview) {
      setStatus("signed_out");
      return;
    }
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
        setStarterAvailable(Boolean(catalogResponse.starterAvailable));
        const paymentStatus = catalogResponse.checkoutOpen ? "open" : sessionResponse.payments?.status;
        if (paymentStatus === "open" || paymentStatus === "test_open") {
          setStatus(isSignedIn ? "open" : "signed_out");
        } else {
          setStatus("closed");
        }
      } catch (err) {
        if (!cancelled) {
          setStatus("closed");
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
      variant: "value_v1",
      moment: "pricing",
      signed_in: signedIn ?? status === "open",
      checkout_status: status === "open" ? "open" : status === "signed_out" ? "signed_out" : "closed",
    });
  }, [checkoutSuccess, status, signedIn]);

  // Auto-resume checkout immediately after Google OAuth when arriving via /pricing?buy=<sku>.
  useEffect(() => {
    if (checkoutSuccess || !pendingBuySku || status !== "open" || autoBuyStarted.current) return;
    if (preview) { setReview(pendingBuySku); return; }
    if (!packs.some(p => p.sku === pendingBuySku) || (pendingBuySku === "emerald_10" && !starterAvailable)) {
      setResumingSku(pendingBuySku);
      setResumeError("The Starter pack is unavailable for this account. Please choose a regular pack below.");
      return;
    }
    track("pack_checkout_resume", {plan:pendingBuySku});
    autoBuyStarted.current = true;
    // Strip ?buy= from the URL immediately so pressing Back from Waffo never re-triggers a loop.
    try {
      const cleaned = new URL(window.location.href);
      cleaned.searchParams.delete("buy");
      window.history.replaceState(null, "", cleaned.pathname + cleaned.search + cleaned.hash);
    } catch {
      /* ignore */
    }
    setResumingSku(pendingBuySku);
    setResumeError(null);
    setBusy(pendingBuySku);
    void startPackCheckout(pendingBuySku, {
      source: "pricing_resume",
      moment: "pricing",
      guest: false,
      skipCtaTrack: true,
    }).then((result) => {
      if (!result.ok) {
        setBusy(null);
        setResumeError(result.message);
      }
    });
  }, [checkoutSuccess, pendingBuySku, status]);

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
    const root = document.querySelector("#root .pricing-grid") ?? document.querySelector(".pricing-grid");
    if (!root) return;

    const cards = root.querySelectorAll<HTMLElement>("[data-sku]");
    cards.forEach((card) => {
      const sku = card.getAttribute("data-sku") || "";
      const pack = packs.find((candidate) => candidate.sku === sku);
      const button = card.querySelector<HTMLButtonElement>("button.btn-primary");
      card.hidden = !pack;
      if (!pack || !button) return;

      const price = card.querySelector<HTMLElement>(".price-amount");
      if (price) price.textContent = `${formatUsd(pack.amountUsd)}`;
      card.setAttribute("data-price", (pack.amountCents / 100).toFixed(2));
      card.setAttribute("data-product-name", pack.productName);
      card.setAttribute("aria-label", `${pack.productName} for ${formatUsd(pack.amountUsd)}`);

      const count = card.querySelector<HTMLElement>(".gem-count");
      if (count) count.textContent = String(pack.emeralds);

      button.removeAttribute("aria-label");
      const startCheckout = async (checkoutPack: CatalogPack) => {
        if (busy) return;
        if (preview) { setReview(checkoutPack.sku); return; }
        const isGuest = signedIn === null ? status === "signed_out" : !signedIn;
        track("pricing_pack_click", { variant: "value_v1", plan: checkoutPack.sku, guest: isGuest });
        setBusy(checkoutPack.sku);
        setResumeError(null);
        const result = await startPackCheckout(checkoutPack.sku, {
          source: "pricing",
          moment: "pricing",
          guest: isGuest,
        });
        if (!result.ok) {
          setBusy(null);
          reportGlobalError(result.message, () => void startCheckout(checkoutPack));
        }
      };
      button.onclick = () => void startCheckout(pack);

      if (checkoutSuccess && ["checking", "pending"].includes(receipt.status)) {
        button.disabled = true;
        button.textContent = "Awaiting confirmation";
      } else if (status === "loading") {
        button.disabled = true;
        button.setAttribute("aria-disabled", "true");
        button.textContent = "Checking availability…";
      } else if (!preview && (status === "closed" || (sku === "emerald_10" && !starterAvailable))) {
        button.disabled = true;
        button.textContent = "Currently unavailable";
      } else if (busy === pack.sku) {
        button.disabled = true;
        button.setAttribute("aria-disabled", "true");
        button.textContent = status === "signed_out" ? "Redirecting to Google…" : "Starting checkout…";
      } else {
        button.disabled = false;
        button.removeAttribute("aria-disabled");
        button.textContent = preview ? (sku === "emerald_10" ? "Review 10 for $0.99" : "Review pack") : status === "signed_out" ? "Continue with Google" : "Review purchase";
        button.setAttribute("aria-label", button.textContent + " for " + pack.productName + " at " + formatUsd(pack.amountUsd));
      }
    });

    const cta = document.querySelector("#root .pricing-cta-note") ?? document.querySelector(".pricing-cta-note");
    if (cta) {
      cta.innerHTML = preview ? "Preview only. Review a pack without paying or adding credits." :
        status === "signed_out"
          ? "Sign in with Google to review your pack at Waffo Checkout. You will not be charged until you confirm payment."
          : status === "open"
            ? "<strong>Checkout is open.</strong> Packs are one-time purchases with no subscription or auto-renewal."
            : "<strong>Packs are one-time purchases</strong> with no subscription or auto-renewal.";
    }
  }, [status, signedIn, busy, packs, preview, starterAvailable, checkoutSuccess, receipt.status]);

  useEffect(() => {
    if (resumeError) document.querySelector("[role='alert']")?.scrollIntoView({ block: "center" });
  }, [resumeError]);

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
      {resumingSku ? (
        <div className={resumeError ? "callout callout-error" : "callout callout-ok"} role={resumeError ? "alert" : "status"} style={{ margin: "1.25rem auto 1.5rem", maxWidth: "40rem" }}>
          <p className="title">
            <EmeraldIcon size={20} />{" "}
            {resumeError
              ? "Checkout could not start automatically"
              : `Opening checkout for ${PACK_LABELS[resumingSku].name} (${PACK_LABELS[resumingSku].price})…`}
          </p>
          <p>
            {resumeError
              ? resumeError
              : welcomeGem
                ? "Signed in! +1 free welcome Emerald was also added to your wallet. Redirecting to Waffo Checkout…"
                : "Signed in! Redirecting you straight to secure Waffo Checkout…"}
          </p>
          {resumeError && packs.some(p => p.sku === resumingSku) ? (
            <div className="btn-row">
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy !== null}
                onClick={() => {
                  setBusy(resumingSku);
                  setResumeError(null);
                  void startPackCheckout(resumingSku, {
                    source: "pricing_resume_retry",
                    moment: "pricing",
                    guest: false,
                  }).then((r) => {
                    if (!r.ok) {
                      setBusy(null);
                      setResumeError(r.message);
                    }
                  });
                }}
              >
                Retry checkout
              </button>
              <Link className="btn" to="/">Back to the generator</Link>
            </div>
          ) : null}
        </div>
      ) : null}
      <StaticPage body={pricingHtml} />
      {preview && <dialog className="pack-review" ref={dialog} onClose={() => setReview(null)}>
        {review && <>
          <h2>{PACK_LABELS[review].name} · {PACK_LABELS[review].price}</h2>
          <p>One-time purchase. No subscription.</p>
          {review === "emerald_10" && <p>First purchase only, once per Google account.</p>}
          <p>Preview only. No payment will be taken and no Emeralds will be added.</p>
          <button className="btn btn-primary" onClick={() => dialog.current?.close()}>Back to packs</button>
        </>}
      </dialog>}
    </>
  );
}
