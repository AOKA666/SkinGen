import { useEffect, useRef, useState } from "react";
import { Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import AnalyticsTags from "./components/AnalyticsTags";
import Home from "./pages/Home";
import StaticPage from "./pages/StaticPage";
import PricingPage from "./pages/PricingPage";
import ContactPage from "./pages/ContactPage";
import LoginPage from "./pages/LoginPage";
import EditorPage from "./pages/EditorPage";
import {
  EMERALD_GRANT_EVENT,
  EMERALD_INSUFFICIENT_EVENT,
  getSession,
  type EmeraldGrantEventDetail,
} from "./lib/api";
import privacy from "./content/privacy.html?raw";
import terms from "./content/terms.html?raw";
import cookies from "./content/cookies.html?raw";
import acceptableUse from "./content/acceptable-use.html?raw";
import refund from "./content/refund.html?raw";
import faq from "./content/faq.html?raw";
import howToApply from "./content/how-to-apply.html?raw";
import imageToMinecraftSkin from "./content/image-to-minecraft-skin.html?raw";
import about from "./content/about.html?raw";
import notFound from "./content/not-found.html?raw";

/** Pixel emerald (same artwork as the pricing cards) for the overlays. */
function EmeraldIcon({ width = 40, height = 60 }: { width?: number; height?: number }) {
  return (
    <svg viewBox="0 0 16 24" width={width} height={height} shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      <path fill="#03311b" d="M4 0h8v2H4zM2 2h12v2H2zM0 4h16v16H0zM2 20h12v2H2zM4 22h8v2H4z" />
      <path fill="#0f8f45" d="M4 2h8v2H4zM2 4h12v16H2zM4 20h8v2H4z" />
      <path fill="#17ae52" d="M4 4h8v16H4z" />
      <path fill="#52e684" d="M4 2h8v2H4zM2 4h4v6H2zM10 4h4v4h-4z" />
      <path fill="#a8ffc6" d="M4 2h4v2H4zM2 4h2v3H2z" />
      <path fill="#ffffff" d="M4 4h2v2H4z" />
      <path fill="#0a6b34" d="M6 8h6v10H6zM2 14h4v4H2zM12 14h2v6h-2zM4 20h8v2H4z" />
      <path fill="#0b7f3b" d="M8 10h3v6H8z" />
      <path fill="#e8fff0" d="M9 6h2v2H9z" />
    </svg>
  );
}

/**
 * Global Emerald overlays raised by CustomEvents from the API client:
 * - EMERALD_GRANT_EVENT: a fresh grant/purchase landed on the ledger —
 *   "+N Emeralds added" toast with a drop-in gem animation, shown once per
 *   ledger event (deduped in the API client across remounts).
 * - EMERALD_INSUFFICIENT_EVENT: a generate was blocked by an empty balance —
 *   "Not enough Emeralds" modal with the $5 / 20 and $15 / 100 pack entries
 *   linking into /pricing checkout.
 */
function EmeraldOverlays() {
  const [grant, setGrant] = useState<(EmeraldGrantEventDetail & { at: number }) | null>(null);
  const [insufficient, setInsufficient] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Warm the session/Emerald cache and catch a fresh login grant no matter
    // which route the OAuth redirect landed on.
    void getSession().catch(() => undefined);
    const onGrant = (event: Event) => {
      const detail = (event as CustomEvent<EmeraldGrantEventDetail>).detail;
      if (!detail || !(detail.delta > 0)) return;
      setGrant({ ...detail, at: Date.now() });
    };
    const onInsufficient = () => setInsufficient(true);
    window.addEventListener(EMERALD_GRANT_EVENT, onGrant);
    window.addEventListener(EMERALD_INSUFFICIENT_EVENT, onInsufficient);
    return () => {
      window.removeEventListener(EMERALD_GRANT_EVENT, onGrant);
      window.removeEventListener(EMERALD_INSUFFICIENT_EVENT, onInsufficient);
    };
  }, []);

  useEffect(() => {
    if (!grant) return;
    const timer = window.setTimeout(() => setGrant(null), 8000);
    return () => window.clearTimeout(timer);
  }, [grant]);

  useEffect(() => {
    if (!insufficient) return;
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setInsufficient(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [insufficient]);

  return (
    <>
      {grant && (
        <div className="gem-toast" role="status" aria-live="polite" key={grant.at}>
          <span className="gem-toast-gem" aria-hidden="true">
            <EmeraldIcon width={30} height={45} />
          </span>
          <span className="gem-toast-copy">
            <strong>
              +{grant.delta} Emerald{grant.delta === 1 ? "" : "s"} added to your balance
            </strong>
            <span>1 Emerald = 1 AI generation. Ready to use now.</span>
          </span>
        </div>
      )}
      {insufficient && (
        <div className="gem-modal-backdrop" onClick={() => setInsufficient(false)}>
          <div
            className="gem-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="gem-modal-title"
            aria-describedby="gem-modal-copy"
            ref={dialogRef}
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
          >
            <span className="gem-modal-gem" aria-hidden="true">
              <EmeraldIcon />
            </span>
            <h3 id="gem-modal-title">Not enough Emeralds</h3>
            <p id="gem-modal-copy">
              Each AI generation costs 1 Emerald and your balance is 0. Pick a pack to keep generating — editing,
              previewing, and downloading stay free.
            </p>
            <div className="gem-modal-packs">
              <Link className="gem-pack" to="/pricing" onClick={() => setInsufficient(false)}>
                <span className="gem-pack-name">
                  <EmeraldIcon width={16} height={24} /> 20 Emeralds
                </span>
                <span className="gem-pack-price">$5</span>
                <span className="gem-pack-cta">Top up</span>
              </Link>
              <Link className="gem-pack gem-pack-popular" to="/pricing" onClick={() => setInsufficient(false)}>
                <span className="gem-pack-name">
                  <EmeraldIcon width={16} height={24} /> 100 Emeralds
                </span>
                <span className="gem-pack-price">$15</span>
                <span className="gem-pack-cta">Top up</span>
              </Link>
            </div>
            <button type="button" className="linklike" onClick={() => setInsufficient(false)}>
              Not now — back to the tool
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export default function App() {
  const location = useLocation();

  useEffect(() => {
    document.documentElement.lang = "en";
    document.documentElement.setAttribute("translate", "no");
    document.title = "SkinGen — Minecraft AI Skin Generator from Image";
  }, [location.pathname]);

  return (
    <>
      <AnalyticsTags />
      <EmeraldOverlays />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/how-to-apply" element={<StaticPage body={howToApply} />} />
        <Route path="/image-to-minecraft-skin" element={<StaticPage body={imageToMinecraftSkin} />} />
        <Route path="/faq" element={<StaticPage body={faq} />} />
        <Route path="/about" element={<StaticPage body={about} />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/privacy" element={<StaticPage body={privacy} />} />
        <Route path="/terms" element={<StaticPage body={terms} />} />
        <Route path="/cookies" element={<StaticPage body={cookies} />} />
        <Route path="/acceptable-use" element={<StaticPage body={acceptableUse} />} />
        <Route path="/pricing" element={<PricingPage />} />
        <Route path="/refund" element={<StaticPage body={refund} />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/account" element={<Navigate to="/" replace />} />
        <Route path="/editor" element={<EditorPage />} />
        <Route path="*" element={<StaticPage body={notFound} />} />
      </Routes>
    </>
  );
}
