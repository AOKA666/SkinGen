import { useEffect, useId, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { getSession, getGemBalance, logoutSession, safeVisitorErrorMessage } from "../lib/api";
import { EmeraldIcon } from "./EmeraldIcon";

export function navUserLabel(displayName: string | null | undefined, emailHint: string | null | undefined): string {
  const name = (displayName || "").trim();
  if (name) return name;
  const hint = (emailHint || "").trim();
  if (hint) return hint;
  return "Signed in";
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
  // undefined = not loaded yet; null = no wallet (guest or unknown).
  const [gems, setGems] = useState<number | null | undefined>(undefined);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const signOutRef = useRef<HTMLButtonElement>(null);
  const leaveTimerRef = useRef<number | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const menuId = useId();
  const visible = forceOpen || open || hover;

  const cancelLeaveTimer = () => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  };

  useEffect(() => () => cancelLeaveTimer(), []);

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

  // Load the gem wallet lazily the first time the menu opens, so the balance
  // is real without adding a request to every page view.
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    getSession()
      .then((session) => {
        if (!cancelled) setGems(getGemBalance(session));
      })
      .catch(() => {
        if (!cancelled) setGems(null);
      });
    return () => {
      cancelled = true;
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
      setGems(null);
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
      onMouseEnter={() => {
        cancelLeaveTimer();
        setHover(true);
      }}
      onMouseLeave={() => {
        cancelLeaveTimer();
        leaveTimerRef.current = window.setTimeout(() => {
          setHover(false);
          leaveTimerRef.current = null;
        }, 180);
      }}
    >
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
          {typeof gems === "number" ? (
            <p
              style={{ margin: "0 0 8px", fontWeight: 600, display: "flex", alignItems: "center", gap: "6px" }}
              aria-label="Emerald gem balance"
            >
              <EmeraldIcon size={18} />
              <span>
                {gems} Emerald{gems === 1 ? "" : "s"}
              </span>
            </p>
          ) : null}
          <button type="button" role="menuitem" onClick={() => {
            setOpen(false);
            setHover(false);
            navigate("/account");
          }}>My skins</button>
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
