import { clearGlobalError, runGlobalRetry, useWorkbench } from "../lib/workbench-store";

/**
 * Global醒目 error banner, mounted once by InnerChrome on every page.
 * Driven by the shared workbench-store globalError state, so every failure
 * path (generate, upload/import, download, checkout, account load) shows the
 * same fixed, unmissable banner: large red text + one-click Retry that
 * re-runs the failed action. Dismiss clears it without retrying.
 *
 * The backend copyright soft_notice renders through the same prominent fixed
 * banner (never grey small text). It stays non-blocking: dismissing it does
 * not touch the running generation, and Retry simply dismisses the notice.
 */
export default function ErrorBanner() {
  const { globalError, softNotice } = useWorkbench();
  const notice = globalError ?? (softNotice ? { message: softNotice.message, retry: () => clearGlobalError() } : null);
  return (
    <>
      {notice ? (
        <div className="global-error-banner" role={globalError ? "alert" : "status"}>
          <p className="global-error-text">{notice.message}</p>
          <div className="btn-row">
            <button type="button" className="btn btn-primary" onClick={runGlobalRetry}>
              Retry
            </button>
            <button type="button" className="btn" onClick={clearGlobalError}>
              Dismiss
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
