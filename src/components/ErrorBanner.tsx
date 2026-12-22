import { useEffect, useRef } from "react";
import { track } from "../lib/site-events";
import { Link } from "react-router-dom";
import {
  clearGlobalError,
  closePaymentPrompt,
  isRemainingEmpty,
  runGlobalRetry,
  useWorkbench,
} from "../lib/workbench-store";

/**
 * Global error banner, mounted once by InnerChrome on every page.
 *
 * Quota exhaustion is no longer an error at all: when the free generations
 * are used up, a centered payment reminder modal opens instead of any error
 * or warning strip. It carries exactly one copy line (free quota used up,
 * paid use required) and two actions: 去购买 (to the existing /pricing
 * checkout page) and dismiss. There is no sign-in-for-free-quota path any
 * more — quota can only be obtained by purchasing.
 *
 * All other failure paths keep the sticky red banner: large text + one-click
 * Retry (+ Sign in for real identity/401 failures only).
 *
 * The backend copyright soft_notice renders through the same prominent fixed
 * banner (never grey small text). It stays non-blocking: dismissing it does
 * not touch the running generation, and Retry simply dismisses the notice.
 */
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

  const wasVisible = useRef(false);
  useEffect(() => {
    if (quotaModal && !wasVisible.current) track("paywall_shown", { reason: "quota" });
    wasVisible.current = quotaModal;
  }, [quotaModal]);

  // Centered payment reminder for exhausted quota: never an error/warning
  // strip, never a sign-in-for-free-quota option. 去购买 goes to the
  // existing pricing/checkout page.
  if (quotaModal) {
    return (
      <div className="gem-short-overlay" role="alertdialog" aria-modal="true" aria-label="Free generations used up">
        <div className="gem-short-modal">
          <p className="gem-short-title">免费次数已用完，想继续使用请付费</p>
          <p>
            Your free generations are used up. Purchase Emerald gems on the pricing page to keep generating — packs
            are one-time purchases with no subscription.
          </p>
          <div className="btn-row">
            <Link
              className="btn btn-primary"
              to="/pricing"
              onClick={() => {
                track("cta_click", { source: "quota" });
                closePaymentPrompt();
                clearGlobalError();
              }}
            >
              去购买
            </Link>
            <button
              type="button"
              className="btn"
              onClick={() => {
                closePaymentPrompt();
                clearGlobalError();
              }}
            >
              Not now
            </button>
          </div>
        </div>
      </div>
    );
  }

  const notice = globalError ?? (softNotice ? { message: softNotice.message, retry: () => clearGlobalError() } : null);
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
            <button type="button" className="btn btn-primary" onClick={runGlobalRetry}>
              Retry
            </button>
            {auth && (
              <Link className="btn btn-signin" to="/login?reason=auth" onClick={clearGlobalError}>
                Sign in
              </Link>
            )}
            <button type="button" className="btn" onClick={clearGlobalError}>
              Dismiss
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
