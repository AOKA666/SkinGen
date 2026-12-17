import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  PRESETS,
  assembleSpecBlobs,
  randomSpec,
  type SkinSpec,
} from "../lib/param-skin-client";
import { DEFAULT_PARAM_PRESETS } from "../lib/presets";
import { getSession } from "../lib/api";

function LockIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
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
  // Guests may use built-in presets only; custom parameter entry is locked.
  // undefined = session still loading (treated as locked until proven signed in).
  const [locked, setLocked] = useState(true);
  const [showLoginGuide, setShowLoginGuide] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getSession()
      .then((session) => {
        if (!cancelled) setLocked(session.subject.subject_type !== "user");
      })
      .catch(() => {
        if (!cancelled) setLocked(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const signInHref = `/login?next=${encodeURIComponent(
    typeof window !== "undefined" && window.location ? window.location.pathname || "/" : "/",
  )}`;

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

  /** Built-in presets stay free for guests; custom entry requires an account. */
  const guardCustom = (run: () => void) => {
    if (!locked) {
      run();
      return;
    }
    setShowLoginGuide(true);
  };

  return (
    <div className="param-design">
      <p className="param-design-lead">
        Start from a preset or a random design. The 64×64 skin is painted from official Minecraft UV,
        not from an AI image atlas.
      </p>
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
        {DEFAULT_PARAM_PRESETS.map((preset) => (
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
        {locked ? (
          <button
            type="button"
            className="btn param-lock-btn"
            aria-disabled="true"
            title="Sign in to use a random custom design"
            onClick={() => guardCustom(() => void apply(randomSpec(), "Random skin"))}
          >
            <LockIcon />
            Random
          </button>
        ) : (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void apply(randomSpec(), "Random skin")}
          >
            Random
          </button>
        )}
      </div>
      {locked ? (
        <p className="param-lock-note">
          <LockIcon /> Custom parameters need an account — built-in preset skins stay free.
        </p>
      ) : null}
      {showLoginGuide ? (
        <div className="param-login-guide callout" role="dialog" aria-label="Sign in to customize">
          <p>
            Custom parameters are an account feature. Sign in to design your own skin — your first
            sign-in includes a free Emerald gem.
          </p>
          <div className="btn-row">
            <Link className="btn btn-primary" to={signInHref}>
              Sign in to customize
            </Link>
            <button type="button" className="btn" onClick={() => setShowLoginGuide(false)}>
              Not now
            </button>
          </div>
        </div>
      ) : null}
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
    </div>
  );
}
