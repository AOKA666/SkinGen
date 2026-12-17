import { useEffect, useId, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  EMERALD_GRANT_EVENT,
  EMERALD_INSUFFICIENT_EVENT,
  getSession,
  logoutSession,
  safeVisitorErrorMessage,
  type EmeraldGrantEventDetail,
} from "../lib/api";

export function navUserLabel(displayName: string | null | undefined, emailHint: string | null | undefined): string {
  const name = (displayName || "").trim();
  if (name) return name;
  const hint = (emailHint || "").trim();
  if (hint) return hint;
  return "Signed in";
}

function EmeraldIcon({ width = 12, height = 18 }: { width?: number; height?: number }) {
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

export function AccountMenu({
  userLabel,
  forceOpen = false,
  onSignedOut,
}: {
  userLabel: string;
  forceOpen?: boolean;
  onSignedOut?: () => void;
}) {
  const [hover, setHover] = useState(false);
  const [open, setOpen] = useState(forceOpen);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const signOutRef = useRef<HTMLButtonElement>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const menuId = useId();
  const visible = forceOpen || open || hover;
  const [emeraldBalance, setEmeraldBalance] = useState<number | null>(null);

  // Emerald chip for members: hydrate from /api/session, then follow the
  // grant-arrival and empty-balance events raised by the API client live.
  useEffect(() => {
    let cancelled = false;
    getSession()
      .then((session) => {
        if (cancelled) return;
        if (session.subject.subject_type === "user" && typeof session.emerald_balance === "number") {
          setEmeraldBalance(session.emerald_balance);
        }
      })
      .catch(() => {
        /* chip simply stays hidden */
      });
    const onGrant = (event: Event) => {
      const detail = (event as CustomEvent<EmeraldGrantEventDetail>).detail;
      if (detail && typeof detail.balanceAfter === "number") setEmeraldBalance(detail.balanceAfter);
    };
    const onEmpty = () => setEmeraldBalance(0);
    window.addEventListener(EMERALD_GRANT_EVENT, onGrant);
    window.addEventListener(EMERALD_INSUFFICIENT_EVENT, onEmpty);
    return () => {
      cancelled = true;
      window.removeEventListener(EMERALD_GRANT_EVENT, onGrant);
      window.removeEventListener(EMERALD_INSUFFICIENT_EVENT, onEmpty);
    };
  }, []);

  useEffect(() => {
    if (!visible) return;
    const onPointer = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setHover(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        setHover(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [visible]);

  async function onSignOut() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await logoutSession();
      setOpen(false);
      setHover(false);
      onSignedOut?.();
      const path = location.pathname;
      if (path === "/login" || path === "/account") {
        navigate("/", { replace: true });
      }
    } catch (err) {
      setBusy(false);
      setError(safeVisitorErrorMessage(err, "We could not sign you out. Please try again."));
    }
  }

  function onTriggerKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "Enter" || event.key === " " || event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      queueMicrotask(() => signOutRef.current?.focus());
    }
  }

  return (
    <div
      className="nav-account"
      ref={wrapRef}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {typeof emeraldBalance === "number" ? (
        <span
          className={`nav-emeralds${emeraldBalance === 0 ? " is-empty" : ""}`}
          title="Emerald balance"
          aria-label={`Emerald balance: ${emeraldBalance}`}
        >
          <EmeraldIcon />
          <b>{emeraldBalance}</b>
        </span>
      ) : null}
      <button
        type="button"
        className="nav-account-trigger"
        ref={triggerRef}
        aria-haspopup="menu"
        aria-expanded={visible}
        aria-controls={menuId}
        aria-label={userLabel}
        title={userLabel}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={onTriggerKeyDown}
      >
        {userLabel}
      </button>
      {visible && (
        <div className="nav-account-menu" id={menuId} role="menu">
          {error ? <p role="alert">{error}</p> : null}
          <button
            type="button"
            role="menuitem"
            ref={signOutRef}
            onClick={() => void onSignOut()}
            disabled={busy}
          >
            {busy ? "Signing out…" : "Sign out"}
          </button>
        </div>
      )}
    </div>
  );
}
