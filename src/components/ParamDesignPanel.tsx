import { useEffect, useState } from "react";
import {
  PRESETS,
  assembleSpecBlobs,
  randomSpec,
  type SkinSpec,
} from "../lib/param-skin-client";
import { DEFAULT_PARAM_PRESETS } from "../lib/presets";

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

  useEffect(() => {
    return () => {
      if (debugUrl) URL.revokeObjectURL(debugUrl);
    };
  }, [debugUrl]);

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
        Start from a preset or a random design — no account needed. The 64×64 skin is painted from official Minecraft UV,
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
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => void apply(randomSpec(), "Random skin")}
        >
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
    </div>
  );
}
