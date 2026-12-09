import { useEffect, useState } from "react";
import StaticPage from "./StaticPage";
import pricingHtml from "../content/pricing.html?raw";
import { getSession } from "../lib/api";

type PackSku = "emerald_20" | "emerald_100";

export default function PricingPage() {
  const [status, setStatus] = useState<"loading" | "closed" | "test_open" | "signed_out">("loading");
  const [busy, setBusy] = useState<PackSku | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const s = await getSession();
        if (cancelled) return;
        if (s.payments?.status === "test_open") {
          if (s.subject?.subject_type === "user") setStatus("test_open");
          else setStatus("signed_out");
        } else setStatus("closed");
      } catch {
        if (!cancelled) setStatus("closed");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (status !== "test_open" && status !== "signed_out") return;
    const root = document.querySelector(".pricing-grid");
    if (!root) return;
    const buttons = root.querySelectorAll<HTMLButtonElement>("button.btn-primary");
    buttons.forEach((btn) => {
      const card = btn.closest<HTMLElement>("[data-sku]");
      const sku = (card?.getAttribute("data-sku") || "") as PackSku;
      btn.disabled = false;
      btn.removeAttribute("aria-disabled");
      if (status === "signed_out") {
        btn.textContent = "Sign in to buy";
        btn.onclick = () => {
          window.location.href = "/login?next=/pricing";
        };
      } else {
        btn.textContent = "Buy";
        btn.onclick = async () => {
          if (!sku || busy) return;
          setBusy(sku);
          setNote(null);
          try {
            const res = await fetch("/api/payments/checkout", {
              method: "POST",
              headers: { "content-type": "application/json" },
              credentials: "same-origin",
              body: JSON.stringify({ sku_code: sku }),
            });
            const body = (await res.json()) as { ok?: boolean; checkout_url?: string; error?: { message?: string } };
            if (!res.ok || !body.checkout_url) {
              setNote(body.error?.message || "Checkout could not be started.");
              return;
            }
            window.location.href = body.checkout_url;
          } catch {
            setNote("Checkout could not be started.");
          } finally {
            setBusy(null);
          }
        };
      }
    });
    const cta = document.querySelector(".pricing-cta-note");
    if (cta) {
      cta.innerHTML =
        status === "signed_out"
          ? "<strong>Preview test checkout.</strong> Sign in with Google to buy a pack. No real charges in test mode."
          : "<strong>Preview test checkout.</strong> Packs use Waffo Pancake test mode. No real charges.";
    }
  }, [status, busy]);

  return (
    <>
      <StaticPage body={pricingHtml} />
      {note ? (
        <p className="prose" style={{ margin: "0 auto 2rem", maxWidth: "40rem", color: "#a33" }} role="alert">
          {note}
        </p>
      ) : null}
    </>
  );
}
