import { useEffect, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { getSession } from "../lib/api";
import { AccountMenu, navUserLabel } from "./AccountMenu";
import { useSpaAnchorNavigation } from "../lib/spa-navigate";
import AnalyticsTags from "./AnalyticsTags";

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
      <nav className="nav" aria-label="Primary navigation" lang="en">
        <Link className="brand" to="/">
          <img src="/assets/logo/mark-16.png" width={16} height={16} alt="" />
          <span className="brand-name">SkinGen</span>
        </Link>
        <div className="nav-links">
          <NavLink to="/how-to-apply">How to apply</NavLink>
          <NavLink to="/faq">FAQ</NavLink>
          <NavLink to="/pricing">Pricing</NavLink>
          <NavLink to="/contact">Contact</NavLink>
          {signedIn ? (
            <AccountMenu userLabel={userLabel} onSignedOut={() => setSignedIn(false)} />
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
    <footer className="footer" lang="en">
      <div className="wrap">
        <p>
          Public contact: hello@skingenerator.site.
        </p>
        <div className="footer-links">
          <Link to="/privacy">Privacy</Link>
          <Link to="/terms">Terms</Link>
          <Link to="/cookies">Cookies</Link>
          <Link to="/acceptable-use">Acceptable use</Link>
          <Link to="/pricing">Pricing</Link>
          <Link to="/contact">Contact</Link>
          <Link to="/about">About</Link>
        </div>
        <p className="footer-disclaimer">
          SkinGen is not an official Minecraft product and is not affiliated with Mojang or Microsoft.
        </p>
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
  useSpaAnchorNavigation();
  return (
    <>
      {/* Owner analytics tags, production builds only, renders nothing. */}
      <AnalyticsTags />
      <Skip />
      <Nav />
      {children}
      <Footer />
    </>
  );
}
