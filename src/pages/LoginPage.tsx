import { useState } from "react";
import { Link } from "react-router-dom";
import { InnerChrome } from "../components/Layout";

export default function LoginPage() {
  const [notice, setNotice] = useState("");
  return (
    <InnerChrome>
      <main id="main" className="wrap-narrow">
        <div className="page-head">
          <h1>Log in</h1>
        </div>
        <div className="prose">
          <p>
            Logging in is optional. You can generate, preview, edit, and download a clean PNG without an account. Optional
            account features, including any later cloud saving, are 【PENDING CONFIRMATION】 and are not required for the
            core path.
          </p>
          <p>Logging in is optional. You can generate and download without an account.</p>
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              setNotice(
                "Optional account sign-in is not live. You can generate, preview, edit, and download a clean PNG as a guest.",
              );
            }}
          >
            <label>
              Email <input type="email" autoComplete="username" />
            </label>
            <label>
              Password <input type="password" autoComplete="current-password" />
            </label>
            <div className="btn-row">
              <button type="submit" className="btn btn-primary">
                Log in
              </button>
              <Link className="btn" to="/">
                Continue as guest
              </Link>
            </div>
          </form>
          {notice && <p className="callout">{notice}</p>}
        </div>
      </main>
    </InnerChrome>
  );
}
