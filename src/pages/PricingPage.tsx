import { useEffect, useState } from "react";
import StaticPage from "./StaticPage";
import pricingHtml from "../content/pricing.html?raw";
import { getSession, safeVisitorErrorMessage } from "../lib/api";
import { track } from "../lib/site-events";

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

export default function PricingPage() {
  const [status, setStatus] = useState<CheckoutStatus>("loading");
  const [packs, setPacks] = useState<CatalogPack[]>(PUBLIC_CATALOG);
  const [busy, setBusy] = useState<PackSku | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);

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
                  ? safeVisitorErrorMessage(body.error.code, body.error.message)
                  : body.error?.message && /^[\x20-\x7E]+$/.test(body.error.message)
                    ? body.error.message
                    : "The purchase catalog could not be loaded. Please try again in a moment.",
              );
            }
            return body;
          }),
        ]);
        if (cancelled) return;

        const serverPacks = catalogResponse.packs?.filter((pack) => isPackSku(pack.sku));
        if (serverPacks?.length) setPacks(serverPacks);
        setCatalogError(null);

        const paymentStatus = sessionResponse.payments?.status;
        if (paymentStatus === "open" || paymentStatus === "test_open") {
          setStatus(sessionResponse.subject?.subject_type === "user" ? "open" : "signed_out");
        } else {
          setStatus("closed");
        }
      } catch (err) {
        if (!cancelled) {
          setStatus("closed");
          setCatalogError(safeVisitorErrorMessage(err, "The purchase catalog could not be loaded. Please try again in a moment."));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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
      if (price) price.textContent = formatUsd(pack.amountUsd);
      card.setAttribute("data-price", (pack.amountCents / 100).toFixed(2));
      card.setAttribute("data-product-name", pack.productName);
      card.setAttribute("aria-label", `${pack.productName} for ${formatUsd(pack.amountUsd)}`);

      const count = card.querySelector<HTMLElement>(".gem-count");
      if (count) count.textContent = String(pack.emeralds);

      button.onclick = async () => {
        track("pricing_checkout_clicked", { sku: pack.sku });
        if (status === "signed_out") {
          window.location.href = "/login?next=/pricing";
          return;
        }
        if (status !== "open" || busy) return;

        setBusy(pack.sku);
        setNote(null);
        try {
          const res = await fetch("/api/payments/checkout", {
            method: "POST",
            headers: { "content-type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({ sku_code: pack.sku }),
          });
          const body = (await res.json()) as { ok?: boolean; checkout_url?: string; error?: { code?: string; message?: string } };
          if (!res.ok || !body.checkout_url) {
            setNote(
              body.error?.code
                ? safeVisitorErrorMessage(body.error.code, body.error.message)
                : "Checkout could not be started. Please try again in a moment.",
            );
            return;
          }
          window.location.href = body.checkout_url;
        } catch {
          setNote("Checkout could not be started.");
        } finally {
          setBusy(null);
        }
      };

      if (status === "open") {
        button.disabled = false;
        button.removeAttribute("aria-disabled");
        button.textContent = busy === pack.sku ? "Starting checkout…" : "Buy once";
      } else if (status === "signed_out") {
        button.disabled = false;
        button.removeAttribute("aria-disabled");
        button.textContent = "Sign in to buy";
      } else {
        button.disabled = true;
        button.setAttribute("aria-disabled", "true");
        button.textContent = status === "loading" ? "Checking availability…" : "Purchases unavailable";
      }
    });

    const cta = document.querySelector(".pricing-cta-note");
    if (cta) {
      cta.innerHTML =
        status === "open"
          ? "<strong>Checkout is open.</strong> Each pack is a one-time purchase with no subscription or auto-renewal."
          : status === "signed_out"
            ? "<strong>Sign in to buy.</strong> Checkout is open; each pack is a one-time purchase with no auto-renewal."
            : status === "loading"
              ? "<strong>Checking checkout availability…</strong> Packs are one-time purchases with no auto-renewal."
              : "<strong>Checkout is currently unavailable.</strong> Packs remain one-time purchases with no auto-renewal.";
    }
  }, [status, busy, packs]);

  return (
    <>
      <StaticPage body={pricingHtml} />
      {note || catalogError ? (
        <p className="prose" style={{ margin: "0 auto 2rem", maxWidth: "40rem", color: "#a33" }} role="alert">
          {note || catalogError}
        </p>
      ) : null}
    </>
  );
}
