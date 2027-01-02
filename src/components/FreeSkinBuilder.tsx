import { useMemo, useState } from "react";
import {
  DEFAULT_SPEC,
  ENUM,
  PRESETS,
  randomSpec,
  render,
  sanitize,
  type BangsSide,
  type BottomStyle,
  type DetailStyle,
  type EmblemStyle,
  type EyesStyle,
  type GlovesStyle,
  type HairAccSide,
  type HairAccStyle,
  type HairStyle,
  type HatStyle,
  type MouthStyle,
  type OvertopStyle,
  type ShadeStyle,
  type ShoesStyle,
  type SkinSpec,
  type SocksStyle,
  type TextureStyle,
  type TopStyle,
} from "@shared/param-skin/index.ts";
import { pixelsToPngBlob } from "../lib/param-skin-client";

type BuilderTab = "face" | "outfit" | "gear";

export type FreeBuilderPreset = {
  name: string;
  spec: Record<string, unknown>;
};

export const FREE_BUILDER_PRESETS: FreeBuilderPreset[] = [
  {
    name: "Hero (Cape)",
    spec: {
      slim: false,
      shade: "rich",
      skin: "#e3b38c",
      hair: { style: "short", color: "#191c26" },
      eyes: { style: "normal", color: "#2b6cb0" },
      mouth: "flat",
      hat: { style: "none", color: "#191c26", color2: "#ffffff" },
      top: {
        style: "bodysuit",
        color: "#1b5eb8",
        accent: "#c82328",
        detail: "emblem",
        emblem: "shield",
        extra: "#f2c429",
        cape: "#be1e28",
        gloves: false,
      },
      bottom: { style: "shorts", color: "#c82328", accent: "#ebc034" },
      shoes: { style: "boot", color: "#c82328" },
    },
  },
  {
    name: "Web Hero",
    spec: {
      slim: false,
      shade: "rich",
      hat: { style: "mask", color: "#c81d25", color2: "#16161e" },
      eyes: { style: "angled", color: "#f5f7fc" },
      hair: { style: "none", color: "#16161e" },
      mouth: "none",
      top: { style: "bodysuit", color: "#c81d25", accent: "#173b8f", detail: "web", emblem: "spider", extra: "#16161e" },
      bottom: { style: "jeans", color: "#173b8f", accent: "#c81d25" },
      shoes: { style: "boot", color: "#c81d25" },
    },
  },
  ...PRESETS,
];

const SKIN_SWATCHES = ["#fde2cf", "#f1c7a5", "#e3b38c", "#c98f66", "#9b6a47", "#6f4a33", "#4a3022"];
const HAIR_SWATCHES = ["#191c26", "#3d2b1f", "#7a4a2a", "#d8b36a", "#b8362a", "#39c5bb", "#7c52a8", "#e8ecf2"];

interface Props {
  spec: SkinSpec;
  busy?: boolean;
  onChangeSpec: (next: SkinSpec, blob: Blob, label: string) => void;
  onOpenEdit3D?: () => void;
}

export function FreeSkinBuilder({ spec, busy = false, onChangeSpec, onOpenEdit3D }: Props) {
  const [tab, setTab] = useState<BuilderTab>("face");

  const applySpec = async (rawNext: unknown, label: string) => {
    const clean = sanitize(rawNext);
    const { pixels } = render(clean, false);
    const blob = await pixelsToPngBlob(pixels, 64, 64);
    onChangeSpec(clean, blob, label);
  };

  const patch = (updater: (cur: SkinSpec) => SkinSpec, label = "Custom skin") => {
    const next = updater(spec);
    void applySpec(next, label);
  };

  const hasCape = Boolean(spec.top.cape);
  const isBodysuit = spec.top.style === "bodysuit";
  const isWebSuit = isBodysuit && (spec.top.detail === "web" || spec.top.emblem === "spider");
  const glovesOn = spec.top.gloves ?? (isWebSuit || spec.hat.style !== "none");

  const presetButtons = useMemo(() => FREE_BUILDER_PRESETS, []);

  return (
    <div className="free-builder">
      <div className="free-builder-banner">
        <span className="free-pill">FREE</span>
        <span className="free-builder-note">Build unlimited 64×64 skins locally — no Emeralds needed.</span>
      </div>

      <div className="free-presets-block">
        <div className="free-row-head">
          <span className="gen-field-label">Quick start</span>
          <button
            type="button"
            className="btn btn-mini"
            disabled={busy}
            onClick={() => void applySpec(randomSpec(), "Random skin")}
          >
            Randomize
          </button>
        </div>
        <div className="free-preset-chips">
          {presetButtons.map((preset) => (
            <button
              key={preset.name}
              type="button"
              className="chip"
              disabled={busy}
              onClick={() => void applySpec(preset.spec, preset.name)}
            >
              {preset.name}
            </button>
          ))}
        </div>
      </div>

      <div className="free-subtabs" role="tablist" aria-label="Builder sections">
        {(
          [
            ["face", "Face & Hair"],
            ["outfit", "Outfit"],
            ["gear", "Hat & Gear"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`free-subtab${tab === id ? " is-on" : ""}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="free-controls">
        {tab === "face" && (
          <>
            <div className="free-control-row">
              <span className="free-label">Arms</span>
              <div className="chips">
                <button
                  type="button"
                  className={`chip${!spec.slim ? " is-on" : ""}`}
                  onClick={() => patch((s) => ({ ...s, slim: false }))}
                >
                  Classic (4px)
                </button>
                <button
                  type="button"
                  className={`chip${spec.slim ? " is-on" : ""}`}
                  onClick={() => patch((s) => ({ ...s, slim: true }))}
                >
                  Slim (3px)
                </button>
              </div>
            </div>

            <div className="free-control-row">
              <span className="free-label">Skin tone</span>
              <div className="swatch-row">
                {SKIN_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className={`swatch${spec.skin.toLowerCase() === hex ? " is-on" : ""}`}
                    style={{ background: hex }}
                    aria-label={`Skin tone ${hex}`}
                    onClick={() => patch((s) => ({ ...s, skin: hex }))}
                  />
                ))}
                <input
                  type="color"
                  className="color-dot"
                  value={spec.skin}
                  aria-label="Custom skin tone"
                  onChange={(e) => patch((s) => ({ ...s, skin: e.target.value }))}
                />
              </div>
            </div>

            <div className="free-control-grid">
              <label className="free-select-field">
                <span className="free-label">Hair style</span>
                <select
                  value={spec.hair.style}
                  onChange={(e) => patch((s) => ({ ...s, hair: { ...s.hair, style: e.target.value as HairStyle } }))}
                >
                  {ENUM.hair.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label className="free-select-field">
                <span className="free-label">Eyes</span>
                <select
                  value={spec.eyes.style}
                  onChange={(e) => patch((s) => ({ ...s, eyes: { ...s.eyes, style: e.target.value as EyesStyle } }))}
                >
                  {ENUM.eyes.map((v) => (
                    <option key={v} value={v}>
                      {v === "wide" ? "Wide (cartoon)" : v}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="free-control-row">
              <span className="free-label">Hair color</span>
              <div className="swatch-row">
                {HAIR_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className={`swatch${spec.hair.color.toLowerCase() === hex ? " is-on" : ""}`}
                    style={{ background: hex }}
                    aria-label={`Hair color ${hex}`}
                    onClick={() => patch((s) => ({ ...s, hair: { ...s.hair, color: hex } }))}
                  />
                ))}
                <input
                  type="color"
                  className="color-dot"
                  value={spec.hair.color}
                  aria-label="Custom hair color"
                  onChange={(e) => patch((s) => ({ ...s, hair: { ...s.hair, color: e.target.value } }))}
                />
              </div>
            </div>

            <div className="free-inline-colors">
              <label className="color-chip">
                <span>Eye</span>
                <input
                  type="color"
                  value={spec.eyes.color}
                  onChange={(e) => patch((s) => ({ ...s, eyes: { ...s.eyes, color: e.target.value } }))}
                />
              </label>
              <label className="free-check">
                <input
                  type="checkbox"
                  checked={spec.blush}
                  onChange={(e) => patch((s) => ({ ...s, blush: e.target.checked }))}
                />
                Blush
              </label>
              <label className="free-check">
                <input
                  type="checkbox"
                  checked={spec.glasses}
                  onChange={(e) => patch((s) => ({ ...s, glasses: e.target.checked }))}
                />
                Glasses
              </label>
              {spec.glasses && (
                <label className="color-chip">
                  <span>Frame</span>
                  <input
                    type="color"
                    value={spec.glassesColor}
                    onChange={(e) => patch((s) => ({ ...s, glassesColor: e.target.value }))}
                  />
                </label>
              )}
            </div>

            <details className="free-more">
              <summary>More face &amp; hair options</summary>
              <div className="free-more-body">
                <div className="free-control-grid">
                  <label className="free-select-field">
                    <span className="free-label">Mouth</span>
                    <select
                      value={spec.mouth}
                      onChange={(e) => patch((s) => ({ ...s, mouth: e.target.value as MouthStyle }))}
                    >
                      {ENUM.mouth.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="free-select-field">
                    <span className="free-label">Side bangs</span>
                    <select
                      value={spec.hair.bangs ?? "none"}
                      onChange={(e) => {
                        const val = e.target.value as BangsSide;
                        patch((s) => ({
                          ...s,
                          hair: { ...s.hair, bangs: val === "none" ? undefined : val },
                        }));
                      }}
                    >
                      <option value="none">None</option>
                      <option value="left">Cover right eye (viewer)</option>
                      <option value="right">Cover left eye (viewer)</option>
                    </select>
                  </label>
                </div>

                <div className="free-control-grid">
                  <label className="free-select-field">
                    <span className="free-label">Hair accessory</span>
                    <select
                      value={spec.hairAcc?.style ?? "none"}
                      onChange={(e) => {
                        const nextStyle = e.target.value as HairAccStyle;
                        patch((s) =>
                          nextStyle === "none"
                            ? { ...s, hairAcc: undefined }
                            : {
                                ...s,
                                hairAcc: {
                                  style: nextStyle,
                                  color: s.hairAcc?.color ?? "#62cc44",
                                  side: s.hairAcc?.side ?? "left",
                                },
                              },
                        );
                      }}
                    >
                      {ENUM.hairAcc.map((v) => (
                        <option key={v} value={v}>
                          {v === "clip" ? "Hair clip" : v === "ears" ? "Cat ears" : v}
                        </option>
                      ))}
                    </select>
                  </label>
                  {spec.hairAcc && spec.hairAcc.style !== "none" && spec.hairAcc.style !== "headband" && spec.hairAcc.style !== "ears" && (
                    <label className="free-select-field">
                      <span className="free-label">Side</span>
                      <select
                        value={spec.hairAcc.side ?? "left"}
                        onChange={(e) =>
                          patch((s) =>
                            s.hairAcc ? { ...s, hairAcc: { ...s.hairAcc, side: e.target.value as HairAccSide } } : s,
                          )
                        }
                      >
                        <option value="left">Right side (viewer)</option>
                        <option value="right">Left side (viewer)</option>
                        <option value="both">Both / center</option>
                      </select>
                    </label>
                  )}
                  {spec.hairAcc && spec.hairAcc.style !== "none" && (
                    <label className="free-select-field">
                      <span className="free-label">Color</span>
                      <input
                        type="color"
                        className="color-dot"
                        value={spec.hairAcc.color}
                        onChange={(e) =>
                          patch((s) => (s.hairAcc ? { ...s, hairAcc: { ...s.hairAcc, color: e.target.value } } : s))
                        }
                      />
                    </label>
                  )}
                </div>
              </div>
            </details>
          </>
        )}

        {tab === "outfit" && (
          <>
            <div className="free-control-grid">
              <label className="free-select-field">
                <span className="free-label">Top style</span>
                <select
                  value={spec.top.style}
                  onChange={(e) => patch((s) => ({ ...s, top: { ...s.top, style: e.target.value as TopStyle } }))}
                >
                  {ENUM.top.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label className="free-select-field">
                <span className="free-label">Detail</span>
                <select
                  value={spec.top.detail}
                  onChange={(e) => patch((s) => ({ ...s, top: { ...s.top, detail: e.target.value as DetailStyle } }))}
                >
                  {ENUM.detail.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label className="free-select-field">
                <span className="free-label">Emblem</span>
                <select
                  value={spec.top.emblem ?? "none"}
                  onChange={(e) => {
                    const val = e.target.value as EmblemStyle;
                    patch((s) => ({
                      ...s,
                      top: {
                        ...s.top,
                        emblem: val === "none" ? undefined : val,
                        detail: val !== "none" && s.top.detail === "plain" ? "emblem" : s.top.detail,
                      },
                    }));
                  }}
                >
                  {ENUM.emblem.map((v) => (
                    <option key={v} value={v}>
                      {v === "badge" ? "2×2 chest badge" : v}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="free-inline-colors">
              <label className="color-chip">
                <span>Main</span>
                <input
                  type="color"
                  value={spec.top.color}
                  onChange={(e) => patch((s) => ({ ...s, top: { ...s.top, color: e.target.value } }))}
                />
              </label>
              <label className="color-chip">
                <span>Accent</span>
                <input
                  type="color"
                  value={spec.top.accent}
                  onChange={(e) => patch((s) => ({ ...s, top: { ...s.top, accent: e.target.value } }))}
                />
              </label>
              <label className="color-chip">
                <span>Emblem</span>
                <input
                  type="color"
                  value={spec.top.extra}
                  onChange={(e) => patch((s) => ({ ...s, top: { ...s.top, extra: e.target.value } }))}
                />
              </label>
            </div>

            <div className="free-inline-colors">
              <label className="free-check">
                <input
                  type="checkbox"
                  checked={hasCape}
                  onChange={(e) =>
                    patch((s) => ({
                      ...s,
                      top: { ...s.top, cape: e.target.checked ? s.top.cape || "#be1e28" : undefined },
                    }))
                  }
                />
                Back cape
              </label>
              {hasCape && (
                <label className="color-chip">
                  <span>Cape</span>
                  <input
                    type="color"
                    value={spec.top.cape || "#be1e28"}
                    onChange={(e) => patch((s) => ({ ...s, top: { ...s.top, cape: e.target.value } }))}
                  />
                </label>
              )}
              {isBodysuit && (
                <label className="free-check">
                  <input
                    type="checkbox"
                    checked={glovesOn}
                    onChange={(e) => patch((s) => ({ ...s, top: { ...s.top, gloves: e.target.checked } }))}
                  />
                  Gloves
                </label>
              )}
            </div>
          </>
        )}

        {tab === "gear" && (
          <>
            <div className="free-control-grid">
              <label className="free-select-field">
                <span className="free-label">Hat / Mask</span>
                <select
                  value={spec.hat.style}
                  onChange={(e) => patch((s) => ({ ...s, hat: { ...s.hat, style: e.target.value as HatStyle } }))}
                >
                  {ENUM.hat.map((v) => (
                    <option key={v} value={v}>
                      {v === "minihat" ? "Mini side hat" : v === "roundhat" ? "Round hat" : v}
                    </option>
                  ))}
                </select>
              </label>
              <label className="free-select-field">
                <span className="free-label">Bottom</span>
                <select
                  value={spec.bottom.style}
                  onChange={(e) => patch((s) => ({ ...s, bottom: { ...s.bottom, style: e.target.value as BottomStyle } }))}
                >
                  {ENUM.bottom.map((v) => (
                    <option key={v} value={v}>
                      {v === "longskirt" ? "Long skirt / dress" : v === "hotpants" ? "Short shorts" : v}
                    </option>
                  ))}
                </select>
              </label>
              <label className="free-select-field">
                <span className="free-label">Shoes</span>
                <select
                  value={spec.shoes.style}
                  onChange={(e) => patch((s) => ({ ...s, shoes: { ...s.shoes, style: e.target.value as ShoesStyle } }))}
                >
                  {ENUM.shoes.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="free-inline-colors">
              {spec.hat.style !== "none" && (
                <>
                  <label className="color-chip">
                    <span>Hat</span>
                    <input
                      type="color"
                      value={spec.hat.color}
                      onChange={(e) => patch((s) => ({ ...s, hat: { ...s.hat, color: e.target.value } }))}
                    />
                  </label>
                  <label className="color-chip">
                    <span>Trim</span>
                    <input
                      type="color"
                      value={spec.hat.color2}
                      onChange={(e) => patch((s) => ({ ...s, hat: { ...s.hat, color2: e.target.value } }))}
                    />
                  </label>
                </>
              )}
              <label className="color-chip">
                <span>Pants</span>
                <input
                  type="color"
                  value={spec.bottom.color}
                  onChange={(e) => patch((s) => ({ ...s, bottom: { ...s.bottom, color: e.target.value } }))}
                />
              </label>
              <label className="color-chip">
                <span>Belt</span>
                <input
                  type="color"
                  value={spec.bottom.accent}
                  onChange={(e) => patch((s) => ({ ...s, bottom: { ...s.bottom, accent: e.target.value } }))}
                />
              </label>
              <label className="color-chip">
                <span>Shoes</span>
                <input
                  type="color"
                  value={spec.shoes.color}
                  onChange={(e) => patch((s) => ({ ...s, shoes: { ...s.shoes, color: e.target.value } }))}
                />
              </label>
            </div>

            <details className="free-more">
              <summary>More layers &amp; finish</summary>
              <div className="free-more-body">
                <div className="free-control-grid">
                  <label className="free-select-field">
                    <span className="free-label">Overtop layer</span>
                    <select
                      value={spec.top.overtop?.style ?? "none"}
                      onChange={(e) => {
                        const val = e.target.value as OvertopStyle;
                        patch((s) => ({
                          ...s,
                          top: {
                            ...s.top,
                            overtop:
                              val === "none"
                                ? undefined
                                : {
                                    style: val,
                                    color: s.top.overtop?.color ?? "#34a4d8",
                                    trim: s.top.overtop?.trim ?? "#f2c43a",
                                  },
                          },
                        }));
                      }}
                    >
                      {ENUM.overtop.map((v) => (
                        <option key={v} value={v}>
                          {v === "camisole" ? "Camisole / tank" : v}
                        </option>
                      ))}
                    </select>
                  </label>
                  {spec.top.overtop && (
                    <>
                      <label className="color-chip">
                        <span>Layer</span>
                        <input
                          type="color"
                          value={spec.top.overtop.color}
                          onChange={(e) =>
                            patch((s) =>
                              s.top.overtop
                                ? { ...s, top: { ...s.top, overtop: { ...s.top.overtop, color: e.target.value } } }
                                : s,
                            )
                          }
                        />
                      </label>
                      <label className="color-chip">
                        <span>Trim</span>
                        <input
                          type="color"
                          value={spec.top.overtop.trim ?? "#f2c43a"}
                          onChange={(e) =>
                            patch((s) =>
                              s.top.overtop
                                ? { ...s, top: { ...s.top, overtop: { ...s.top.overtop, trim: e.target.value } } }
                                : s,
                            )
                          }
                        />
                      </label>
                    </>
                  )}
                  <label className="free-select-field">
                    <span className="free-label">Gloves</span>
                    <select
                      value={spec.gloves?.style ?? "none"}
                      onChange={(e) => {
                        const val = e.target.value as GlovesStyle;
                        patch((s) => ({
                          ...s,
                          gloves:
                            val === "none"
                              ? undefined
                              : { style: val, color: s.gloves?.color ?? "#84d936", cuff: s.gloves?.cuff },
                        }));
                      }}
                    >
                      {ENUM.gloves.map((v) => (
                        <option key={v} value={v}>
                          {v === "fingerless" ? "Fingerless" : v}
                        </option>
                      ))}
                    </select>
                  </label>
                  {spec.gloves && (
                    <label className="color-chip">
                      <span>Glove</span>
                      <input
                        type="color"
                        value={spec.gloves.color}
                        onChange={(e) =>
                          patch((s) => (s.gloves ? { ...s, gloves: { ...s.gloves, color: e.target.value } } : s))
                        }
                      />
                    </label>
                  )}
                </div>

                <div className="free-control-grid">
                  <label className="free-select-field">
                    <span className="free-label">Socks</span>
                    <select
                      value={spec.socks.style}
                      onChange={(e) => patch((s) => ({ ...s, socks: { ...s.socks, style: e.target.value as SocksStyle } }))}
                    >
                      {ENUM.socks.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="free-select-field">
                    <span className="free-label">Shading</span>
                    <select
                      value={spec.shade}
                      onChange={(e) => patch((s) => ({ ...s, shade: e.target.value as ShadeStyle }))}
                    >
                      {ENUM.shade.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="free-select-field">
                    <span className="free-label">Texture</span>
                    <select
                      value={spec.texture}
                      onChange={(e) => patch((s) => ({ ...s, texture: e.target.value as TextureStyle }))}
                    >
                      {ENUM.texture.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            </details>
          </>
        )}
      </div>

      <div className="free-builder-actions">
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => void applySpec(DEFAULT_SPEC, "Starter skin")}
        >
          Reset
        </button>
        {onOpenEdit3D && (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={onOpenEdit3D}>
            Paint on 3D →
          </button>
        )}
      </div>
    </div>
  );
}
