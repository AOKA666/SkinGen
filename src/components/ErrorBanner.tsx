import { useEffect, useRef } from "react";
import { track } from "../lib/site-events";
import { Link } from "react-router-dom";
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

  const quotaModal =
    paymentPrompt ||
    Boolean(globalError && isRemainingEmpty(remaining) && isQuotaExhaustedMessage(globalError.message));
  const guest = remaining?.kind !== "gems";

  const wasVisible = useRef(false);
  useEffect(() => {
    if (quotaModal && !wasVisible.current) {
      track("paywall_shown", { reason: "quota", moment: "quota", guest });
    }
    wasVisible.current = quotaModal;
  }, [quotaModal, guest]);

  if (quotaModal) {
    return (
      <div className="gem-short-overlay" role="alertdialog" aria-modal="true" aria-label="Generation limit reached">
        <div className="gem-short-modal">
          <p className="gem-short-title">{guest ? "This month's free generation is used up" : "You're out of Emeralds"}</p>
          <p>
            {guest ? "Get 1 free Emerald on your first Google sign-in. Each successful generation costs 1 Emerald."
              : "Buy an Emerald pack to keep generating skins. One-time purchase, no subscription."}
          </p>
          <div className="btn-row">
            <Link
              className="btn btn-primary"
              to={guest ? "/login?reason=quota" : "/pricing"}
              onClick={() => {
                track("cta_click", {
                  source: "quota",
                  moment: "quota",
                  action: guest ? "sign_in" : "buy_emeralds",
                  target: guest ? "login" : "pricing",
                  guest,
                });
                closePaymentPrompt();
                dismissErrorBanner();
              }}
            >
              {guest ? "Sign in with Google" : "Buy Emeralds"}
            </Link>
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
