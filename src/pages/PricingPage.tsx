import { track } from "../lib/site-events";
import { useEffect, useState } from "react";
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
  return Number.isFinite(amountNumber) ? `${amountNumber.toFixed(2)}` : `${amount}`;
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
  const [packs, setPacks] = useState<CatalogPack[]>(PUBLIC_CATALOG);
  const [busy, setBusy] = useState<PackSku | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [askSignIn, setAskSignIn] = useState(false);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);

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
        applySession(sessionResponse);
        setWalletBalance(getGemBalance(sessionResponse));

        const serverPacks = catalogResponse.packs?.filter((pack) => isPackSku(pack.sku));
        if (serverPacks?.length) setPacks(serverPacks);

        const paymentStatus = sessionResponse.payments?.status;
        if (paymentStatus === "open" || paymentStatus === "test_open") {
          setStatus(sessionResponse.subject?.subject_type === "user" ? "open" : "signed_out");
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

  // When returning from Waffo checkout (?checkout=success), re-poll session
  // briefly so newly credited Emeralds from the webhook appear right away.
  useEffect(() => {
    if (!checkoutSuccess) return;
    let cancelled = false;
    const timers = [2000, 5000].map((delay) =>
      window.setTimeout(() => {
        getSession()
          .then((s) => {
            if (cancelled) return;
            applySession(s);
            setWalletBalance(getGemBalance(s));
          })
          .catch(() => {
            /* ignore best-effort balance refresh */
          });
      }, delay),
    );
    return () => {
      cancelled = true;
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [checkoutSuccess]);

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
        track("cta_click", { plan: checkoutPack.sku });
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

      if (busy === pack.sku) {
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
  }, [status, busy, packs]);

  // Checkout failures render above the static pricing content; bring the
  // message into view immediately so the visitor actually sees it.
  useEffect(() => {
    if (note || askSignIn) document.querySelector("[role='alert']")?.scrollIntoView({ block: "center" });
  }, [note, askSignIn]);

  return (
    <>
      {checkoutSuccess ? (
        <div className="callout callout-ok" role="status" style={{ margin: "1.25rem auto 1.5rem", maxWidth: "40rem" }}>
          <p className="title" style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <EmeraldIcon size={20} />
            <span>Payment received</span>
          </p>
          <p>
            Thank you for your purchase! Your Emerald pack is credited automatically once payment confirmation finishes.
            {typeof walletBalance === "number" ? (
              <>
                {" "}Current balance: <strong>{walletBalance} Emerald{walletBalance === 1 ? "" : "s"}</strong>.
              </>
            ) : null}
          </p>
          <div className="btn-row">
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
            <a className="btn btn-primary" href={`/api/auth/google?next=${encodeURIComponent(returnTo)}`}>
              Sign in with Google
            </a>
            <a className="btn" href={`/login?next=${encodeURIComponent(returnTo)}`}>
              Go to sign-in
            </a>
          </div>
        </div>
      ) : null}
      <StaticPage body={pricingHtml} />
    </>
  );
}
