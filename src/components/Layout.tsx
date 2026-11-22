import { Link, NavLink } from "react-router-dom";
import { DISCLAIMER } from "../lib/presets";

export function Nav({ current }: { current?: string }) {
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
          <NavLink to="/login" className="login">
            Log in
          </NavLink>
        </div>
      </nav>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <div className="wrap">
        <p className="footer-disclaimer">{DISCLAIMER}</p>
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

export function LegalNotice() {
  return (
    <section className="legal-notice" aria-label="Unofficial status">
      <div className="legal-notice-disclaimer" role="note">
        <div className="wrap">
          <p className="disclaimer-kicker">{DISCLAIMER}</p>
        </div>
      </div>
      <div className="legal-notice-adjacent">
        <div className="wrap">
          <p>
            SkinGen is an independent unofficial web tool, operated by [LEGAL_ENTITY] 【PENDING CONFIRMATION】. Contact:
            support@[DOMAIN] 【PENDING CONFIRMATION】 or <Link to="/contact">/contact</Link>. These addresses are
            placeholders, not confirmed live mailboxes.
          </p>
        </div>
      </div>
    </section>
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
