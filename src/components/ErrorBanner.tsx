import { Link } from "react-router-dom";
import { clearGlobalError, isRemainingEmpty, runGlobalRetry, useWorkbench } from "../lib/workbench-store";

/**
 * Global醒目 error banner, mounted once by InnerChrome on every page.
 * Rendered as a sticky viewport-top red strip (see .global-error-banner in
 * site.css) so it stays visible at any scroll position within 2s of a
 * failure. Driven by the shared workbench-store globalError state, so every
 * failure path (generate, upload/import, download, checkout, account load)
 * shows the same banner: large red text + one-click Retry. When the failure
 * is an identity/401 failure (auth_required or a session-expiry message), a
 * prominent Sign in action is added alongside Retry, with a short subtext
 * explaining the next step — the failure can never disappear silently.
 *
 * Quota exhaustion is its own single, concise notice: one short line (free
 * generations used up, 0 left) plus exactly two actions (sign in for the 1
 * free Emerald, or buy Emeralds). It never shows the identity subtext,
 * Retry, or Dismiss, so the free-limit state never stacks with the checkout
 * prompt or the auth copy. Dismissing is implicit: the actions clear the
 * state, and the same quota condition does not re-raise the banner.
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
  const { globalError, softNotice, remaining } = useWorkbench();

  // Single quota-exhausted notice: replaces (never stacks with) the generic
  // red banner, the identity subtext, and the yellow checkout callout.
  if (globalError && isRemainingEmpty(remaining) && isQuotaExhaustedMessage(globalError.message)) {
    const guest = remaining?.kind === "guest";
    return (
      <div className="global-error-banner is-quota" role="alert">
        <p className="global-error-text">Your free generations are used up — 0 left.</p>
        <div className="btn-row global-error-actions">
          {guest && (
            <Link className="btn btn-primary" to="/login?reason=quota" onClick={clearGlobalError}>
              Sign in — get 1 free Emerald
            </Link>
          )}
          <Link className="btn" to="/pricing" onClick={clearGlobalError}>
            Buy Emeralds
          </Link>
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
              try again — guests get a refreshed free session automatically.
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
