import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { InnerChrome } from "../components/Layout";
import { getSession, logoutSession } from "../lib/api";
import type { SessionResponse } from "@contracts/types";

export default function AccountPage() {
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    getSession()
      .then(setSession)
      .catch(() => setLoadError(true));
  }, []);

  const signedIn = session?.subject.subject_type === "user";

  async function onLogout() {
    if (busy) return;
    setBusy(true);
    try {
      await logoutSession();
      window.location.assign("/");
    } catch {
      setBusy(false);
    }
  }

  return (
    <InnerChrome>
      <main id="main" className="wrap-narrow">
        <div className="page-head">
          <h1>Account</h1>
        </div>
        <div className="prose">
          {loadError && (
            <p className="callout">
              The account page could not load the current session. You can still generate, preview, edit, and download as a
              guest from the homepage.
            </p>
          )}
          {!loadError && !session && <p>Checking your session…</p>}
          {session && signedIn && (
            <>
              <p>
                You are signed in with Google
                {session.subject.display_name ? ` as ${session.subject.display_name}` : ""}
                {session.subject.email_hint ? ` (${session.subject.email_hint})` : ""}.
              </p>
              <p>
                Optional cloud saving is not live. You can still generate, preview, edit, and download a clean PNG without
                any extra account step.
              </p>
              <div className="btn-row auth-actions">
                <button type="button" className="btn" onClick={onLogout} disabled={busy}>
                  {busy ? "Signing out…" : "Sign out"}
                </button>
                <Link className="btn btn-primary" to="/">
                  Back to the generator
                </Link>
              </div>
            </>
          )}
          {session && !signedIn && (
            <>
              <p>
                You are using SkinGen as a guest. Logging in is optional. You can generate, preview, edit, and download a
                clean PNG without an account. Optional cloud saving is not live.
              </p>
              <div className="btn-row auth-actions">
                <Link className="btn btn-primary" to="/login">
                  Continue with Google
                </Link>
                <Link className="btn" to="/">
                  Back to the generator
                </Link>
              </div>
            </>
          )}
        </div>
      </main>
    </InnerChrome>
  );
}
