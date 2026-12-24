import { useEffect, useState } from "react";
import {
  GENERATING_REFUND_NOTE,
  GENERATING_TIPS,
  formatElapsed,
  generatingStageIndex,
  generatingStagesForSource,
  generatingStatusCopy,
  type GeneratingSource,
} from "../lib/generating-progress";
import { getSkinStyle, type SkinStyleId } from "@shared/skin-styles";

const TIP_ROTATE_MS = 7000;
const TIP_PAUSE_AFTER_CLICK_MS = 14000;

/** Blocky Minecraft character silhouette (4 cols x 6 rows) rendered as pulsing CSS cells. */
const SILHOUETTE_CELLS: ReadonlyArray<{ col: number; row: number; delay: number }> = [
  // Head (2x2 centered)
  { col: 2, row: 1, delay: 0 },
  { col: 3, row: 1, delay: 1 },
  { col: 2, row: 2, delay: 2 },
  { col: 3, row: 2, delay: 3 },
  // Arms + torso (4x2)
  { col: 1, row: 3, delay: 2 },
  { col: 2, row: 3, delay: 1 },
  { col: 3, row: 3, delay: 0 },
  { col: 4, row: 3, delay: 3 },
  { col: 1, row: 4, delay: 3 },
  { col: 2, row: 4, delay: 2 },
  { col: 3, row: 4, delay: 1 },
  { col: 4, row: 4, delay: 0 },
  // Legs (2x2 centered)
  { col: 2, row: 5, delay: 0 },
  { col: 3, row: 5, delay: 2 },
  { col: 2, row: 6, delay: 1 },
  { col: 3, row: 6, delay: 3 },
];

export function GeneratingStage({
  elapsedSec,
  source,
  style = "classic",
}: {
  elapsedSec: number;
  source: GeneratingSource;
  style?: SkinStyleId;
}) {
  const stages = generatingStagesForSource(source);
  const activeStage = generatingStageIndex(elapsedSec, source);
  const styleDef = getSkinStyle(style);
  const [tipIndex, setTipIndex] = useState(0);
  const [pausedUntil, setPausedUntil] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (Date.now() < pausedUntil) return;
      setTipIndex((i) => (i + 1) % GENERATING_TIPS.length);
    }, TIP_ROTATE_MS);
    return () => window.clearInterval(id);
  }, [pausedUntil]);

  const tip = GENERATING_TIPS[tipIndex]!;
  const selectTip = (next: number) => {
    setTipIndex((next + GENERATING_TIPS.length) % GENERATING_TIPS.length);
    setPausedUntil(Date.now() + TIP_PAUSE_AFTER_CLICK_MS);
  };

  return (
    <div className="generating-stage" role="status" aria-live="polite">
      <div className="gen-pixel-loader" aria-hidden="true">
        {SILHOUETTE_CELLS.map((cell) => (
          <span
            key={`${cell.col}-${cell.row}`}
            className={`gen-pixel-cell d-${cell.delay}`}
            style={{ gridColumn: cell.col, gridRow: cell.row }}
          />
        ))}
      </div>

      <div className="gen-stage-head">
        <span className="stage-elapsed">{formatElapsed(elapsedSec)}</span>
        {styleDef.id !== "classic" && (
          <span className="gen-style-pill">{styleDef.label} style</span>
        )}
        <p className="stage-progress-copy">{generatingStatusCopy(elapsedSec, source)}</p>
      </div>

      <ol className="gen-stage-steps" aria-label="Generation progress">
        {stages.map((stage, idx) => {
          const state = idx < activeStage ? "done" : idx === activeStage ? "active" : "todo";
          return (
            <li key={stage.label} className={`gen-stage-step is-${state}`}>
              <span className="gen-stage-dot" aria-hidden="true">
                {state === "done" ? "✓" : idx + 1}
              </span>
              <span className="gen-stage-label">{stage.label}</span>
            </li>
          );
        })}
      </ol>

      <p className="gen-refund-note">{GENERATING_REFUND_NOTE}</p>

      <div className="gen-tip-card" aria-label="Tips while you wait">
        <div className="gen-tip-top">
          <span className="gen-tip-kicker">Tip {tipIndex + 1} / {GENERATING_TIPS.length}</span>
          <div className="gen-tip-controls">
            <button
              type="button"
              className="gen-tip-btn"
              aria-label="Previous tip"
              onClick={() => selectTip(tipIndex - 1)}
            >
              ‹
            </button>
            <button
              type="button"
              className="gen-tip-btn"
              aria-label="Next tip"
              onClick={() => selectTip(tipIndex + 1)}
            >
              ›
            </button>
          </div>
        </div>
        <p className="gen-tip-title">{tip.title}</p>
        <p className="gen-tip-body">{tip.body}</p>
        <div className="gen-tip-dots" role="tablist" aria-label="Choose tip">
          {GENERATING_TIPS.map((item, idx) => (
            <button
              key={item.title}
              type="button"
              role="tab"
              aria-selected={idx === tipIndex}
              aria-label={item.title}
              className={`gen-tip-dot${idx === tipIndex ? " is-on" : ""}`}
              onClick={() => selectTip(idx)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
