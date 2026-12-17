import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { InnerChrome } from "../components/Layout";
import { getSession } from "../lib/api";
import type { SessionResponse } from "@contracts/types";

const ERROR_COPY: Record<string, string> = {
  invalid_state: "That sign-in link expired or was not valid. You can try again, or continue as a guest.",
  invalid_oauth_state: "That sign-in link expired or was not valid. You can try again, or continue as a guest.",
  access_denied: "Google sign-in was cancelled. You can try again, or continue as a guest.",
  auth_failed: "Google sign-in did not complete. You can try again, or continue as a guest.",
  auth_not_configured: "Optional Google sign-in is temporarily unavailable. You can still generate and download as a guest.",
  auth_not_available: "Sign-in is temporarily unavailable. You can continue as a guest.",
  service_interrupted: "Sign-in was interrupted. Please try again, or continue as a guest.",
  internal_error: "Sign-in did not complete. Please try again, or continue as a guest.",
};

function safeNext(raw: string | null): string | null {
  if (!raw) return null;
  if (!raw.startsWith("/")) return null;
  if (raw.startsWith("//") || raw.includes("://") || raw.startsWith("/api/")) return null;
  return raw;
}

export default function LoginPage() {
  const [params] = useSearchParams();
  const errorKey = params.get("error") || "";
  const notice = ERROR_COPY[errorKey] || "";
  const next = safeNext(params.get("next"));
  // The generator's guest monthly-quota interception redirects here with a
  // reason marker; surface the upgrade path instead of a plain login form.
  const quotaExhausted = (params.get("reason") || "").includes("quota");
  const googleHref = next ? `/api/auth/google?next=${encodeURIComponent(next)}` : "/api/auth/google";
  const guestHref = next || "/";
  const pricingHref = next ? `/pricing?next=${encodeURIComponent(next)}` : "/pricing";
  const [session, setSession] = useState<SessionResponse | null>(null);

  useEffect(() => {
    getSession()
      .then(setSession)
      .catch(() => {
        /* optional */
      });
  }, []);

  const signedIn = session?.subject.subject_type === "user";

  return (
    <InnerChrome>
      <main id="main" className="wrap-narrow">
        <div className="page-head">
          <h1>Log in</h1>
        </div>
        <div className="prose">
          <p>
            Logging in is optional. You can generate, preview, edit, and download a clean PNG without an account. Optional
            Google sign-in is available. Cloud saving and in-account history are not live features and are not required for
            the core path.
          </p>
          {quotaExhausted ? (
            <div className="callout callout-warn" role="alert">
              <p className="title">You've used your 3 free guest generations this month</p>
              <p>
                Sign in with Google to keep going, or buy an emerald pack — after signing in you return exactly where you
                left off. Editing, previewing, and downloading your existing skins never require an account.
              </p>
            </div>
          ) : null}
          {signedIn ? (
            <p className="callout callout-ok">
              You are already signed in with Google
              {session?.subject.display_name ? ` as ${session.subject.display_name}` : ""}
              {session?.subject.email_hint ? ` (${session.subject.email_hint})` : ""}.{" "}
              <Link to="/">Continue to the generator</Link>.
            </p>
          ) : (
            <div className="btn-row auth-actions">
              <a className="btn btn-primary" href={googleHref}>
                Continue with Google
              </a>
              <Link className="btn" to={pricingHref}>
                Buy emeralds
              </Link>
              <Link className="btn" to={guestHref}>
                Continue as guest
              </Link>
            </div>
          )}
          {notice && <p className="callout">{notice}</p>}
        </div>
      </main>
    </InnerChrome>
  );
}
