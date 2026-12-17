import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  PRESETS,
  assembleSpecBlobs,
  randomSpec,
  type SkinSpec,
} from "../lib/param-skin-client";
import { PARAM_PRESETS } from "../lib/presets";
import { useWorkbench } from "../lib/workbench-store";

function LockIcon() {
  return (
    <svg
      className="lock-icon"
      viewBox="0 0 16 16"
      width="14"
      height="14"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </svg>
  );
}

export function ParamDesignPanel({
  busy,
  onApply,
}: {
  busy: boolean;
  onApply: (result: { spec: SkinSpec; worn: Blob; debug: Blob; name: string }) => void;
}) {
  const [error, setError] = useState("");
  const [showGuides, setShowGuides] = useState(false);
  const [debugUrl, setDebugUrl] = useState<string | null>(null);
  const [loginGuideOpen, setLoginGuideOpen] = useState(false);
  // Session state rides the existing workbench store, so this panel unlocks
  // for members wherever it is mounted (homepage tool and /editor alike).
  const session = useWorkbench().session;
  const signedIn = session?.subject.subject_type === "user";
  const navigate = useNavigate();
  const location = useLocation();
  const nextPath = `${location.pathname}${location.search}`;
  const loginHref = `/login?next=${encodeURIComponent(nextPath)}`;
  const googleHref = `/api/auth/google?next=${encodeURIComponent(nextPath)}`;

  useEffect(() => {
    if (!loginGuideOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLoginGuideOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [loginGuideOpen]);

  const openLoginGuide = () => setLoginGuideOpen(true);

  const apply = async (input: unknown, name: string) => {
    setError("");
    try {
      const result = await assembleSpecBlobs(input);
      setDebugUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(result.debug);
      });
      onApply({ ...result, name });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Those parameters could not be applied.");
    }
  };

  return (
    <div className="param-design">
      <p className="param-design-lead">
        Start from a preset or a random design. The 64×64 skin is painted from official Minecraft UV,
        not from an AI image atlas.
      </p>
      {!signedIn ? (
        <p className="param-lock-note">
          <LockIcon />
          <span>
            Preset looks are free for guests. Custom parameter skins are for signed-in members —{" "}
            <button type="button" className="linklike" onClick={openLoginGuide}>
              log in to unlock
            </button>
            .
          </span>
        </p>
      ) : null}
      <div className="param-preset-row" role="group" aria-label="Parameter presets">
        {PRESETS.map((preset) => (
          <button
            key={preset.name}
            type="button"
            className="btn param-preset"
            disabled={busy}
            onClick={() => void apply(preset.spec, preset.name)}
          >
            {preset.name}
          </button>
        ))}
        {PARAM_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="btn param-preset"
            disabled={busy}
            onClick={() => void apply(preset.spec, preset.name)}
          >
            {preset.name}
          </button>
        ))}
        <button
          type="button"
          className={`btn param-preset${signedIn ? "" : " is-locked"}`}
          disabled={busy}
          aria-disabled={signedIn ? undefined : true}
          title={signedIn ? "Random skin" : "Log in to design random custom skins"}
          onClick={() => (signedIn ? void apply(randomSpec(), "Random skin") : openLoginGuide())}
        >
          {signedIn ? null : <LockIcon />}
          Random
        </button>
      </div>
      <div className="param-json-actions">
        <label className="param-guides">
          <input
            type="checkbox"
            checked={showGuides}
            onChange={(e) => setShowGuides(e.target.checked)}
          />
          Show UV debug sheet
        </label>
      </div>
      {error ? <p className="param-error">{error}</p> : null}
      {showGuides && debugUrl ? (
        <figure className="param-debug-sheet">
          <img src={debugUrl} width={256} height={256} alt="UV debug sheet with face colors and corner marks" />
          <figcaption>
            UV debug sheet only. Face colors and magenta/cyan corners come from the same official U.rect mapping used to
            paint the wearable skin. Downloads stay the real skin, not this sheet.
          </figcaption>
        </figure>
      ) : null}
      {loginGuideOpen ? (
        <div className="login-guide-backdrop" onClick={() => setLoginGuideOpen(false)}>
          <div
            className="login-guide"
            role="dialog"
            aria-modal="true"
            aria-label="Log in to customize skins"
            onClick={(event) => event.stopPropagation()}
          >
            <h3>Log in to customize</h3>
            <p>
              Guests can apply every preset look for free. Designing custom parameter skins — including random
              designs — needs a signed-in account.
            </p>
            <div className="btn-row">
              <button type="button" className="btn btn-primary" autoFocus onClick={() => navigate(loginHref)}>
                Log in
              </button>
              <a className="btn" href={googleHref}>
                Continue with Google
              </a>
              <button type="button" className="btn btn-ghost" onClick={() => setLoginGuideOpen(false)}>
                Not now
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
