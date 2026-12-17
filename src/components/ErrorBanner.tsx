import { clearGlobalError, runGlobalRetry, useWorkbench } from "../lib/workbench-store";

/**
 * Global醒目 error banner, mounted once by InnerChrome on every page.
 * Driven by the shared workbench-store globalError state, so every failure
 * path (generate, upload/import, download, checkout, account load) shows the
 * same fixed, unmissable banner: large red text + one-click Retry that
 * re-runs the failed action. Dismiss clears it without retrying.
 *
 * Also renders the backend copyright soft_notice as an ordinary grey light
 * hint: never fixed, never floating, never blocking the generate flow.
 */
export default function ErrorBanner() {
  const { globalError, softNotice } = useWorkbench();
  return (
    <>
      {softNotice ? (
        <p className="soft-notice" role="status">
          {softNotice.message}
        </p>
      ) : null}
      {globalError ? (
        <div className="global-error-banner" role="alert">
          <p className="global-error-text">{globalError.message}</p>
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
