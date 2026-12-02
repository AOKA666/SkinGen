import { useState } from "react";
import {
  PRESETS,
  assembleSpecBlobs,
  randomSpec,
  type SkinSpec,
} from "../lib/param-skin-client";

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
      setError(err instanceof Error ? err.message : "这些参数无法应用。");
    }
  };

  return (
    <div className="param-design">
      <p className="param-design-lead">
        可以从预设或随机形象开始。64×64 皮肤按官方 Minecraft UV 规则绘制，而不是由 AI 直接画展开贴图。
      </p>
      <div className="param-preset-row" role="group" aria-label="形象预设">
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
        <button type="button" className="btn" disabled={busy} onClick={() => void apply(randomSpec(), "随机皮肤")}>
          随机
        </button>
      </div>
      <div className="param-json-actions">
        <label className="param-guides">
          <input
            type="checkbox"
            checked={showGuides}
            onChange={(e) => setShowGuides(e.target.checked)}
          />
          显示 UV 调试图
        </label>
      </div>
      {error ? <p className="param-error">{error}</p> : null}
      {showGuides && debugUrl ? (
        <figure className="param-debug-sheet">
          <img src={debugUrl} width={256} height={256} alt="带面部颜色和角标的 UV 调试图" />
          <figcaption>
            这张 UV 调试图仅供对照。面部颜色和品红/青色角标来自与绘制可穿皮肤相同的官方 U.rect
            映射。下载的始终是可穿皮肤，不是这张调试图。
          </figcaption>
        </figure>
      ) : null}
    </div>
  );
}
