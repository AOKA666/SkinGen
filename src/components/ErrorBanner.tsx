import { useStarter } from "../lib/use-starter";
import { useEffect, useRef, useState } from "react";
import { track } from "../lib/site-events";
import { Link } from "react-router-dom";
import { googleAuthUrlForPack, startPackCheckout, type PackSku } from "../lib/checkout";
import {
  closePaymentPrompt,
  dismissErrorBanner,
  isRemainingEmpty,
  runGlobalRetry,
  useWorkbench,
} from "../lib/workbench-store";

function isQuotaExhaustedMessage(message: string): boolean {
  return /used all|out of|free generation|no emeralds left|network has used|used this month|buy (gems|emeralds)|free guest/i.test(
    message,
  );
}

function isAuthFailure(message: string): boolean {
  // Quota/checkout copy is never an identity failure, even when it mentions
  // signing in as the next step — judge auth only on real auth wording.
  if (/quota|generation|emerald|pricing|out of|used all|this month|network/i.test(message)) return false;
  return /sign in|session|identity|log ?in/i.test(message);
}

export default function ErrorBanner() {
  const { globalError, softNotice, remaining, paymentPrompt } = useWorkbench();
  const [buyingSku, setBuyingSku] = useState<PackSku | null>(null);
  const [buyError, setBuyError] = useState<string | null>(null);

  const quotaModal =
    paymentPrompt ||
    Boolean(globalError && isRemainingEmpty(remaining) && isQuotaExhaustedMessage(globalError.message));
  const guest = remaining?.kind !== "gems";

  const wasVisible = useRef(false);
  const showStarter = useStarter(Boolean(quotaModal));
  useEffect(() => {
    if (quotaModal && !wasVisible.current) {
      setBuyingSku(null);
      setBuyError(null);
      track("paywall_shown", { reason: "quota", moment: "quota", guest });
    }
    wasVisible.current = quotaModal;
  }, [quotaModal, guest]);

  const handleDirectBuy = async (sku: PackSku) => {
    if (buyingSku) return;
    setBuyingSku(sku);
    setBuyError(null);
    const result = await startPackCheckout(sku, {
      source: "quota",
      moment: "quota",
      guest: false,
    });
    if (!result.ok) {
      setBuyingSku(null);
      setBuyError(result.message);
    }
  };

  if (quotaModal) {
    const returnHere = typeof window !== "undefined" ? window.location.pathname || "/" : "/";
    return (
      <div className="gem-short-overlay" role="alertdialog" aria-modal="true" aria-label="Generation limit reached">
        <div className="gem-short-modal">
          <p className="gem-short-title">{guest ? "This month's free generation is used up" : "You're out of Emeralds"}</p>
          <p>
            {guest
              ? "Sign in with Google to get 1 extra free Emerald right away, or pick a one-time pack (10 skins for $0.99 on your first purchase)."
              : "Pick a one-time Emerald pack to keep generating immediately. Credits never expire and failed generations auto-refund."}
          </p>
          {buyError ? (
            <p className="callout callout-error" role="alert" style={{ margin: "0 0 12px" }}>
              {buyError}
            </p>
          ) : null}
          {guest ? (
            <div className="btn-row">
              <a
                className="btn btn-primary"
                href={`/api/auth/google?next=${encodeURIComponent(returnHere)}`}
                onClick={() => {
                  track("quota_sign_in", {
                    source: "quota",
                    moment: "quota",
                    action: "sign_in",
                    target: "google_auth",
                    guest: true,
                  });
                }}
              >
                Sign in with Google (+1 free)
              </a>
              {showStarter ? (<a
                className="btn"
                href={import.meta.env.VITE_PACK_PREVIEW === "1" ? "/pricing?review=emerald_10" : googleAuthUrlForPack("emerald_10")}
                onClick={() => {
                  track("cta_click", {
                    source: "quota",
                    moment: "quota",
                    action: "start_checkout",
                    target: "checkout",
                    plan: "emerald_10",
                    plan_id: "emerald_10",
                    offer_id: "emerald_10",
                    guest: true,
                  });
                }}
              >
                First purchase · 10 Emeralds — $0.99
              </a>) : <Link className="btn" to="/pricing">View packs</Link>}
              <button
                type="button"
                className="btn"
                onClick={() => {
                  closePaymentPrompt();
                  dismissErrorBanner();
                }}
              >
                Not now
              </button>
            </div>
          ) : (
            <>
              <div className="btn-row gem-short-packs">
                {showStarter && (<button
                  type="button"
                  className="btn btn-primary"
                  disabled={buyingSku !== null}
                  onClick={() => void handleDirectBuy("emerald_10")}
                >
                  {buyingSku === "emerald_10" ? "Starting checkout…" : "10 Emeralds — $0.99 · First purchase"}
                </button>)}
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={buyingSku !== null}
                  onClick={() => void handleDirectBuy("emerald_20")}
                >
                  {buyingSku === "emerald_20" ? "Starting checkout…" : "20 Emeralds — $5"}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={buyingSku !== null}
                  onClick={() => void handleDirectBuy("emerald_100")}
                >
                  {buyingSku === "emerald_100" ? "Starting checkout…" : "100 Emeralds — $15"}
                </button>
              </div>
              <div className="btn-row" style={{ marginTop: "8px" }}>
                <Link
                  className="btn"
                  to="/pricing"
                  onClick={() => {
                    closePaymentPrompt();
                    dismissErrorBanner();
                  }}
                >
                  Compare packs
                </Link>
                <button
                  type="button"
                  className="btn"
                  disabled={buyingSku !== null}
                  onClick={() => {
                    closePaymentPrompt();
                    dismissErrorBanner();
                  }}
                >
                  Not now
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  const notice = globalError ?? (softNotice ? { message: softNotice.message, retry: undefined } : null);
  const auth = notice != null && globalError != null && isAuthFailure(notice.message);
  return (
    <>
      {notice ? (
        <div className="global-error-banner" role={globalError ? "alert" : "status"}>
          <p className="global-error-text">{notice.message}</p>
          {auth && (
            <p className="global-error-subtext">
              Your session could not be verified, so the request was rejected. Retry the generation, or sign in and
              try again.
            </p>
          )}
          <div className="btn-row global-error-actions">
            {globalError?.retry && (
              <button type="button" className="btn btn-primary" onClick={runGlobalRetry}>
                Retry
              </button>
            )}
            {auth && (
              <Link className="btn btn-signin" to="/login?reason=auth" onClick={dismissErrorBanner}>
                Sign in
              </Link>
            )}
            <button type="button" className="btn" onClick={dismissErrorBanner}>
              Dismiss
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
