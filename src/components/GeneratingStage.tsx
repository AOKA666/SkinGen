import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { GenerateProgressStage } from "@contracts/types";
import {
  GENERATING_REFUND_NOTE,
  GENERATING_TIPS,
  formatElapsed,
  generatingStagesForSource,
  generatingStatusCopy,
  resolveGeneratingStageIndex,
  type GeneratingSource,
} from "../lib/generating-progress";
import { getSkinStyle, type SkinStyleId } from "@shared/skin-styles";

const TIP_ROTATE_MS = 7000;
const TIP_PAUSE_AFTER_CLICK_MS = 14000;

type StylePalette = {
  hair: string;
  hat?: string;
  hatTrim?: string;
  shirt: string;
  shirtAlt: string;
  trim: string;
  pants: string;
  shoes: string;
  accent: string;
};

const STYLE_PALETTES: Record<SkinStyleId, StylePalette> = {
  classic: {
    hair: "#3c2b22",
    shirt: "#b63434",
    shirtAlt: "#22344f",
    trim: "#f4f2ec",
    pants: "#232933",
    shoes: "#8c9199",
    accent: "#e2712c",
  },
  christmas: {
    hair: "#3c2b22",
    hat: "#c72c2c",
    hatTrim: "#f5f4f0",
    shirt: "#c72c2c",
    shirtAlt: "#9e1f22",
    trim: "#f5f4f0",
    pants: "#b52628",
    shoes: "#362720",
    accent: "#e2b842",
  },
  movie: {
    hair: "#3c2b22",
    shirt: "#2aa8c8",
    shirtAlt: "#1f85a3",
    trim: "#4ec9e2",
    pants: "#2e497a",
    shoes: "#5c3d28",
    accent: "#2aa8c8",
  },
  dungeons: {
    hair: "#3c2b22",
    hat: "#c9ced6",
    hatTrim: "#e06bb0",
    shirt: "#9b232a",
    shirtAlt: "#72181f",
    trim: "#cfd4dc",
    pants: "#7e1d23",
    shoes: "#5d3f2a",
    accent: "#e06bb0",
  },
  halloween: {
    hair: "#3c2b22",
    hat: "#d96d1e",
    hatTrim: "#4e6d2c",
    shirt: "#473527",
    shirtAlt: "#31241b",
    trim: "#c9a342",
    pants: "#2f2c24",
    shoes: "#1e1c18",
    accent: "#d96d1e",
  },
};

function TipVisual({ index }: { index: number }) {
  if (index === 0) {
    return (
      <div className="gen-tip-visual" aria-hidden="true">
        <span className="tip-swatch" style={{ background: "#e2712c" }} />
        <span className="tip-swatch" style={{ background: "#2aa8c8" }} />
        <span className="tip-swatch" style={{ background: "#3c2b22" }} />
        <span className="tip-swatch" style={{ background: "#f2c9a6" }} />
        <span className="tip-chip">Free pixel editor</span>
      </div>
    );
  }
  if (index === 1) {
    return (
      <div className="gen-tip-visual" aria-hidden="true">
        <span className="tip-chip is-ok">PNG · 64×64</span>
        <span className="tip-chip">+ .mcpack</span>
        <span className="tip-chip">No watermark</span>
      </div>
    );
  }
  if (index === 2) {
    return (
      <div className="gen-tip-visual is-arms" aria-hidden="true">
        <div className="tip-arm-box">
          <svg viewBox="0 0 28 24" width="28" height="24" shapeRendering="crispEdges">
            <rect x="0" y="4" width="6" height="16" fill="#d96b27" />
            <rect x="7" y="4" width="14" height="16" fill="#2aa8c8" />
            <rect x="22" y="4" width="6" height="16" fill="#d96b27" />
          </svg>
          <span>Classic 4px</span>
        </div>
        <div className="tip-arm-box">
          <svg viewBox="0 0 28 24" width="28" height="24" shapeRendering="crispEdges">
            <rect x="2" y="4" width="4" height="16" fill="#d96b27" />
            <rect x="7" y="4" width="14" height="16" fill="#2aa8c8" />
            <rect x="22" y="4" width="4" height="16" fill="#d96b27" />
          </svg>
          <span>Slim 3px</span>
        </div>
      </div>
    );
  }
  return (
    <div className="gen-tip-visual" aria-hidden="true">
      <span className="tip-chip is-ok">✓ Java</span>
      <span className="tip-chip is-ok">✓ Bedrock PC / Mobile</span>
      <span className="tip-chip is-no">✕ Consoles</span>
    </div>
  );
}

function CraftingSkinPreview({
  stage,
  palette,
}: {
  stage: number;
  palette: StylePalette;
}) {
  const showBase = stage >= 1;
  const showOutfit = stage >= 2;
  const showFinish = stage >= 3;
  const skin = "#efc7a5";
  const skinShade = "#d9ab86";

  return (
    <div
      className={`gen-craft-wrap is-stage-${Math.min(3, stage)}`}
      style={{ ["--craft-accent" as string]: palette.accent }}
      aria-hidden="true"
    >
      {showFinish && (
        <>
          <span className="gen-spark s-1" />
          <span className="gen-spark s-2" />
          <span className="gen-spark s-3" />
          <span className="gen-spark s-4" />
        </>
      )}
      <svg className="gen-craft-svg" viewBox="0 0 16 26" width="84" height="136" shapeRendering="crispEdges">
        {/* Wireframe blueprint (always subtly visible at stage 0) */}
        <g className="craft-wire" fill="none" stroke="rgba(30,26,21,0.34)" strokeWidth="0.35" strokeDasharray="0.9 0.7">
          <rect x="4" y="2" width="8" height="8" rx="0.2" />
          <rect x="0.5" y="10" width="3.5" height="9" rx="0.2" />
          <rect x="4" y="10" width="8" height="9" rx="0.2" />
          <rect x="12" y="10" width="3.5" height="9" rx="0.2" />
          <rect x="4" y="19" width="3.9" height="6.5" rx="0.2" />
          <rect x="8.1" y="19" width="3.9" height="6.5" rx="0.2" />
        </g>

        {/* Layer 1: Head, hair, eyes & base body */}
        <g className={`craft-layer${showBase ? " is-on" : ""}`}>
          <rect x="4" y="2" width="8" height="8" fill={skin} />
          <rect x="4" y="9" width="8" height="1" fill={skinShade} />
          {/* Hair */}
          <rect x="4" y="2" width="8" height="2.4" fill={palette.hair} />
          <rect x="4" y="4" width="1.2" height="2" fill={palette.hair} />
          <rect x="10.8" y="4" width="1.2" height="2" fill={palette.hair} />
          {/* Eyes */}
          <rect x="5.4" y="5.8" width="1.4" height="1.2" fill="#f7f5f0" />
          <rect x="6.1" y="5.8" width="0.8" height="1.2" fill="#4f3524" />
          <rect x="9.2" y="5.8" width="1.4" height="1.2" fill="#f7f5f0" />
          <rect x="9.2" y="5.8" width="0.8" height="1.2" fill="#4f3524" />
          {/* Neutral base limbs */}
          <rect x="0.5" y="10" width="3.5" height="9" fill="#e7dfd0" />
          <rect x="4" y="10" width="8" height="9" fill="#ebe5d8" />
          <rect x="12" y="10" width="3.5" height="9" fill="#e7dfd0" />
          <rect x="4" y="19" width="3.9" height="6.5" fill="#d9d1c2" />
          <rect x="8.1" y="19" width="3.9" height="6.5" fill="#cfc7b7" />
        </g>

        {/* Layer 2: Style outfit blocks */}
        <g className={`craft-layer${showOutfit ? " is-on" : ""}`}>
          {/* Headgear trim (sits above forehead to preserve face) */}
          {palette.hat && <rect x="3.8" y="0.6" width="8.4" height="2.2" fill={palette.hat} />}
          {palette.hatTrim && <rect x="3.8" y="2.4" width="8.4" height="1.1" fill={palette.hatTrim} />}
          {/* Torso */}
          <rect x="4" y="10" width="8" height="9" fill={palette.shirt} />
          <rect x="4" y="10" width="2" height="9" fill={palette.shirtAlt} opacity="0.55" />
          <rect x="10" y="10" width="2" height="9" fill={palette.shirtAlt} opacity="0.55" />
          <rect x="7.1" y="10" width="1.8" height="7" fill={palette.trim} />
          {/* Belt / accent */}
          <rect x="4" y="16.8" width="8" height="1.2" fill="#2b211a" />
          <rect x="7.1" y="16.7" width="1.8" height="1.4" fill={palette.accent} />
          {/* Arms */}
          <rect x="0.5" y="10" width="3.5" height="6" fill={palette.shirt} />
          <rect x="0.5" y="15.2" width="3.5" height="1.1" fill={palette.trim} />
          <rect x="0.5" y="16.3" width="3.5" height="2.7" fill={skin} />
          <rect x="12" y="10" width="3.5" height="6" fill={palette.shirt} />
          <rect x="12" y="15.2" width="3.5" height="1.1" fill={palette.trim} />
          <rect x="12" y="16.3" width="3.5" height="2.7" fill={skin} />
          {/* Legs & shoes */}
          <rect x="4" y="19" width="3.9" height="4.6" fill={palette.pants} />
          <rect x="8.1" y="19" width="3.9" height="4.6" fill={palette.pants} />
          <rect x="4" y="23.6" width="3.9" height="1.9" fill={palette.shoes} />
          <rect x="8.1" y="23.6" width="3.9" height="1.9" fill={palette.shoes} />
        </g>

        {/* Layer 3: Subtle pixel highlight polish */}
        <g className={`craft-layer${showFinish ? " is-on" : ""}`}>
          <rect x="4.6" y="10.4" width="1.4" height="0.8" fill="#ffffff" opacity="0.28" />
          <rect x="10.2" y="10.4" width="1.2" height="0.8" fill="#ffffff" opacity="0.22" />
          <rect x="4.3" y="23.9" width="1.8" height="0.6" fill="#ffffff" opacity="0.25" />
          <rect x="8.4" y="23.9" width="1.8" height="0.6" fill="#ffffff" opacity="0.25" />
        </g>
      </svg>
      {stage < 3 && <span className="gen-craft-scan" />}
    </div>
  );
}

export function GeneratingStage({
  elapsedSec,
  source,
  style = "classic",
  isGuest = false,
  progressStage = null,
}: {
  elapsedSec: number;
  source: GeneratingSource;
  style?: SkinStyleId;
  isGuest?: boolean;
  progressStage?: GenerateProgressStage | null;
}) {
  const stages = generatingStagesForSource(source);
  const activeStage = resolveGeneratingStageIndex(elapsedSec, source, progressStage);
  const styleDef = getSkinStyle(style);
  const palette = STYLE_PALETTES[styleDef.id] ?? STYLE_PALETTES.classic;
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
      <CraftingSkinPreview stage={activeStage} palette={palette} />

      <div className="gen-stage-head">
        <div className="gen-stage-badges">
          <span className="stage-elapsed">{formatElapsed(elapsedSec)}</span>
          <span className="gen-step-badge">Step {activeStage + 1} / {stages.length}</span>
          {styleDef.id !== "classic" && (
            <span className="gen-style-pill">{styleDef.label} style</span>
          )}
        </div>
        <p className="stage-progress-copy">{generatingStatusCopy(elapsedSec, source, progressStage)}</p>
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
        <TipVisual index={tipIndex} />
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

      {isGuest && (
        <p className="gen-guest-nudge">
          Want more? Your first Google sign-in adds <strong>1 free Emerald</strong> · one-time packs <strong>$0.15–$0.25/skin</strong>, <Link to="/pricing">no subscription</Link>.
        </p>
      )}
    </div>
  );
}
