import { useEffect, useId, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { logoutSession, safeVisitorErrorMessage } from "../lib/api";
import { track } from "../lib/site-events";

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
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const signOutRef = useRef<HTMLButtonElement>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const menuId = useId();
  const visible = forceOpen || open || hover;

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
    track("sign_out_clicked");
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
