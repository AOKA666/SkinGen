import { useEffect, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { getSession } from "../lib/api";

function navUserLabel(displayName: string | null | undefined, emailHint: string | null | undefined): string {
  const name = (displayName || "").trim();
  if (name) return name;
  const hint = (emailHint || "").trim();
  if (hint) return hint;
  return "Signed in";
}

export function Nav({ current }: { current?: string }) {
  const [signedIn, setSignedIn] = useState(false);
  const [userLabel, setUserLabel] = useState("");
  useEffect(() => {
    getSession()
      .then((session) => {
        if (session.subject.subject_type === "user") {
          setSignedIn(true);
          setUserLabel(navUserLabel(session.subject.display_name, session.subject.email_hint));
        } else {
          setSignedIn(false);
          setUserLabel("");
        }
      })
      .catch(() => {
        setSignedIn(false);
        setUserLabel("");
      });
  }, []);
  void current;
  return (
    <header className="wrap">
      <nav className="nav" aria-label="Primary">
        <Link className="brand" to="/">
          <img src="/assets/logo/mark-16.png" width={16} height={16} alt="" />
          <span className="brand-name">SkinGen</span>
        </Link>
        <div className="nav-links">
          <NavLink to="/how-to-apply">How to apply</NavLink>
          <NavLink to="/faq">FAQ</NavLink>
          <NavLink to="/contact">Contact</NavLink>
          {signedIn ? (
            <NavLink to="/account" className="login nav-user" title={userLabel} aria-label={`Account, ${userLabel}`}>
              {userLabel}
            </NavLink>
          ) : (
            <NavLink to="/login" className="login">
              Log in
            </NavLink>
          )}
        </div>
      </nav>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <div className="wrap">
        <p>
          Operated by [LEGAL_ENTITY] 【PENDING CONFIRMATION】. Contact: support@[DOMAIN] / privacy@[DOMAIN]
          【PENDING CONFIRMATION】.
        </p>
        <div className="footer-links">
          <Link to="/privacy">Privacy</Link>
          <Link to="/terms">Terms</Link>
          <Link to="/cookies">Cookies</Link>
          <Link to="/acceptable-use">Acceptable use</Link>
          <Link to="/refund">Refund</Link>
          <Link to="/contact">Contact</Link>
          <Link to="/about">About</Link>
        </div>
        <p>© 2026 SkinGen</p>
      </div>
    </footer>
  );
}

export function Skip() {
  return (
    <a className="skip" href="#main">
      Skip to content
    </a>
  );
}

export function InnerChrome({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Skip />
      <Nav />
      {children}
      <Footer />
    </>
  );
}
