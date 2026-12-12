import { useState } from "react";
import { Link } from "react-router-dom";
import { InnerChrome } from "../components/Layout";
import { ApiError, sendContact } from "../lib/api";
import { track } from "../lib/site-events";

export default function ContactPage() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "ok" | "err">("idle");
  const [err, setErr] = useState("");

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus("sending");
    setErr("");
    try {
      await sendContact({ email, message, topic: "waitlist" });
      track("contact_submitted", { topic: "waitlist" });
      setStatus("ok");
    } catch (error) {
      setStatus("err");
      setErr(
        error instanceof ApiError
          ? "The message could not be sent. Please try again in a moment."
          : "The message could not be sent. Please try again in a moment.",
      );
    }
  };

  return (
    <InnerChrome>
      <main id="main" className="wrap-narrow">
        <div className="page-head">
          <h1>Contact</h1>
        </div>
        <div className="prose">
          <h2>Email and form</h2>
          <p>
            The public contact address is hello@skingenerator.site. The form below stores your note so we can follow up.
            Chat or forum links are not an acceptable contact method for this site.
          </p>
          <form className="form" onSubmit={onSubmit}>
            <label>
              Your email <input type="email" name="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label>
              Your message <textarea name="message" required value={message} onChange={(e) => setMessage(e.target.value)} />
            </label>
            <button type="submit" className="btn btn-primary" disabled={status === "sending"}>
              Send message
            </button>
            {status === "ok" && (
              <p className="callout callout-ok">
                Your note was stored. We will follow up at the email you provided when we can. Public contact remains
                hello@skingenerator.site.
              </p>
            )}
            {status === "err" && <p className="callout callout-error">{err}</p>}
          </form>
          <h2>What to include in a complaint</h2>
          <p>
            If you are reporting a problem, include: a description of the issue, the page or file URL if you have one, why
            you have the right to make the request, and how we can reach you.
          </p>
          <h2>Waitlist for paid plans</h2>
          <p>
            Paid plans are not currently offered. If you want to be notified if a paid option opens, leave a message
            below. This is not a purchase, not a checkout, and not a subscription.
          </p>
          <p>
            <Link className="btn" to="/">
              Back to the generator
            </Link>
          </p>
        </div>
      </main>
    </InnerChrome>
  );
}
