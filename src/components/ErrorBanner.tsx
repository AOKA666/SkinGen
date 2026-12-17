import { Link } from "react-router-dom";
import { clearGlobalError, runGlobalRetry, useWorkbench } from "../lib/workbench-store";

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
 * The backend copyright soft_notice renders through the same prominent fixed
 * banner (never grey small text). It stays non-blocking: dismissing it does
 * not touch the running generation, and Retry simply dismisses the notice.
 */
function isAuthFailure(message: string): boolean {
  return /sign in|session|identity|log ?in/i.test(message);
}

export default function ErrorBanner() {
  const { globalError, softNotice } = useWorkbench();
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
