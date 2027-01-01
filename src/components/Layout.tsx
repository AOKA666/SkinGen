import { useStarter } from "../lib/use-starter";
import tools from "../../shared/tools.json";
import { useEffect, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { getSession } from "../lib/api";
import { AccountMenu, navUserLabel } from "./AccountMenu";
import { useSpaAnchorNavigation } from "../lib/spa-navigate";
import { track, GEM_GRANT_EVENT, GEMS_SHORT_EVENT } from "../lib/site-events";
import { startPackCheckout, type PackSku } from "../lib/checkout";
import AnalyticsTags from "./AnalyticsTags";
import ErrorBanner from "./ErrorBanner";
import { EmeraldIcon } from "./EmeraldIcon";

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
          <details className="tool-menu" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false; }}>
            <summary>Tools ▾</summary>
            <div onClick={e => { e.currentTarget.closest("details")!.open = false; }}>
              <NavLink to="/">AI generator</NavLink>
              {tools.map(t => <NavLink key={t.path} to={t.path}>{t.label}</NavLink>)}
              <NavLink to="/how-to-apply">How to apply</NavLink>
              <NavLink to="/contact">Contact</NavLink>
            </div>
          </details>
          <NavLink to="/minecraft-skins">Skins</NavLink>
          <NavLink to="/faq">FAQ</NavLink>
          <NavLink to="/pricing">Pricing</NavLink>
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
          <Link to="/how-to-apply">How to apply</Link>
          <Link to="/faq">FAQ</Link>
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

/**
 * Global Emerald wallet feedback, mounted once by InnerChrome on every page:
 * an animated "+1 Emerald" toast for the one-time sign-in grant, and a
 * blocking "not enough gems" recharge overlay (first purchase: 10 for $0.99, regular: 20 for $5 / 100 for $15) when
 * a generation is blocked by the gem wallet.
 */
export function GemToast() {
  const [grants, setGrants] = useState<{ id: number; amount: number }[]>([]);
  const [shortInfo, setShortInfo] = useState<{ balance: number; cost: number } | null>(null);
  const showStarter = useStarter(Boolean(shortInfo !== null));
  const [buyingSku, setBuyingSku] = useState<PackSku | null>(null);
  const [buyError, setBuyError] = useState<string | null>(null);

  const handleDirectBuy = async (sku: PackSku) => {
    if (buyingSku) return;
    setBuyingSku(sku);
    setBuyError(null);
    const result = await startPackCheckout(sku, {
      source: "gems_short",
      moment: "gems_short",
      guest: false,
    });
    if (!result.ok) {
      setBuyingSku(null);
      setBuyError(result.message);
    }
  };

  useEffect(() => {
    const timers: number[] = [];
    const onGrant = (event: Event) => {
      const detail = (event as CustomEvent).detail as { amount?: unknown } | undefined;
      const amount = typeof detail?.amount === "number" && detail.amount > 0 ? detail.amount : 1;
      const id = Date.now() + Math.random();
      setGrants((current) => [...current, { id, amount }]);
      timers.push(
        window.setTimeout(() => {
          setGrants((current) => current.filter((item) => item.id !== id));
        }, 4200),
      );
    };
    const onShort = (event: Event) => {
      const detail = (event as CustomEvent).detail as { balance?: unknown; cost?: unknown } | undefined;
      setBuyingSku(null);
      setBuyError(null);
      track("paywall_shown", { reason: "gems_short", moment: "gems_short", guest: false });
      setShortInfo({
        balance: typeof detail?.balance === "number" ? detail.balance : 0,
        cost: typeof detail?.cost === "number" ? detail.cost : 1,
      });
    };
    window.addEventListener(GEM_GRANT_EVENT, onGrant);
    window.addEventListener(GEMS_SHORT_EVENT, onShort);
    return () => {
      window.removeEventListener(GEM_GRANT_EVENT, onGrant);
      window.removeEventListener(GEMS_SHORT_EVENT, onShort);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);

  return (
    <>
      <div className="gem-toast-region" aria-live="polite">
        {grants.map((grant) => (
          <div key={grant.id} className="gem-toast" role="status">
            <span className="gem-toast-icon" aria-hidden="true">
              <EmeraldIcon size={18} />
            </span>
            <span>
              +{grant.amount} Emerald{grant.amount === 1 ? "" : "s"} added to your wallet
            </span>
          </div>
        ))}
      </div>
      {shortInfo ? (
        <div className="gem-short-overlay" role="alertdialog" aria-modal="true" aria-label="Not enough Emerald gems">
          <div className="gem-short-modal">
            <p className="gem-short-title" style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <EmeraldIcon size={20} />
              <span>Not enough Emerald gems</span>
            </p>
            <p>
              Each custom skin costs {shortInfo.cost} Emerald gem{shortInfo.cost === 1 ? "" : "s"}, and your wallet
              has {shortInfo.balance}. Pick a prepaid pack to open checkout immediately — one-time purchase, never
              expires, failed generations auto-refunded.
            </p>
            {buyError ? (
              <p className="callout callout-error" role="alert" style={{ margin: "0 0 12px" }}>
                {buyError}
              </p>
            ) : null}
            <div className="btn-row gem-short-packs">
              {showStarter && (<button
                type="button"
                className="btn btn-primary"
                disabled={buyingSku !== null}
                onClick={() => void handleDirectBuy("emerald_10")}
              >
                {buyingSku === "emerald_10" ? "Starting checkout…" : "10 Emeralds — $0.99 · First purchase"}
              </button>)}
              <button
                type="button"
                className="btn btn-primary"
                disabled={buyingSku !== null}
                onClick={() => void handleDirectBuy("emerald_20")}
              >
                {buyingSku === "emerald_20" ? "Starting checkout…" : "20 Emeralds — $5.00"}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={buyingSku !== null}
                onClick={() => void handleDirectBuy("emerald_100")}
              >
                {buyingSku === "emerald_100" ? "Starting checkout…" : "100 Emeralds — $15.00"}
              </button>
            </div>
            <div className="btn-row" style={{ marginTop: "8px" }}>
              <Link className="btn" to="/pricing" onClick={() => setShortInfo(null)}>
                Pricing details
              </Link>
              <button type="button" className="btn" disabled={buyingSku !== null} onClick={() => setShortInfo(null)}>
                Not now
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

export function InnerChrome({ children }: { children: React.ReactNode }) {
  useSpaAnchorNavigation();
  return (
    <>
      {/* Owner analytics tags, production builds only, renders nothing. */}
      <AnalyticsTags />
      <ErrorBanner />
      <GemToast />
      <Skip />
      <Nav />
      {children}
      <Footer />
    </>
  );
}
