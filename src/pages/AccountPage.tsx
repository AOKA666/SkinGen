import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { InnerChrome } from "../components/Layout";
import { EmeraldIcon } from "../components/EmeraldIcon";
import { getSession, getGemBalance } from "../lib/api";
import { reportGlobalError } from "../lib/workbench-store";
import type { SessionResponse } from "@contracts/types";

/**
 * /account is where OAuth callbacks land. Guests are redirected to the
 * generator (the route stays unlinked); signed-in users see their wallet,
 * including the Emerald gems from the one-time sign-in grant.
 */
export default function AccountPage() {
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getSession()
      .then((s) => {
        if (cancelled) return;
        setSession(s);
        setLoaded(true);
      })
      .catch(() => {
        if (cancelled) return;
        setLoaded(true);
        reportGlobalError(
          "We could not load your account details. Please check your connection and try again.",
          () => window.location.reload(),
        );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!loaded) {
    return (
      <InnerChrome>
        <main id="main" className="wrap-narrow">
          <p className="helper">Loading your account…</p>
        </main>
      </InnerChrome>
    );
  }

  if (!session || session.subject.subject_type !== "user") {
    return <Navigate to="/" replace />;
  }

  const gems = getGemBalance(session);
  const grantClaimed = session.entitlement.gem_grant_claimed === true;

  return (
    <InnerChrome>
      <main id="main" className="wrap-narrow">
        <div className="page-head">
          <h1>Your account</h1>
        </div>
        <div className="prose">
          <p>
            Signed in with Google
            {session.subject.display_name ? ` as ${session.subject.display_name}` : ""}
            {session.subject.email_hint ? ` (${session.subject.email_hint})` : ""}.
          </p>
          <p className="callout callout-ok" style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
            <EmeraldIcon size={18} />
            <span>
              Emerald gems: <strong>{gems === null ? "—" : gems}</strong>
              {grantClaimed ? " — the one-time sign-in bonus gem is in your wallet." : ""}
            </span>
          </p>
          <p>
            Every custom skin generation uses one Emerald gem. Built-in preset skins stay free, and editing or
            importing a skin never costs a gem.
          </p>
          <p>
            <Link className="btn btn-primary" to="/">
              Back to the generator
            </Link>
          </p>
        </div>
      </main>
    </InnerChrome>
  );
}
