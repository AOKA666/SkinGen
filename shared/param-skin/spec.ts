import { sanitizeDesign } from "./design";
import { FACES, mask, parts, rect, rgb, hex as toHex, type Parts } from "./uv";
import { Painter, paintDebug, paintSkin } from "./painter";
import { apply as applyLighting, SHADE_STRENGTH } from "./lighting";
import {
  DEFAULT_SPEC,
  ENUM,
  isFullFaceHelmet,
  TEX_AMP,
  type MaskReport,
  type Preset,
  type RenderResult,
  type SkinPixelArt,
  type SkinSpec,
} from "./types";

export { DEFAULT_SPEC, ENUM, isFullFaceHelmet, TEX_AMP };
export type { MaskReport, Preset, RenderResult, SkinPixelArt, SkinSpec };

const hexOk = (v: unknown): v is string => typeof v === "string" && /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.test(v);

function col(v: unknown, d: string): string {
  if (!hexOk(v)) return d;
  let s = v.toLowerCase();
  if (s.length === 4) s = "#" + [...s.slice(1)].map((c) => c + c).join("");
  return s;
}

function one<T extends string>(v: unknown, list: readonly T[], d: T): T {
  return list.includes(v as T) ? (v as T) : d;
}

function obj(x: unknown): Record<string, unknown> {
  return x && typeof x === "object" ? (x as Record<string, unknown>) : {};
}

const MAX_PALETTE_ENTRIES = 32;

function sanitizePalette(raw: unknown): Record<string, string> {
  const src = obj(raw);
  const out: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(src)) {
    if (count >= MAX_PALETTE_ENTRIES) break;
    if (k.length !== 1 || k === "." || k === " " || k === "\t" || k === "\n" || k === "\r") continue;
    if (!hexOk(v)) continue;
    out[k] = col(v, "#000000");
    count++;
  }
  return out;
}

function normalizeGridRow(raw: unknown, widths: readonly number[]): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/[\r\n]/g, "");
  if (!cleaned) return null;
  const tokens = cleaned.trim().split(/\s+/);
  const candidate =
    tokens.length > 1 && tokens.every((t) => t.length === 1) && widths.some((w) => Math.abs(tokens.length - w) <= 1)
      ? tokens.join("")
      : cleaned;
  // Pick closest allowed width.
  let bestW = widths[0]!;
  let bestDiff = Math.abs(candidate.length - bestW);
  for (const w of widths) {
    const diff = Math.abs(candidate.length - w);
    if (diff < bestDiff) {
      bestW = w;
      bestDiff = diff;
    }
  }
  if (bestDiff > 2) return null;
  if (candidate.length === bestW) return candidate;
  if (candidate.length > bestW) return candidate.slice(0, bestW);
  return candidate.padEnd(bestW, ".");
}

function sanitizeGrid(
  raw: unknown,
  widths: readonly number[],
  expectedH: number,
  palette: Record<string, string>,
): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  if (raw.length < Math.max(4, expectedH - 2) || raw.length > expectedH + 2) return undefined;
  const rows: string[] = [];
  for (const item of raw) {
    const r = normalizeGridRow(item, widths);
    if (r === null) return undefined;
    rows.push(r);
  }
  if (!rows.length) return undefined;
  const targetW = rows[0]!.length;
  const aligned = rows.map((r) => (r.length === targetW ? r : r.length > targetW ? r.slice(0, targetW) : r.padEnd(targetW, ".")));
  while (aligned.length < expectedH) aligned.push(aligned[aligned.length - 1]!);
  const trimmed = aligned.slice(0, expectedH);
  // Require at least one valid palette symbol so an empty/all-dot grid doesn't clobber base art.
  let painted = 0;
  for (const row of trimmed) {
    for (const ch of row) {
      if (ch !== "." && ch !== " " && palette[ch]) painted++;
    }
  }
  return painted > 0 ? trimmed : undefined;
}

function sanitizeArt(raw: unknown): SkinPixelArt | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const a = obj(raw);
  const palette = sanitizePalette(a.palette);
  if (!Object.keys(palette).length) return undefined;
  const out: SkinPixelArt = { palette };
  const assign = (key: Exclude<keyof SkinPixelArt, "palette">, widths: readonly number[], h: number) => {
    const g = sanitizeGrid(a[key], widths, h, palette);
    if (g) out[key] = g;
  };
  assign("headFront", [8], 8);
  assign("headBack", [8], 8);
  assign("headSide", [8], 8);
  assign("headTop", [8], 8);
  assign("headOverlay", [8], 8);
  assign("bodyFront", [8], 12);
  assign("bodyBack", [8], 12);
  assign("bodySide", [4], 12);
  assign("bodyOverlay", [8], 12);
  assign("armFront", [4, 3], 12);
  assign("armBack", [4, 3], 12);
  assign("legFront", [4], 12);
  assign("legBack", [4], 12);
  return Object.keys(out).length > 1 ? out : undefined;
}

/** True when a sanitized spec carries at least one direct pixel-art grid. */
export function hasPixelArt(spec: SkinSpec | null | undefined): boolean {
  if (!spec?.art) return false;
  return Object.keys(spec.art).length > 1 && Object.keys(spec.art.palette || {}).length > 0;
}

/** Anything from the model or the JSON box goes through here: unknown values fall back to defaults. */
export function sanitize(r: unknown): SkinSpec {
  const d = DEFAULT_SPEC;
  const raw = obj(r);
  const hr = obj(raw.hair);
  const ey = obj(raw.eyes);
  const ht = obj(raw.hat);
  const ha = obj(raw.hairAcc);
  const tp = obj(raw.top);
  const armor = obj(raw.armor);
  const bt = obj(raw.bottom);
  const sk = obj(raw.socks);
  const sh = obj(raw.shoes);
  const gl = obj(raw.gloves);
  const ot = obj(tp.overtop);
  const art = sanitizeArt(raw.art);
  const photo = obj(raw.photo);
  const out: SkinSpec = {
    ...(tp.style === "armor" && (raw.armor || raw.photo) ? {
      armor: {
        arms: col(armor.arms, col(tp.color, d.top.color)),
        forearms: col(armor.forearms, col(armor.arms, col(tp.color, d.top.color))),
        thighs: col(armor.thighs, col(bt.color, d.bottom.color)),
        panel: col(armor.panel, "") || undefined,
        palms: col(armor.palms, "") || undefined,
        luminousEyes: armor.luminousEyes === true,
        lowFeet: armor.lowFeet === true,
      },
    } : {}),
    ...(typeof raw.subject === "string" && (ENUM.subject as readonly string[]).includes(raw.subject)
      ? { subject: raw.subject as SkinSpec["subject"] }
      : {}),
    slim: raw.slim === true,
    ...(raw.photo && typeof raw.photo === "object" ? {
      photo: {
        slitDress: photo.slitDress === "left" || photo.slitDress === "right" ? photo.slitDress : undefined,
        armBand: hexOk(photo.armBand) ? col(photo.armBand, "") : undefined,
        sleeves: one(photo.sleeves, ["sleeveless", "short", "elbow", "long", "none"] as const, "none"),
        strap: one(photo.strap, ["left", "right", "both"] as const, "both"),
        backpack: hexOk(photo.backpack) ? col(photo.backpack, "") : undefined,
        headphones: hexOk(photo.headphones) ? col(photo.headphones, "") : undefined,
        necklace: hexOk(photo.necklace) ? col(photo.necklace, "") : undefined,
        watch: hexOk(photo.watch) ? col(photo.watch, "") : undefined,
        wrist: photo.wrist === "right" ? "right" : "left",
        waist: one(photo.waist, ["loose", "belt", "plain"] as const, "plain"),
        fringe: photo.fringe === true,
        digits: typeof photo.digits === "string" && /^[0-9]{1,4}$/.test(photo.digits) ? photo.digits : "",
        ink: col(photo.ink, col(tp.accent, d.top.accent)),
      },
    } : {}),
    seed: Number.isInteger(raw.seed) ? Math.abs(raw.seed as number) % 100000 : d.seed,
    texture: one(raw.texture, ENUM.texture, d.texture),
    shade: one(raw.shade, ENUM.shade, d.shade),
    skin: col(raw.skin, d.skin),
    hair: {
      style: one(hr.style, ENUM.hair, d.hair.style),
      color: col(hr.color, d.hair.color),
      ...(hr.bangs === "left" || hr.bangs === "right" ? { bangs: hr.bangs } : {}),
    },
    eyes: { style: one(ey.style, ENUM.eyes, d.eyes.style), color: col(ey.color, d.eyes.color) },
    mouth: one(raw.mouth, ENUM.mouth, d.mouth),
    blush: raw.blush === true,
    glasses: raw.glasses === true,
    glassesColor: col(raw.glassesColor, d.glassesColor),
    hat: {
      style: one(ht.style, ENUM.hat, d.hat.style),
      color: col(ht.color, d.hat.color),
      color2: col(ht.color2, d.hat.color2),
    },
    ...(() => {
      const haStyle = one(ha.style, ENUM.hairAcc, "none");
      if (haStyle === "none") return {};
      const haSide = one(ha.side, ENUM.hairAccSide, "left");
      return {
        hairAcc: {
          style: haStyle,
          color: col(ha.color, "#66cc44"),
          side: haSide,
        },
      };
    })(),
    top: {
      style: one(tp.style, ENUM.top, d.top.style),
      color: col(tp.color, d.top.color),
      accent: col(tp.accent, d.top.accent),
      detail: one(tp.detail, ENUM.detail, d.top.detail),
      extra: col(tp.extra, d.top.extra),
      ...(typeof tp.hem === "string" && (ENUM.hem as readonly string[]).includes(tp.hem) && tp.hem !== "waist"
        ? { hem: tp.hem as (typeof ENUM.hem)[number] }
        : {}),
      ...(typeof tp.emblem === "string" && (ENUM.emblem as readonly string[]).includes(tp.emblem) && tp.emblem !== "none"
        ? { emblem: tp.emblem as (typeof ENUM.emblem)[number] }
        : {}),
      ...(Array.isArray(tp.badgeColors) && tp.badgeColors.length === 4 && tp.badgeColors.every((h) => hexOk(h))
        ? {
            badgeColors: [
              col(tp.badgeColors[0], "#e6b93c"),
              col(tp.badgeColors[1], "#d65a70"),
              col(tp.badgeColors[2], "#5cb874"),
              col(tp.badgeColors[3], "#8e62b5"),
            ] as [string, string, string, string],
          }
        : {}),
      ...(() => {
        const otStyle = one(ot.style, ENUM.overtop, "none");
        if (otStyle === "none") return {};
        return {
          overtop: {
            style: otStyle,
            color: col(ot.color, "#34a4d8"),
            ...(hexOk(ot.trim) ? { trim: col(ot.trim, "") } : {}),
          },
        };
      })(),
      ...(hexOk(tp.cape) ? { cape: col(tp.cape, "") } : {}),
      ...(typeof tp.gloves === "boolean" ? { gloves: tp.gloves } : {}),
    },
    bottom: {
      style: one(bt.style, ENUM.bottom, d.bottom.style),
      color: col(bt.color, d.bottom.color),
      accent: col(bt.accent, d.bottom.accent),
    },
    socks: {
      style: one(sk.style, ENUM.socks, d.socks.style),
      color: col(sk.color, d.socks.color),
      stripe: col(sk.stripe, d.socks.stripe),
    },
    shoes: { style: one(sh.style, ENUM.shoes, d.shoes.style), color: col(sh.color, d.shoes.color) },
    ...(() => {
      const glStyle = one(gl.style, ENUM.gloves, "none");
      if (glStyle === "none") return {};
      return {
        gloves: {
          style: glStyle,
          color: col(gl.color, "#84d936"),
          ...(hexOk(gl.cuff) ? { cuff: col(gl.cuff, "") } : {}),
        },
      };
    })(),
  };
  if (art) out.art = art;
  const design = sanitizeDesign(raw.design);
  if (design) out.design = design;
  // A single sleeveless shirt has no inner tee or open jacket panels.
  if (out.photo?.sleeves === "sleeveless" && ["tshirt", "jacket"].includes(out.top.style)) {
    out.top.style = "tshirt";
    if (out.top.overtop) out.top.color = out.top.overtop.color;
    delete out.top.overtop;
    if (out.top.detail === "plain") out.top.accent = out.top.color;
  }
  return out;
}

export const PRESETS: Preset[] = [
  {
    name: "Sailor girl",
    spec: {
      slim: true,
      skin: "#f6d3bd",
      hair: { style: "long", color: "#4a3224" },
      eyes: { style: "anime", color: "#7a4a2e" },
      mouth: "smile",
      blush: true,
      hat: { style: "cap", color: "#c62d2d", color2: "#ffffff" },
      top: { style: "sailor", color: "#eef0f8", accent: "#1f4d9a", extra: "#c62d2d" },
      bottom: { style: "skirt", color: "#1f4d9a", accent: "#eef0f8" },
      socks: { style: "knee", color: "#eef0f8", stripe: "#1f4d9a" },
      shoes: { style: "loafer", color: "#2a2220" },
    },
  },
  {
    name: "Adventurer",
    spec: {
      skin: "#c98f66",
      hair: { style: "short", color: "#3d2b1f" },
      eyes: { style: "normal", color: "#2f6bb0" },
      top: { style: "jacket", color: "#7a4a2a", accent: "#e8dcc0" },
      bottom: { style: "jeans", color: "#3a4a63", accent: "#2b1d14" },
      shoes: { style: "boot", color: "#3a2a1e" },
    },
  },
  {
    name: "Street kid",
    spec: {
      skin: "#e9b98f",
      hair: { style: "spiky", color: "#1d1d26" },
      eyes: { style: "round", color: "#1d1d26" },
      mouth: "flat",
      hat: { style: "beanie", color: "#2b2b33", color2: "#ffffff" },
      top: { style: "hoodie", color: "#e4572e", accent: "#2b2b33" },
      bottom: { style: "jeans", color: "#2f3a52", accent: "#1f1f26" },
      shoes: { style: "sneaker", color: "#f1f1f4" },
    },
  },
  {
    name: "Knight",
    spec: {
      skin: "#f1c7a5",
      hair: { style: "short", color: "#8a6a3a" },
      eyes: { style: "normal", color: "#4a7bb0" },
      top: { style: "armor", color: "#aab4c2", accent: "#6b7686" },
      bottom: { style: "jeans", color: "#4a3f55", accent: "#2a2430" },
      shoes: { style: "boot", color: "#4a4f5a" },
    },
  },
  {
    name: "Scholar with glasses",
    spec: {
      skin: "#d9a982",
      hair: { style: "bob", color: "#2a2f4a" },
      eyes: { style: "normal", color: "#3a3a4a" },
      glasses: true,
      top: { style: "tshirt", color: "#f1ecd9", accent: "#c0392b", detail: "emblem" },
      bottom: { style: "shorts", color: "#5a4a38", accent: "#2e2418" },
      socks: { style: "ankle", color: "#f1f1f1", stripe: "#c0392b" },
      shoes: { style: "loafer", color: "#3a2a20" },
    },
  },
];

function pick<T>(a: readonly T[]): T {
  return a[Math.floor(Math.random() * a.length)]!;
}

function hsl(h: number, s: number, l: number): string {
  h = ((h % 360) + 360) % 360;
  s /= 100;
  l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return toHex([f(0) * 255, f(8) * 255, f(4) * 255]);
}

export function randomSpec(): SkinSpec {
  const h = Math.random() * 360;
  return sanitize({
    slim: Math.random() < 0.4,
    seed: Math.floor(Math.random() * 999),
    skin: pick(["#f6d3bd", "#f1c7a5", "#e4b58f", "#c98f66", "#9b6a47", "#6f4a33"]),
    hair: {
      style: pick(["short", "long", "bob", "spiky"] as const),
      color: pick(["#2a1e18", "#4a3426", "#8a6a3a", "#d8b36a", "#1d1d26", "#a33a2a", "#6b4a8a"]),
    },
    eyes: { style: pick(ENUM.eyes), color: hsl(pick([210, 150, 30, 0, 280]), 55, 42) },
    mouth: pick(["smile", "smile", "flat", "open"]),
    blush: Math.random() < 0.35,
    glasses: Math.random() < 0.2,
    hat: { style: pick(["none", "none", "cap", "beanie"] as const), color: hsl(h + 30, 60, 48), color2: "#f4f4f4" },
    top: {
      style: pick(ENUM.top),
      color: hsl(h, 58, 52),
      accent: hsl(h + 10, 40, Math.random() < 0.5 ? 90 : 22),
      detail: pick(ENUM.detail),
      extra: hsl(h + 180, 65, 48),
    },
    bottom: { style: pick(ENUM.bottom), color: hsl(h + 200, 28, 28), accent: hsl(h + 200, 20, 85) },
    socks: { style: pick(ENUM.socks), color: "#f1f2f6", stripe: hsl(h, 50, 30) },
    shoes: { style: pick(["sneaker", "boot", "loafer"] as const), color: hsl(h + 200, 18, 18) },
  });
}

/** Paint, then enforce: nothing outside the mask, alpha only 0 or 255, base layer fully opaque. */
export function enforceSheet(buf: Uint8ClampedArray, P: Parts, m: Uint8Array, skin: string): MaskReport {
  const rep: MaskReport = { stray: 0, partial: 0, baseHole: 0, colors: 0, cover: {} };
  const seen = new Set<number>();
  const fb = rgb(skin);
  for (let i = 0; i < 4096; i++) {
    const o = i * 4;
    const a = buf[o + 3];
    if (!m[i]) {
      if (a) rep.stray++;
      buf[o] = buf[o + 1] = buf[o + 2] = buf[o + 3] = 0;
      continue;
    }
    if (a > 0 && a < 255) rep.partial++;
    buf[o + 3] = a >= 128 ? 255 : 0;
    if (m[i] === 1 && !buf[o + 3]) {
      rep.baseHole++;
      buf[o] = fb[0];
      buf[o + 1] = fb[1];
      buf[o + 2] = fb[2];
      buf[o + 3] = 255;
    }
    if (buf[o + 3]) seen.add((buf[o] << 16) | (buf[o + 1] << 8) | buf[o + 2]);
  }
  rep.colors = seen.size;
  for (const k in P) {
    const part = P[k as keyof Parts];
    if (!part.inf) continue;
    let tot = 0;
    let on = 0;
    for (const f of FACES) {
      const [x, y, w, h] = rect(part, f);
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
          tot++;
          if (buf[((y + j) * 64 + x + i) * 4 + 3]) on++;
        }
      }
    }
    rep.cover[k] = Math.round((on / tot) * 100);
  }
  return rep;
}

export function unusedTransparency(buf: Uint8ClampedArray | Uint8Array, m: Uint8Array): { unused: number; opaqueUnused: number } {
  let unused = 0;
  let opaqueUnused = 0;
  for (let i = 0; i < 4096; i++) {
    if (m[i]) continue;
    unused++;
    if (buf[i * 4 + 3]) opaqueUnused++;
  }
  return { unused, opaqueUnused };
}

/**
 * Assemble a 64×64 skin. `debug=false` is the wearable skin (downloads must use this).
 * `debug=true` is the UV guide sheet only.
 */
export function render(S: SkinSpec, debug = false): RenderResult {
  const P = parts(S.slim);
  const m = mask(P);
  const baseTexAmp = TEX_AMP[S.texture] * (S.shade === "none" ? 1 : 0.35);
  // Roblox/Lego & bold 2D cartoons look cleaner with smoother surfaces and less gritty pixel noise.
  const texAmp = S.subject === "roblox" || S.subject === "cartoon" ? baseTexAmp * 0.45 : baseTexAmp;
  const p = Painter(P, S.seed, texAmp);
  if (debug) paintDebug(p, P);
  else {
    paintSkin(p, S);
    p.skinRgb = rgb(S.skin);
    const rawStrength = SHADE_STRENGTH[S.shade] ?? 0;
    // Direct pixel-art grids carry intentional highlights/outlines; soften baked shading so details stay crisp.
    const strength = hasPixelArt(S) ? rawStrength * 0.55 : rawStrength;
    applyLighting(p, strength);
  }
  const rep = enforceSheet(p.buf, P, m, S.skin);
  return { pixels: p.buf, width: 64, height: 64, rep };
}

export function isDebugSkin(pixels: Uint8ClampedArray | Uint8Array, slim = false): boolean {
  const P = parts(slim);
  const headFront = rect(P.head, "front");
  const i = (headFront[1] * 64 + headFront[0]) * 4;
  return pixels[i] === 255 && pixels[i + 1] === 0 && pixels[i + 2] === 255 && pixels[i + 3] === 255;
}
