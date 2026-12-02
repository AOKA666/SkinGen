import type { SkinModel } from "../contracts/types";
import {
  type RgbaImage,
  decodePng,
  encodePng,
  resizeBilinear,
  resizeNearest,
} from "./image-codec";

export type PackMethod = "uv" | "packed" | "param";

export type ConvertOptions = {
  /** Text path asks for a front-view character and must always be packed onto official islands. */
  preferPack?: boolean;
};

/** Accept a model image as an official UV only when islands look like a real atlas, not a portrait. */
export const UV_ACCEPT_THRESHOLD = 0.55;

type Rect = readonly [x: number, y: number, w: number, h: number];

const HEAD: Rect[] = [
  [8, 0, 8, 8],
  [16, 0, 8, 8],
  [0, 8, 8, 8],
  [8, 8, 8, 8],
  [16, 8, 8, 8],
  [24, 8, 8, 8],
];
const HEAD_OVERLAY: Rect[] = [
  [40, 0, 8, 8],
  [48, 0, 8, 8],
  [32, 8, 8, 8],
  [40, 8, 8, 8],
  [48, 8, 8, 8],
  [56, 8, 8, 8],
];
const BODY: Rect[] = [
  [20, 16, 8, 4],
  [28, 16, 8, 4],
  [16, 20, 4, 12],
  [20, 20, 8, 12],
  [28, 20, 4, 12],
  [32, 20, 8, 12],
];
const BODY_OVERLAY: Rect[] = [
  [20, 32, 8, 4],
  [28, 32, 8, 4],
  [16, 36, 4, 12],
  [20, 36, 8, 12],
  [28, 36, 4, 12],
  [32, 36, 8, 12],
];
const LEG_RIGHT: Rect[] = [
  [4, 16, 4, 4],
  [8, 16, 4, 4],
  [0, 20, 4, 12],
  [4, 20, 4, 12],
  [8, 20, 4, 12],
  [12, 20, 4, 12],
];
const LEG_RIGHT_OVERLAY: Rect[] = [
  [4, 32, 4, 4],
  [8, 32, 4, 4],
  [0, 36, 4, 12],
  [4, 36, 4, 12],
  [8, 36, 4, 12],
  [12, 36, 4, 12],
];
const LEG_LEFT: Rect[] = [
  [20, 48, 4, 4],
  [24, 48, 4, 4],
  [16, 52, 4, 12],
  [20, 52, 4, 12],
  [24, 52, 4, 12],
  [28, 52, 4, 12],
];
const LEG_LEFT_OVERLAY: Rect[] = [
  [4, 48, 4, 4],
  [8, 48, 4, 4],
  [0, 52, 4, 12],
  [4, 52, 4, 12],
  [8, 52, 4, 12],
  [12, 52, 4, 12],
];
const ARM_RIGHT_CLASSIC: Rect[] = [
  [44, 16, 4, 4],
  [48, 16, 4, 4],
  [40, 20, 4, 12],
  [44, 20, 4, 12],
  [48, 20, 4, 12],
  [52, 20, 4, 12],
];
const ARM_RIGHT_SLIM: Rect[] = [
  [44, 16, 3, 4],
  [47, 16, 3, 4],
  [40, 20, 4, 12],
  [44, 20, 3, 12],
  [47, 20, 4, 12],
  [51, 20, 3, 12],
];
const ARM_RIGHT_OVERLAY_CLASSIC: Rect[] = [
  [44, 32, 4, 4],
  [48, 32, 4, 4],
  [40, 36, 4, 12],
  [44, 36, 4, 12],
  [48, 36, 4, 12],
  [52, 36, 4, 12],
];
const ARM_RIGHT_OVERLAY_SLIM: Rect[] = [
  [44, 32, 3, 4],
  [47, 32, 3, 4],
  [40, 36, 4, 12],
  [44, 36, 3, 12],
  [47, 36, 4, 12],
  [51, 36, 3, 12],
];
const ARM_LEFT_CLASSIC: Rect[] = [
  [36, 48, 4, 4],
  [40, 48, 4, 4],
  [32, 52, 4, 12],
  [36, 52, 4, 12],
  [40, 52, 4, 12],
  [44, 52, 4, 12],
];
const ARM_LEFT_SLIM: Rect[] = [
  [36, 48, 3, 4],
  [39, 48, 3, 4],
  [32, 52, 4, 12],
  [36, 52, 3, 12],
  [39, 52, 4, 12],
  [43, 52, 3, 12],
];
const ARM_LEFT_OVERLAY_CLASSIC: Rect[] = [
  [52, 48, 4, 4],
  [56, 48, 4, 4],
  [48, 52, 4, 12],
  [52, 52, 4, 12],
  [56, 52, 4, 12],
  [60, 52, 4, 12],
];
const ARM_LEFT_OVERLAY_SLIM: Rect[] = [
  [52, 48, 3, 4],
  [55, 48, 3, 4],
  [48, 52, 4, 12],
  [52, 52, 3, 12],
  [55, 52, 4, 12],
  [59, 52, 3, 12],
];

function allRects(model: SkinModel, includeOverlay: boolean): Rect[] {
  const armsR = model === "slim" ? ARM_RIGHT_SLIM : ARM_RIGHT_CLASSIC;
  const armsL = model === "slim" ? ARM_LEFT_SLIM : ARM_LEFT_CLASSIC;
  const base = [...HEAD, ...BODY, ...LEG_RIGHT, ...LEG_LEFT, ...armsR, ...armsL];
  if (!includeOverlay) return base;
  const overR = model === "slim" ? ARM_RIGHT_OVERLAY_SLIM : ARM_RIGHT_OVERLAY_CLASSIC;
  const overL = model === "slim" ? ARM_LEFT_OVERLAY_SLIM : ARM_LEFT_OVERLAY_CLASSIC;
  return [...base, ...HEAD_OVERLAY, ...BODY_OVERLAY, ...LEG_RIGHT_OVERLAY, ...LEG_LEFT_OVERLAY, ...overR, ...overL];
}

export function uvMask(model: SkinModel, includeOverlay = true): Uint8Array {
  const mask = new Uint8Array(64 * 64);
  for (const [x, y, w, h] of allRects(model, includeOverlay)) {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) mask[yy * 64 + xx] = 1;
    }
  }
  return mask;
}

function usedCount(model: SkinModel, overlay: boolean): number {
  let n = 0;
  const mask = uvMask(model, overlay);
  for (let i = 0; i < mask.length; i++) if (mask[i]) n++;
  return n;
}

const USED_BASE = {
  classic: usedCount("classic", false),
  slim: usedCount("slim", false),
};

function at(img: RgbaImage, x: number, y: number): number {
  return (y * img.width + x) * 4;
}

function copyRect(src: RgbaImage, dx: number, dy: number, sx: number, sy: number, w: number, h: number, dest: RgbaImage): void {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = at(src, Math.min(src.width - 1, sx + x), Math.min(src.height - 1, sy + y));
      const di = at(dest, dx + x, dy + y);
      dest.data[di] = src.data[si];
      dest.data[di + 1] = src.data[si + 1];
      dest.data[di + 2] = src.data[si + 2];
      dest.data[di + 3] = src.data[si + 3];
    }
  }
}

function fillRectColor(dest: RgbaImage, x: number, y: number, w: number, h: number, r: number, g: number, b: number, a = 255): void {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      const i = at(dest, xx, yy);
      dest.data[i] = r;
      dest.data[i + 1] = g;
      dest.data[i + 2] = b;
      dest.data[i + 3] = a;
    }
  }
}

function shadeRect(src: RgbaImage, dest: RgbaImage, dx: number, dy: number, sx: number, sy: number, w: number, h: number, factor: number, flipX = false): void {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ix = flipX ? sx + (w - 1 - x) : sx + x;
      const si = at(src, Math.min(src.width - 1, ix), Math.min(src.height - 1, sy + y));
      const di = at(dest, dx + x, dy + y);
      dest.data[di] = Math.max(0, Math.min(255, Math.round(src.data[si] * factor)));
      dest.data[di + 1] = Math.max(0, Math.min(255, Math.round(src.data[si + 1] * factor)));
      dest.data[di + 2] = Math.max(0, Math.min(255, Math.round(src.data[si + 2] * factor)));
      dest.data[di + 3] = src.data[si + 3];
    }
  }
}

function edgeColumn(src: RgbaImage, dest: RgbaImage, dx: number, dy: number, sx: number, sy: number, w: number, h: number, factor: number): void {
  for (let y = 0; y < h; y++) {
    const si = at(src, Math.min(src.width - 1, Math.max(0, sx)), Math.min(src.height - 1, sy + y));
    for (let x = 0; x < w; x++) {
      const di = at(dest, dx + x, dy + y);
      dest.data[di] = Math.max(0, Math.min(255, Math.round(src.data[si] * factor)));
      dest.data[di + 1] = Math.max(0, Math.min(255, Math.round(src.data[si + 1] * factor)));
      dest.data[di + 2] = Math.max(0, Math.min(255, Math.round(src.data[si + 2] * factor)));
      dest.data[di + 3] = src.data[si + 3];
    }
  }
}

function averageRow(src: RgbaImage, sx: number, sy: number, w: number): [number, number, number] {
  const sample = (row: number): [number, number, number] | null => {
    let r = 0, g = 0, b = 0, n = 0;
    const yy = Math.min(src.height - 1, Math.max(0, row));
    for (let x = 0; x < w; x++) {
      const i = at(src, Math.min(src.width - 1, sx + x), yy);
      if (src.data[i + 3] < 16) continue;
      r += src.data[i];
      g += src.data[i + 1];
      b += src.data[i + 2];
      n++;
    }
    return n ? [Math.round(r / n), Math.round(g / n), Math.round(b / n)] : null;
  };
  // If the exact row is transparent (e.g. a clipped hat brim), walk toward neighboring rows
  // rather than falling back to a flat gray that does not belong on the island.
  const hit =
    sample(sy) ??
    sample(sy + 1) ??
    sample(sy - 1) ??
    sample(sy + 2) ??
    sample(sy - 2);
  return hit ?? [120, 120, 120];
}

function transparent64(): RgbaImage {
  return { width: 64, height: 64, data: new Uint8Array(64 * 64 * 4) };
}

function varianceAndOpaque(img: RgbaImage, rects: Rect[], scale: number): { variance: number; opaque: number; pixels: number } {
  let n = 0;
  let opaque = 0;
  let sumR = 0, sumG = 0, sumB = 0;
  const samples: number[] = [];
  for (const [x, y, w, h] of rects) {
    for (let yy = 0; yy < h; yy++) {
      for (let xx = 0; xx < w; xx++) {
        const i = at(img, (x + xx) * scale, (y + yy) * scale);
        const a = img.data[i + 3];
        n++;
        if (a > 16) {
          opaque++;
          sumR += img.data[i];
          sumG += img.data[i + 1];
          sumB += img.data[i + 2];
          samples.push(img.data[i], img.data[i + 1], img.data[i + 2]);
        }
      }
    }
  }
  if (opaque < 2) return { variance: 0, opaque, pixels: n };
  const mR = sumR / opaque, mG = sumG / opaque, mB = sumB / opaque;
  let acc = 0;
  for (let i = 0; i < samples.length; i += 3) {
    const dr = samples[i] - mR, dg = samples[i + 1] - mG, db = samples[i + 2] - mB;
    acc += dr * dr + dg * dg + db * db;
  }
  return { variance: acc / opaque, opaque, pixels: n };
}

function unusedRects(model: SkinModel): Rect[] {
  const mask = uvMask(model, true);
  // Represent unused as individual pixels grouped into a list of 1x1 rects is wasteful;
  // return a coarse scan as 1-wide runs? Simpler: one rect per unused pixel is 2000+; we'll sample via mask in the scorer.
  void mask;
  return [
    [0, 0, 8, 8],
    [24, 0, 8, 8],
    [32, 0, 8, 8],
    [56, 0, 8, 8],
    [56, 16, 8, 16],
    [56, 32, 8, 16],
  ];
}

/**
 * Heuristic: a real skin UV has structure on the head/body islands and
 * relatively empty or flat unused corners. A portrait or hard-scaled square
 * fills the whole canvas, including unused UV gaps.
 */
export function uvLayoutScore(img: RgbaImage, model: SkinModel): number {
  const scale = img.width === img.height && img.width % 64 === 0 ? img.width / 64 : 1;
  if (scale !== 1 && (img.width !== 64 * scale || img.height !== 64 * scale)) return 0;
  const sample: RgbaImage = scale === 1 ? img : resizeNearest(img, 64, 64);
  const used = varianceAndOpaque(sample, [[8, 8, 8, 8], [20, 20, 8, 12], [4, 20, 4, 12], [44, 20, model === "slim" ? 3 : 4, 12]], 1);
  const unused = varianceAndOpaque(sample, unusedRects(model), 1);
  if (used.opaque < 8) return 0;
  const usedFill = used.opaque / used.pixels;
  const unusedFill = unused.opaque / Math.max(1, unused.pixels);
  // Prefer used islands filled + some color variance, unused less filled or flatter.
  const structure = Math.min(1, used.variance / 800);
  const gap = Math.max(0, usedFill - unusedFill);
  const unusedFlat = unusedFill > 0.85 && unused.variance > used.variance * 0.6 ? 0 : 1;
  return usedFill * 0.45 + structure * 0.35 + gap * 0.15 + unusedFlat * 0.05;
}

function colorDistance(a: RgbaImage, b: RgbaImage, x: number, y: number): number {
  const i = at(a, x, y);
  const j = at(b, x, y);
  const dr = a.data[i] - b.data[j];
  const dg = a.data[i + 1] - b.data[j + 1];
  const db = a.data[i + 2] - b.data[j + 2];
  const da = a.data[i + 3] - b.data[j + 3];
  return dr * dr + dg * dg + db * db + da * da;
}

export function fractionMatching(a: RgbaImage, b: RgbaImage, model: SkinModel): number {
  if (a.width !== 64 || a.height !== 64 || b.width !== 64 || b.height !== 64) return 0;
  const mask = uvMask(model, false);
  let n = 0, hit = 0;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    n++;
    const x = i % 64, y = (i / 64) | 0;
    if (colorDistance(a, b, x, y) < 80) hit++;
  }
  return n ? hit / n : 0;
}

export type OverlayKeep = {
  hat: boolean;
  body: boolean;
  armRight: boolean;
  armLeft: boolean;
  legRight: boolean;
  legLeft: boolean;
};

/** Paint fill below this is treated as empty / leftover. */
const OVERLAY_EMPTY_FILL = 0.05;
/** At or below this fill, a body/limb overlay is kept as a sparse accessory. */
const OVERLAY_SPARSE_KEEP_FILL = 0.35;
/** At or above this fill, a body/limb overlay may be a covering wash. */
const OVERLAY_COVER_FILL = 0.45;
/** Base island must already be this painted before a covering overlay is dropped. */
const OVERLAY_BASE_PAINTED_FILL = 0.35;
/** Painted-mean RGB Euclidean distance at which a high-fill overlay hides the base garment. */
const OVERLAY_COVER_COLOR_DIST = 100;
/** Base pixels with alpha above this are forced fully opaque; empty texels stay empty. */
const BASE_OPAQUE_ALPHA_MIN = 16;

function allOverlayKeep(on: boolean): OverlayKeep {
  return { hat: on, body: on, armRight: on, armLeft: on, legRight: on, legLeft: on };
}

function armOverlayRects(model: SkinModel): { right: Rect[]; left: Rect[] } {
  return {
    right: model === "slim" ? ARM_RIGHT_OVERLAY_SLIM : ARM_RIGHT_OVERLAY_CLASSIC,
    left: model === "slim" ? ARM_LEFT_OVERLAY_SLIM : ARM_LEFT_OVERLAY_CLASSIC,
  };
}

function armBaseRects(model: SkinModel): { right: Rect[]; left: Rect[] } {
  return {
    right: model === "slim" ? ARM_RIGHT_SLIM : ARM_RIGHT_CLASSIC,
    left: model === "slim" ? ARM_LEFT_SLIM : ARM_LEFT_CLASSIC,
  };
}

function overlayKeepRects(model: SkinModel, keep: OverlayKeep): Rect[] {
  const arms = armOverlayRects(model);
  const rects: Rect[] = [];
  if (keep.hat) rects.push(...HEAD_OVERLAY);
  if (keep.body) rects.push(...BODY_OVERLAY);
  if (keep.legRight) rects.push(...LEG_RIGHT_OVERLAY);
  if (keep.legLeft) rects.push(...LEG_LEFT_OVERLAY);
  if (keep.armRight) rects.push(...arms.right);
  if (keep.armLeft) rects.push(...arms.left);
  return rects;
}

function uvMaskWithKeep(model: SkinModel, keep: OverlayKeep): Uint8Array {
  const mask = uvMask(model, false);
  for (const [x, y, w, h] of overlayKeepRects(model, keep)) {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) mask[yy * 64 + xx] = 1;
    }
  }
  return mask;
}

export function applyUvMask(src64: RgbaImage, model: SkinModel, includeOverlay: boolean | OverlayKeep): RgbaImage {
  const keep = typeof includeOverlay === "boolean" ? allOverlayKeep(includeOverlay) : includeOverlay;
  const mask = uvMaskWithKeep(model, keep);
  const out = transparent64();
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const o = i * 4;
    out.data[o] = src64.data[o];
    out.data[o + 1] = src64.data[o + 1];
    out.data[o + 2] = src64.data[o + 2];
    out.data[o + 3] = src64.data[o + 3];
  }
  return out;
}

type OverlayPaintStats = {
  fill: number;
  painted: number;
  pixels: number;
  meanR: number;
  meanG: number;
  meanB: number;
  variance: number;
};

function overlayPaintStats(img: RgbaImage, rects: Rect[], ignoreLightBackdrop: boolean): OverlayPaintStats {
  let pixels = 0;
  let painted = 0;
  let sumR = 0, sumG = 0, sumB = 0;
  const colors: Array<[number, number, number]> = [];
  for (const [x, y, w, h] of rects) {
    for (let yy = 0; yy < h; yy++) {
      for (let xx = 0; xx < w; xx++) {
        const i = ((y + yy) * img.width + (x + xx)) * 4;
        const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2], a = img.data[i + 3];
        pixels++;
        if (a <= 16) continue;
        // Light-checker in overlay gaps is backdrop, not paint. Do not use this
        // filter on base islands: a white shirt is a real garment.
        if (ignoreLightBackdrop && isLightBackdropPixel(r, g, b, a)) continue;
        painted++;
        sumR += r;
        sumG += g;
        sumB += b;
        colors.push([r, g, b]);
      }
    }
  }
  if (painted === 0) return { fill: 0, painted: 0, pixels, meanR: 0, meanG: 0, meanB: 0, variance: 0 };
  const n = colors.length;
  const mR = sumR / n, mG = sumG / n, mB = sumB / n;
  let acc = 0;
  for (const [r, g, b] of colors) acc += (r - mR) ** 2 + (g - mG) ** 2 + (b - mB) ** 2;
  return { fill: painted / pixels, painted, pixels, meanR: mR, meanG: mG, meanB: mB, variance: acc / n };
}

function overlayMeanDist(a: OverlayPaintStats, b: OverlayPaintStats): number {
  if (a.painted === 0 || b.painted === 0) return 0;
  return colorDist3(a.meanR, a.meanG, a.meanB, b.meanR, b.meanG, b.meanB);
}

function isCoveringOverlay(overlay: OverlayPaintStats, base: OverlayPaintStats): boolean {
  return overlay.fill >= OVERLAY_COVER_FILL
    && base.fill >= OVERLAY_BASE_PAINTED_FILL
    && overlayMeanDist(overlay, base) >= OVERLAY_COVER_COLOR_DIST;
}

/** Merge painted pixels into color clusters (Euclidean RGB). */
function clusterPaintedColors(img: RgbaImage, rects: Rect[], mergeDist = 40): { k: number; top2: number } {
  const clusters: Array<[number, number, number, number]> = [];
  for (const [x, y, w, h] of rects) {
    for (let yy = 0; yy < h; yy++) {
      for (let xx = 0; xx < w; xx++) {
        const i = ((y + yy) * img.width + (x + xx)) * 4;
        const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2], a = img.data[i + 3];
        if (a <= 16) continue;
        let hit = -1, best = 1e9;
        for (let c = 0; c < clusters.length; c++) {
          const d = colorDist3(r, g, b, clusters[c][0], clusters[c][1], clusters[c][2]);
          if (d < best) { best = d; hit = c; }
        }
        if (hit >= 0 && best <= mergeDist) {
          const cl = clusters[hit];
          const n = cl[3] + 1;
          cl[0] += (r - cl[0]) / n;
          cl[1] += (g - cl[1]) / n;
          cl[2] += (b - cl[2]) / n;
          cl[3] = n;
        } else {
          clusters.push([r, g, b, 1]);
        }
      }
    }
  }
  const total = clusters.reduce((s, c) => s + c[3], 0);
  clusters.sort((a, b) => b[3] - a[3]);
  const top2 = clusters.slice(0, 2).reduce((s, c) => s + c[3], 0);
  return { k: clusters.length, top2: total ? top2 / total : 0 };
}

/**
 * A high-fill overlay front that is only a few flat color clusters (a jacket
 * plate, a solid sleeve wash) should be dropped when the base front already
 * has clearly more structure (bow, stripes, cuff), even if mean RGB is close.
 * Does not use job ids. Hats stay on hatOverlayWorthKeeping.
 */
const OVERLAY_PLATE_MAX_CLUSTERS = 4;
const OVERLAY_PLATE_TOP2 = 0.7;
const OVERLAY_BASE_CLUSTER_GAP = 3;
const OVERLAY_BASE_TOP2_GAP = 0.15;

function isLowDetailPlateOverStructuredBase(img: RgbaImage, overlayRects: Rect[], baseRects: Rect[]): boolean {
  const over = overlayPaintStats(img, overlayRects, false);
  const base = overlayPaintStats(img, baseRects, false);
  if (over.fill < OVERLAY_COVER_FILL || base.fill < OVERLAY_BASE_PAINTED_FILL) return false;
  const oC = clusterPaintedColors(img, overlayRects);
  const bC = clusterPaintedColors(img, baseRects);
  const overFlat = oC.k <= OVERLAY_PLATE_MAX_CLUSTERS && oC.top2 >= OVERLAY_PLATE_TOP2;
  const baseRicher = bC.k >= oC.k + OVERLAY_BASE_CLUSTER_GAP && bC.top2 <= oC.top2 - OVERLAY_BASE_TOP2_GAP;
  return overFlat && baseRicher;
}

/** Official groups are stored as top, underside, right, front, left, back. */
function frontRectOf(rects: Rect[]): Rect {
  return rects[3] ?? rects[0];
}

function hatOverlayWorthKeeping(img: RgbaImage): boolean {
  const stats = overlayPaintStats(img, HEAD_OVERLAY, true);
  if (stats.fill <= OVERLAY_EMPTY_FILL || stats.painted < 2) return false;
  // Keep hat overlays only when they look intentionally painted (some variance, not a flat full-bleed).
  return stats.variance > 80;
}

function keepBodyOrLimbOverlay(img: RgbaImage, overlayRects: Rect[], baseRects: Rect[]): boolean {
  const overAll = overlayPaintStats(img, overlayRects, false);
  if (overAll.fill <= OVERLAY_EMPTY_FILL) return false;
  if (overAll.fill <= OVERLAY_SPARSE_KEEP_FILL) return true;
  const frontOver = overlayPaintStats(img, [frontRectOf(overlayRects)], false);
  const frontBase = overlayPaintStats(img, [frontRectOf(baseRects)], false);
  if (isCoveringOverlay(frontOver, frontBase)) return false;
  if (isLowDetailPlateOverStructuredBase(img, [frontRectOf(overlayRects)], [frontRectOf(baseRects)])) return false;
  const baseAll = overlayPaintStats(img, baseRects, false);
  if (isCoveringOverlay(overAll, baseAll)) return false;
  if (isLowDetailPlateOverStructuredBase(img, overlayRects, baseRects)) return false;
  return true;
}

export function decideOverlays(img: RgbaImage, model: SkinModel): OverlayKeep {
  const armsOver = armOverlayRects(model);
  const armsBase = armBaseRects(model);
  const keep: OverlayKeep = {
    hat: hatOverlayWorthKeeping(img),
    body: keepBodyOrLimbOverlay(img, BODY_OVERLAY, BODY),
    armRight: keepBodyOrLimbOverlay(img, armsOver.right, armsBase.right),
    armLeft: keepBodyOrLimbOverlay(img, armsOver.left, armsBase.left),
    legRight: keepBodyOrLimbOverlay(img, LEG_RIGHT_OVERLAY, LEG_RIGHT),
    legLeft: keepBodyOrLimbOverlay(img, LEG_LEFT_OVERLAY, LEG_LEFT),
  };
  // When the body overlay is a covering wash over an already-painted shirt,
  // the same chart-continuation paint is usually stamped onto limb overlays.
  // Keep only sparse accessories on those limbs.
  if (!keep.body) {
    const tighten = (currentlyKeep: boolean, overlayRects: Rect[]): boolean => {
      if (!currentlyKeep) return false;
      const overAll = overlayPaintStats(img, overlayRects, false);
      const front = overlayPaintStats(img, [frontRectOf(overlayRects)], false);
      if (Math.max(overAll.fill, front.fill) <= OVERLAY_SPARSE_KEEP_FILL) return true;
      return false;
    };
    keep.armRight = tighten(keep.armRight, armsOver.right);
    keep.armLeft = tighten(keep.armLeft, armsOver.left);
    keep.legRight = tighten(keep.legRight, LEG_RIGHT_OVERLAY);
    keep.legLeft = tighten(keep.legLeft, LEG_LEFT_OVERLAY);
  }
  return keep;
}

function copyPaintedRect(
  img: RgbaImage,
  sx: number,
  sy: number,
  dx: number,
  dy: number,
  w: number,
  h: number,
): void {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = ((sy + y) * img.width + (sx + x)) * 4;
      const di = ((dy + y) * img.width + (dx + x)) * 4;
      if (img.data[si + 3] <= 16) continue;
      if (img.data[di + 3] > 16) continue;
      img.data[di] = img.data[si];
      img.data[di + 1] = img.data[si + 1];
      img.data[di + 2] = img.data[si + 2];
      img.data[di + 3] = img.data[si + 3];
    }
  }
}

/**
 * If a skirt (or similar lower garment) exists only on the body/leg overlay
 * and the lower torso / upper-leg base is empty, copy that paint onto the base
 * before the covering overlay is dropped.
 */
function remapOverlaySkirtToBase(img: RgbaImage, model: SkinModel): void {
  void model;
  const bodyFront = frontRectOf(BODY);
  const bodyFrontOver = frontRectOf(BODY_OVERLAY);
  const lowerH = 4;
  const lowerBase: Rect = [bodyFront[0], bodyFront[1] + bodyFront[3] - lowerH, bodyFront[2], lowerH];
  const lowerOver: Rect = [bodyFrontOver[0], bodyFrontOver[1] + bodyFrontOver[3] - lowerH, bodyFrontOver[2], lowerH];
  if (overlayPaintStats(img, [lowerBase], false).fill < OVERLAY_BASE_PAINTED_FILL
    && overlayPaintStats(img, [lowerOver], false).fill >= 0.25) {
    for (let i = 0; i < BODY.length; i++) {
      const [bx, by, bw, bh] = BODY[i];
      const [ox, oy] = BODY_OVERLAY[i];
      if (bh < 8) continue;
      copyPaintedRect(img, ox, oy + bh - lowerH, bx, by + bh - lowerH, bw, lowerH);
    }
  }
  const legPairs: Array<[Rect[], Rect[]]> = [
    [LEG_RIGHT, LEG_RIGHT_OVERLAY],
    [LEG_LEFT, LEG_LEFT_OVERLAY],
  ];
  for (const [baseRects, overRects] of legPairs) {
    const fb = frontRectOf(baseRects);
    const fo = frontRectOf(overRects);
    const upperBase: Rect = [fb[0], fb[1], fb[2], 4];
    const upperOver: Rect = [fo[0], fo[1], fo[2], 4];
    if (overlayPaintStats(img, [upperBase], false).fill >= OVERLAY_BASE_PAINTED_FILL) continue;
    if (overlayPaintStats(img, [upperOver], false).fill < 0.25) continue;
    copyPaintedRect(img, fo[0], fo[1], fb[0], fb[1], fb[2], 4);
  }
}

function forcePaintedBaseOpaque(img: RgbaImage, model: SkinModel): void {
  const mask = uvMask(model, false);
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const a = i * 4 + 3;
    if (img.data[a] > BASE_OPAQUE_ALPHA_MIN) img.data[a] = 255;
  }
}

/** Conservative flesh: not a white shirt, not a saturated red garment, not a dark shoe. */
function isLimbFleshPixel(r: number, g: number, b: number, a: number): boolean {
  if (a <= 16) return false;
  const L = 0.299 * r + 0.587 * g + 0.114 * b;
  if (L < 80 || L > 230) return false;
  if (r < g + 15 || r < b + 20) return false;
  if (r >= 210 && g >= 210 && b >= 210) return false;
  if (r > g + 80 && r > b + 80 && g < 80) return false;
  return g > 60 && b > 40;
}

/** Dark brown / near-black shoe leather at a wrist or ankle. */
function isShoeBrownPixel(r: number, g: number, b: number, a: number): boolean {
  if (a <= 16) return false;
  const L = 0.299 * r + 0.587 * g + 0.114 * b;
  if (L > 110 || L < 15) return false;
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  if (chroma < 8 && L < 70) return true;
  return r > g && g >= b - 5 && r > b + 10 && g < 100;
}

type ArmRole = "sleeve" | "leg" | "unknown";

function limbShaftRects(rects: Rect[]): Rect[] {
  // Official groups: top, underside, right, front, left, back. Shaft is the last four.
  return rects.slice(2, 6);
}

function armShaftBandFracs(img: RgbaImage, shaft: Rect[]): { topFlesh: number; botShoe: number; opaque: number } {
  let topN = 0, topFlesh = 0, botN = 0, botShoe = 0, opaque = 0;
  for (const [x, y, w, h] of shaft) {
    for (let yy = 0; yy < h; yy++) {
      for (let xx = 0; xx < w; xx++) {
        const i = ((y + yy) * img.width + (x + xx)) * 4;
        const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2], a = img.data[i + 3];
        if (a <= 16) continue;
        opaque++;
        if (yy < 3) {
          topN++;
          if (isLimbFleshPixel(r, g, b, a)) topFlesh++;
        }
        if (yy >= h - 3) {
          botN++;
          if (isShoeBrownPixel(r, g, b, a)) botShoe++;
        }
      }
    }
  }
  return { topFlesh: topN ? topFlesh / topN : 0, botShoe: botN ? botShoe / botN : 0, opaque };
}

function rectGroupMae(img: RgbaImage, a: Rect[], b: Rect[], flipX: boolean): number {
  let sum = 0, n = 0;
  const faces = Math.min(a.length, b.length);
  for (let i = 0; i < faces; i++) {
    const [ax, ay, aw, ah] = a[i];
    const [bx, by, bw, bh] = b[i];
    const w = Math.min(aw, bw), h = Math.min(ah, bh);
    for (let yy = 0; yy < h; yy++) {
      for (let xx = 0; xx < w; xx++) {
        const ia = ((ay + yy) * img.width + (ax + xx)) * 4;
        const xb = flipX ? bx + (w - 1 - xx) : bx + xx;
        const ib = ((by + yy) * img.width + xb) * 4;
        const aa = img.data[ia + 3], ba = img.data[ib + 3];
        if (aa <= 16 && ba <= 16) continue;
        sum += Math.abs(img.data[ia] - img.data[ib])
          + Math.abs(img.data[ia + 1] - img.data[ib + 1])
          + Math.abs(img.data[ia + 2] - img.data[ib + 2])
          + Math.abs(aa - ba);
        n++;
      }
    }
  }
  return n ? sum / n : 999;
}

function minMaeToLegs(img: RgbaImage, armShaft: Rect[], legs: Rect[][]): number {
  let best = 999;
  for (const leg of legs) {
    const shaft = limbShaftRects(leg);
    best = Math.min(best, rectGroupMae(img, armShaft, shaft, false), rectGroupMae(img, armShaft, shaft, true));
  }
  return best;
}

const ARM_LEG_LIKE_FLESH = 0.2;
const ARM_LEG_LIKE_SHOE = 0.4;
const ARM_LEG_COPY_MAE = 90;
const ARM_SLEEVE_FLESH_MAX = 0.15;
const ARM_SLEEVE_SHOE_MAX = 0.15;

export function classifyArmRole(img: RgbaImage, armRects: Rect[], legRects: Rect[][]): ArmRole {
  const shaft = limbShaftRects(armRects);
  const bands = armShaftBandFracs(img, shaft);
  if (bands.opaque < 24) return "unknown";
  const mae = minMaeToLegs(img, shaft, legRects);
  const looksLeg = bands.topFlesh >= ARM_LEG_LIKE_FLESH && bands.botShoe >= ARM_LEG_LIKE_SHOE;
  if (looksLeg && mae <= ARM_LEG_COPY_MAE) return "leg";
  if (bands.topFlesh < ARM_SLEEVE_FLESH_MAX && bands.botShoe < ARM_SLEEVE_SHOE_MAX) return "sleeve";
  return "unknown";
}

function copyFlippedRect(img: RgbaImage, sx: number, sy: number, dx: number, dy: number, w: number, h: number): void {
  const src = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = ((sy + y) * img.width + (sx + x)) * 4;
      src.set(img.data.subarray(si, si + 4), (y * w + x) * 4);
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const di = ((dy + y) * img.width + (dx + x)) * 4;
      const si = (y * w + (w - 1 - x)) * 4;
      img.data[di] = src[si];
      img.data[di + 1] = src[si + 1];
      img.data[di + 2] = src[si + 2];
      img.data[di + 3] = src[si + 3];
    }
  }
}

/**
 * If one arm is a sleeve and the other is painted like this skin's own leg
 * (flesh at the hip, shoe-brown at the wrist, and a close copy of a leg
 * shaft), mirror the sleeve-like arm onto the bad arm. Do not invent a
 * sleeve when both arms are leg-like or classification is uncertain.
 * Overlay is copied only when the donor overlay is itself sleeve-like and
 * not a low-detail covering plate.
 */
export function repairMismatchedArmIdentity(
  img: RgbaImage,
  model: SkinModel,
  keep: OverlayKeep,
): { dest: "left" | "right" | null; copied: boolean; keepDestOverlay: boolean; roles: { right: ArmRole; left: ArmRole } } {
  const arms = armBaseRects(model);
  const overs = armOverlayRects(model);
  const legs = [LEG_RIGHT, LEG_LEFT];
  const right = classifyArmRole(img, arms.right, legs);
  const left = classifyArmRole(img, arms.left, legs);
  const roles = { right, left };
  let donor: "right" | "left" | null = null;
  let dest: "right" | "left" | null = null;
  if (right === "sleeve" && left === "leg") { donor = "right"; dest = "left"; }
  else if (left === "sleeve" && right === "leg") { donor = "left"; dest = "right"; }
  else {
    return { dest: null, copied: false, keepDestOverlay: true, roles };
  }
  const src = donor === "right" ? arms.right : arms.left;
  const dst = dest === "right" ? arms.right : arms.left;
  // Face order: top, underside, right, front, left, back.
  // Outer = right-arm "right" / left-arm "left"; inner is the opposite.
  const donorOuter = donor === "right" ? 2 : 4;
  const donorInner = donor === "right" ? 4 : 2;
  const destOuter = dest === "right" ? 2 : 4;
  const destInner = dest === "right" ? 4 : 2;
  const map: Array<[number, number]> = [
    [0, 0], [1, 1], [3, 3], [5, 5],
    [destOuter, donorOuter], [destInner, donorInner],
  ];
  for (const [di, si] of map) {
    const [sx, sy, sw, sh] = src[si];
    const [dx, dy, dw, dh] = dst[di];
    const w = Math.min(sw, dw), h = Math.min(sh, dh);
    copyFlippedRect(img, sx, sy, dx, dy, w, h);
  }
  const donorOverRects = donor === "right" ? overs.right : overs.left;
  const destOverRects = dest === "right" ? overs.right : overs.left;
  const donorOverRole = classifyArmRole(img, donorOverRects, legs);
  const donorOverIsPlate = isLowDetailPlateOverStructuredBase(img, [frontRectOf(donorOverRects)], [frontRectOf(src)]);
  const copyOver = donorOverRole === "sleeve" && !donorOverIsPlate && (donor === "right" ? keep.armRight : keep.armLeft);
  if (copyOver) {
    const oSrc = donorOverRects, oDst = destOverRects;
    const oMap: Array<[number, number]> = [
      [0, 0], [1, 1], [3, 3], [5, 5],
      [destOuter, donorOuter], [destInner, donorInner],
    ];
    for (const [di, si] of oMap) {
      const [sx, sy, sw, sh] = oSrc[si];
      const [dx, dy, dw, dh] = oDst[di];
      const w = Math.min(sw, dw), h = Math.min(sh, dh);
      copyFlippedRect(img, sx, sy, dx, dy, w, h);
    }
  }
  return { dest, copied: true, keepDestOverlay: copyOver, roles };
}

/** Light/medium facial skin, not dark-brown hair and not a near-white/gray page pixel. */
function isFacialFleshPixel(r: number, g: number, b: number, a: number): boolean {
  if (a < 16) return false;
  const L = luma(r, g, b);
  if (L < 130 || L > 250) return false;
  if (!(r > 120 && g > 80 && b > 50 && r > g && g > b - 5)) return false;
  if (Math.max(r, g, b) - Math.min(r, g, b) < 20) return false;
  return true;
}

function isCapPaintPixel(r: number, g: number, b: number, a: number): boolean {
  if (a <= 16 || isFacialFleshPixel(r, g, b, a)) return false;
  const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(1, Math.max(r, g, b));
  return r > g + 40 && r > b + 40 && r > 80 && sat > 0.35;
}

function isHairPaintPixel(r: number, g: number, b: number, a: number): boolean {
  if (a <= 16 || isFacialFleshPixel(r, g, b, a) || isCapPaintPixel(r, g, b, a)) return false;
  return luma(r, g, b) < 160;
}

const HAT_FACE_BRIM_MAX = 2;
const HAT_FACE_WINDOW_FILL_MIN = 0.8;
const HAT_FACE_WINDOW_PLATE_MIN = 0.85;
const HAT_FACE_WINDOW_MAX_CLUSTERS = 4;
const HAT_FACE_WINDOW_FLESH_MAX = 5;
const HAT_FACE_WINDOW_FLESH_FRAC_MAX = 0.12;
const HAT_FACE_BASE_FILL_MIN = 0.35;
const HAT_FACE_BASE_FLESH_MIN = 6;
const HAT_FACE_CAP_ROW_MIN = 0.6;

type HatFaceName = "front" | "right" | "left" | "back";

function countRectPred(
  img: RgbaImage,
  rect: Rect,
  pred: (r: number, g: number, b: number, a: number) => boolean,
): number {
  const [x, y, w, h] = rect;
  let n = 0;
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const i = ((y + yy) * img.width + (x + xx)) * 4;
      if (pred(img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3])) n++;
    }
  }
  return n;
}

function hatFaceWindowRect(rect: Rect): Rect {
  const [x, y, w, h] = rect;
  return [x, y + HAT_FACE_BRIM_MAX, w, Math.max(0, h - HAT_FACE_BRIM_MAX)];
}

/**
 * True when the hat-overlay face below a short brim is a high-fill covering
 * plate (hair or flat cap continuation, few color clusters, no facial flesh)
 * and the matching base face is already painted. Uncertain or feature-rich
 * overlays (painted faces, eye bands, structured copies) are left alone.
 */
function hatFaceIsCoveringPlate(img: RgbaImage, overlay: Rect, base: Rect, requireBaseFlesh: boolean): boolean {
  const windowRect = hatFaceWindowRect(overlay);
  const over = overlayPaintStats(img, [windowRect], false);
  if (over.fill < HAT_FACE_WINDOW_FILL_MIN) return false;
  const flesh = countRectPred(img, windowRect, isFacialFleshPixel);
  if (flesh > HAT_FACE_WINDOW_FLESH_MAX) return false;
  if (over.painted > 0 && flesh / over.painted > HAT_FACE_WINDOW_FLESH_FRAC_MAX) return false;
  const cl = clusterPaintedColors(img, [windowRect]);
  if (cl.k > HAT_FACE_WINDOW_MAX_CLUSTERS) return false;
  const hair = countRectPred(img, windowRect, isHairPaintPixel);
  const cap = countRectPred(img, windowRect, isCapPaintPixel);
  if (over.painted <= 0 || (hair + cap) / over.painted < HAT_FACE_WINDOW_PLATE_MIN) return false;
  const baseWindow = hatFaceWindowRect(base);
  const baseStats = overlayPaintStats(img, [baseWindow], false);
  if (baseStats.fill < HAT_FACE_BASE_FILL_MIN) return false;
  if (requireBaseFlesh && countRectPred(img, baseWindow, isFacialFleshPixel) < HAT_FACE_BASE_FLESH_MIN) return false;
  return true;
}

function hatFaceBrimRows(img: RgbaImage, rect: Rect): number {
  const [x, y, w] = rect;
  let brim = 0;
  for (let row = 0; row < HAT_FACE_BRIM_MAX; row++) {
    let opaque = 0, cap = 0;
    for (let xx = 0; xx < w; xx++) {
      const i = ((y + row) * img.width + (x + xx)) * 4;
      const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2], a = img.data[i + 3];
      if (a <= 16) continue;
      opaque++;
      if (isCapPaintPixel(r, g, b, a)) cap++;
    }
    if (opaque > 0 && cap / opaque >= HAT_FACE_CAP_ROW_MIN) brim = row + 1;
    else break;
  }
  return brim;
}

function punchHatOverlayFaceBelowBrim(img: RgbaImage, rect: Rect): void {
  const [x, y, w, h] = rect;
  const brim = hatFaceBrimRows(img, rect);
  for (let yy = brim; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      img.data[((y + yy) * img.width + (x + xx)) * 4 + 3] = 0;
    }
  }
}

/**
 * Open a face window in a kept hat overlay when the overlay face is a covering
 * hair/cap plate and the base already has a painted face. Keeps a short cap
 * brim on upper rows. Does not invent face texels, does not drop the hat, and
 * does not reuse packing-path clearHatOverlayOverInnerFace (that function
 * would blindly clear every y>=2 overlay pixel over opaque base).
 * Side/back plates are windowed only when the front was windowed and the side
 * itself is the same kind of covering plate (sparse fringes stay).
 */
export function openHatOverlayFaceWindow(img: RgbaImage): { punched: HatFaceName[] } {
  const punched: HatFaceName[] = [];
  if (img.width !== 64 || img.height !== 64) return { punched };
  const frontOver = frontRectOf(HEAD_OVERLAY);
  const frontBase = frontRectOf(HEAD);
  if (!hatFaceIsCoveringPlate(img, frontOver, frontBase, true)) return { punched };
  punchHatOverlayFaceBelowBrim(img, frontOver);
  punched.push("front");
  const sides: Array<{ name: HatFaceName; over: Rect; base: Rect }> = [
    { name: "right", over: HEAD_OVERLAY[2], base: HEAD[2] },
    { name: "left", over: HEAD_OVERLAY[4], base: HEAD[4] },
    { name: "back", over: HEAD_OVERLAY[5], base: HEAD[5] },
  ];
  for (const side of sides) {
    if (!hatFaceIsCoveringPlate(img, side.over, side.base, false)) continue;
    punchHatOverlayFaceBelowBrim(img, side.over);
    punched.push(side.name);
  }
  return { punched };
}

function applyOfficialUvOverlays(scaled: RgbaImage, model: SkinModel): RgbaImage {
  const work: RgbaImage = { width: scaled.width, height: scaled.height, data: new Uint8Array(scaled.data) };
  const keep = decideOverlays(work, model);
  if (!keep.body) remapOverlaySkirtToBase(work, model);
  forcePaintedBaseOpaque(work, model);
  // Run before applyUvMask so unusedBackdropPalette still sees the page.
  clearPageBackdropOnHatOverlayBottom(work, model);
  const limb = repairMismatchedArmIdentity(work, model, keep);
  if (!limb.keepDestOverlay) {
    if (limb.dest === "left") keep.armLeft = false;
    if (limb.dest === "right") keep.armRight = false;
  }
  openHatOverlayFaceWindow(work);
  return applyUvMask(work, model, keep);
}

function colorDist3(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

const COLOR_BG_TOLERANCE = 42;
/** Corner colors darker than this are never used as a chroma key (black clothes must stay). */
const DARK_BG_LUMA_MAX = 85;

type BgInfo = { mode: "alpha" | "color" | "dark" | "none"; r: number; g: number; b: number };

function luma(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function detectBackground(img: RgbaImage): BgInfo {
  const n = img.width * img.height;
  let transparent = 0;
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] < 16) transparent++;
  if (transparent > n * 0.05) return { mode: "alpha", r: 0, g: 0, b: 0 };

  const corners: Array<[number, number]> = [
    [0, 0],
    [img.width - 1, 0],
    [0, img.height - 1],
    [img.width - 1, img.height - 1],
  ];
  const samples: number[] = [];
  for (const [cx, cy] of corners) {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const x = Math.max(0, Math.min(img.width - 1, cx + dx));
        const y = Math.max(0, Math.min(img.height - 1, cy + dy));
        const i = at(img, x, y);
        if (img.data[i + 3] < 16) continue;
        samples.push(img.data[i], img.data[i + 1], img.data[i + 2]);
      }
    }
  }
  const count = samples.length / 3;
  if (count < 12) return { mode: "none", r: 0, g: 0, b: 0 };
  let sR = 0, sG = 0, sB = 0;
  for (let i = 0; i < samples.length; i += 3) {
    sR += samples[i];
    sG += samples[i + 1];
    sB += samples[i + 2];
  }
  const mR = sR / count, mG = sG / count, mB = sB / count;
  let acc = 0;
  for (let i = 0; i < samples.length; i += 3) {
    const d = colorDist3(samples[i], samples[i + 1], samples[i + 2], mR, mG, mB);
    acc += d * d;
  }
  const std = Math.sqrt(acc / count);
  if (std > 18) return { mode: "none", r: 0, g: 0, b: 0 };
  const r = Math.round(mR), g = Math.round(mG), b = Math.round(mB);
  // A dark or near-black ground must not be keyed out: a black fedora/jacket/jeans
  // would otherwise match the corners and disappear.
  if (luma(r, g, b) <= DARK_BG_LUMA_MAX) return { mode: "dark", r, g, b };
  return { mode: "color", r, g, b };
}

function floodBackgroundMask(img: RgbaImage, bg: BgInfo, tolerance = COLOR_BG_TOLERANCE): Uint8Array | null {
  if (bg.mode !== "color") return null;
  const w = img.width, h = img.height;
  const mask = new Uint8Array(w * h);
  const visited = new Uint8Array(w * h);
  const qx = new Int32Array(w * h);
  const qy = new Int32Array(w * h);
  let qs = 0, qe = 0;
  const enqueue = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const idx = y * w + x;
    if (visited[idx]) return;
    visited[idx] = 1;
    const i = idx * 4;
    if (img.data[i + 3] < 16) {
      mask[idx] = 1;
      qx[qe] = x;
      qy[qe] = y;
      qe++;
      return;
    }
    if (colorDist3(img.data[i], img.data[i + 1], img.data[i + 2], bg.r, bg.g, bg.b) > tolerance) return;
    mask[idx] = 1;
    qx[qe] = x;
    qy[qe] = y;
    qe++;
  };
  // Seed every border pixel so a slightly noisy corner still floods the ground.
  for (let x = 0; x < w; x++) {
    enqueue(x, 0);
    enqueue(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    enqueue(0, y);
    enqueue(w - 1, y);
  }
  while (qs < qe) {
    const x = qx[qs], y = qy[qs];
    qs++;
    enqueue(x + 1, y);
    enqueue(x - 1, y);
    enqueue(x, y + 1);
    enqueue(x, y - 1);
  }
  return mask;
}

function isForeground(img: RgbaImage, x: number, y: number, bg: BgInfo, mask?: Uint8Array | null): boolean {
  const i = at(img, x, y);
  if (img.data[i + 3] < 16) return false;
  if (mask) return mask[y * img.width + x] !== 1;
  // Never treat a dark/near-black ground as a chroma key.
  if (bg.mode === "color") return colorDist3(img.data[i], img.data[i + 1], img.data[i + 2], bg.r, bg.g, bg.b) > COLOR_BG_TOLERANCE;
  return true;
}

function foregroundBounds(img: RgbaImage, bg: BgInfo, mask?: Uint8Array | null): { x0: number; y0: number; x1: number; y1: number; count: number } | null {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1, count = 0;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (!isForeground(img, x, y, bg, mask)) continue;
      count++;
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  }
  if (count < 16 || x1 < x0 || y1 < y0) return null;
  return { x0, y0, x1, y1, count };
}

/** Drop leading/trailing rows and columns that only have sparse specks. */
function densityBounds(img: RgbaImage): { x0: number; y0: number; x1: number; y1: number } | null {
  const rowCounts = new Int32Array(img.height);
  const colCounts = new Int32Array(img.width);
  let maxRow = 0, maxCol = 0;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.data[(y * img.width + x) * 4 + 3] < 16) continue;
      rowCounts[y]++;
      colCounts[x]++;
    }
    if (rowCounts[y] > maxRow) maxRow = rowCounts[y];
  }
  for (let x = 0; x < img.width; x++) if (colCounts[x] > maxCol) maxCol = colCounts[x];
  if (maxRow < 2 || maxCol < 2) return null;
  const minRow = Math.max(2, Math.round(maxRow * 0.08));
  const minCol = Math.max(2, Math.round(maxCol * 0.08));
  let y0 = 0, y1 = img.height - 1, x0 = 0, x1 = img.width - 1;
  while (y0 < img.height && rowCounts[y0] < minRow) y0++;
  while (y1 > y0 && rowCounts[y1] < minRow) y1--;
  while (x0 < img.width && colCounts[x0] < minCol) x0++;
  while (x1 > x0 && colCounts[x1] < minCol) x1--;
  if (y1 < y0 || x1 < x0) return null;
  return { x0, y0, x1, y1 };
}

function cropRect(src: RgbaImage, x: number, y: number, w: number, h: number): RgbaImage {
  const data = new Uint8Array(w * h * 4);
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const sx = Math.max(0, Math.min(src.width - 1, x + xx));
      const sy = Math.max(0, Math.min(src.height - 1, y + yy));
      const si = at(src, sx, sy);
      const di = (yy * w + xx) * 4;
      data[di] = src.data[si];
      data[di + 1] = src.data[si + 1];
      data[di + 2] = src.data[si + 2];
      data[di + 3] = src.data[si + 3];
    }
  }
  return { width: w, height: h, data };
}

/** Area-average / box-filter shrink. Kept for tests; packing must not use this. */
export function resizeArea(src: RgbaImage, tw: number, th: number): RgbaImage {
  if (tw < 1 || th < 1) return { width: tw, height: th, data: new Uint8Array(Math.max(0, tw * th * 4)) };
  if (src.width === tw && src.height === th) return src;
  if (tw >= src.width && th >= src.height) return resizeBilinear(src, tw, th);
  const data = new Uint8Array(tw * th * 4);
  for (let y = 0; y < th; y++) {
    const sy0 = (y * src.height) / th;
    const sy1 = ((y + 1) * src.height) / th;
    for (let x = 0; x < tw; x++) {
      const sx0 = (x * src.width) / tw;
      const sx1 = ((x + 1) * src.width) / tw;
      let r = 0, g = 0, b = 0, a = 0, wsum = 0;
      const xStart = Math.floor(sx0);
      const xEnd = Math.min(src.width - 1, Math.max(xStart, Math.ceil(sx1) - 1));
      const yStart = Math.floor(sy0);
      const yEnd = Math.min(src.height - 1, Math.max(yStart, Math.ceil(sy1) - 1));
      for (let yy = yStart; yy <= yEnd; yy++) {
        const yOverlap = Math.min(sy1, yy + 1) - Math.max(sy0, yy);
        if (yOverlap <= 0) continue;
        for (let xx = xStart; xx <= xEnd; xx++) {
          const xOverlap = Math.min(sx1, xx + 1) - Math.max(sx0, xx);
          const wt = xOverlap * yOverlap;
          if (wt <= 0) continue;
          const i = at(src, xx, yy);
          r += src.data[i] * wt;
          g += src.data[i + 1] * wt;
          b += src.data[i + 2] * wt;
          a += src.data[i + 3] * wt;
          wsum += wt;
        }
      }
      const di = (y * tw + x) * 4;
      if (wsum > 0) {
        data[di] = Math.round(r / wsum);
        data[di + 1] = Math.round(g / wsum);
        data[di + 2] = Math.round(b / wsum);
        data[di + 3] = Math.round(a / wsum);
      }
    }
  }
  return { width: tw, height: th, data };
}

function rgbaKey(r: number, g: number, b: number): number {
  return ((r & 255) << 16) | ((g & 255) << 8) | (b & 255);
}

/**
 * Snap very similar shades to a color that already exists on the sprite.
 * Assignment is to the nearest more-frequent medoid under maxDist, so a
 * soft cap or skin gradient collapses, but eyes, mouths, and a two-color
 * hat stay distinct when they are farther than maxDist from those medoids.
 */
export function tightenPalette(img: RgbaImage, maxDist = 22): RgbaImage {
  type Shade = { r: number; g: number; b: number; a: number; n: number; key: number };
  const shades = new Map<number, Shade>();
  const n = img.width * img.height;
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    const a = img.data[i + 3];
    if (a < 16) continue;
    const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
    const key = rgbaKey(r, g, b);
    const s = shades.get(key);
    if (s) s.n++;
    else shades.set(key, { r, g, b, a, n: 1, key });
  }
  if (shades.size <= 1) return img;
  const ordered = [...shades.values()].sort((a, b) => b.n - a.n);
  const seeds: Shade[] = [];
  const assign = new Map<number, Shade>();
  for (const c of ordered) {
    let best: Shade | null = null;
    let bestD = maxDist;
    for (const s of seeds) {
      const d = colorDist3(c.r, c.g, c.b, s.r, s.g, s.b);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    if (best) assign.set(c.key, best);
    else {
      seeds.push(c);
      assign.set(c.key, c);
    }
  }
  const data = new Uint8Array(img.data);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    if (data[i + 3] < 16) continue;
    const mapped = assign.get(rgbaKey(data[i], data[i + 1], data[i + 2]));
    if (!mapped) continue;
    data[i] = mapped.r;
    data[i + 1] = mapped.g;
    data[i + 2] = mapped.b;
    data[i + 3] = mapped.a;
  }
  return { width: img.width, height: img.height, data };
}

/**
 * Shrink that keeps high-contrast minorities (eyes, mouth) which plain
 * top-left nearest-neighbor can skip, without area-mean blending.
 * A feature is promoted only when it is clearly different from the
 * default sample and occupies enough of the region that a one- or
 * two-pixel bangs gap in a large cell is not treated as a feature.
 */
const FEATURE_PRESERVE_DIST = 40;

export function resizeNearestPreserveFeatures(src: RgbaImage, tw: number, th: number, preserveFeatures = true): RgbaImage {
  if (tw < 1 || th < 1) return { width: tw, height: th, data: new Uint8Array(Math.max(0, tw * th * 4)) };
  if (src.width === tw && src.height === th) return src;
  const data = new Uint8Array(tw * th * 4);
  for (let y = 0; y < th; y++) {
    const sy0 = Math.floor((y * src.height) / th);
    const sy1 = Math.max(sy0 + 1, Math.min(src.height, Math.floor(((y + 1) * src.height) / th)));
    for (let x = 0; x < tw; x++) {
      const sx0 = Math.floor((x * src.width) / tw);
      const sx1 = Math.max(sx0 + 1, Math.min(src.width, Math.floor(((x + 1) * src.width) / tw)));
      const area = (sx1 - sx0) * (sy1 - sy0);
      const defSi = (sy0 * src.width + sx0) * 4;
      const counts = new Map<number, { si: number; n: number; r: number; g: number; b: number }>();
      let opaque = 0;
      for (let yy = sy0; yy < sy1; yy++) {
        for (let xx = sx0; xx < sx1; xx++) {
          const si = (yy * src.width + xx) * 4;
          if (src.data[si + 3] < 16) continue;
          opaque++;
          const key = rgbaKey(src.data[si], src.data[si + 1], src.data[si + 2]);
          const prev = counts.get(key);
          if (prev) prev.n++;
          else counts.set(key, { si, n: 1, r: src.data[si], g: src.data[si + 1], b: src.data[si + 2] });
        }
      }
      let mode = counts.get(rgbaKey(src.data[defSi], src.data[defSi + 1], src.data[defSi + 2]));
      if (!mode || src.data[defSi + 3] < 16) {
        for (const entry of counts.values()) {
          if (!mode || entry.n > mode.n) mode = entry;
        }
      } else {
        for (const entry of counts.values()) {
          if (entry.n > mode.n) mode = entry;
        }
      }
      let si = mode ? mode.si : defSi;
      const modeShare = opaque ? (mode ? mode.n / opaque : 0) : 1;
      // A clear majority keeps its color so a thin hat sliver cannot stain a face
      // texel. Contested cells may keep a high-contrast minority (eyes, mouth)
      // that top-left nearest-neighbor would skip. Clothing/limb shrink passes
      // preserveFeatures=false so garment noise is not kept as a "feature."
      const minFeat = area >= 16 ? Math.max(2, Math.floor(area * 0.08)) : 1;
      if (preserveFeatures && mode && modeShare < 0.8) {
        let best: { si: number; n: number; d: number } | null = null;
        let featN = 0;
        for (const entry of counts.values()) {
          const d = colorDist3(entry.r, entry.g, entry.b, mode.r, mode.g, mode.b);
          if (d <= FEATURE_PRESERVE_DIST) continue;
          featN += entry.n;
          if (!best || entry.n > best.n || (entry.n === best.n && d > best.d)) {
            best = { si: entry.si, n: entry.n, d };
          }
        }
        if (best && featN >= minFeat) si = best.si;
      }
      const di = (y * tw + x) * 4;
      data[di] = src.data[si];
      data[di + 1] = src.data[si + 1];
      data[di + 2] = src.data[si + 2];
      data[di + 3] = src.data[si + 3];
    }
  }
  return { width: tw, height: th, data };
}

/**
 * Fit a packing sprite. Dest texels stay source-palette colors (no area-mean
 * blend). When shrinking, high-contrast features in each source region are
 * kept, then very similar shades are snapped together.
 */
export function resizeSprite(src: RgbaImage, tw: number, th: number, preserveFeatures = true): RgbaImage {
  if (src.width === tw && src.height === th) return src;
  const shrinking = tw < src.width || th < src.height;
  const out = shrinking ? resizeNearestPreserveFeatures(src, tw, th, preserveFeatures) : resizeNearest(src, tw, th);
  return shrinking ? tightenPalette(out) : out;
}

function tightenPaletteRows(img: RgbaImage, y0: number, y1: number): void {
  if (y1 <= y0) return;
  const h = y1 - y0;
  const crop: RgbaImage = { width: img.width, height: h, data: img.data.subarray(y0 * img.width * 4, y1 * img.width * 4) };
  const tight = tightenPalette({ width: crop.width, height: crop.height, data: new Uint8Array(crop.data) });
  img.data.set(tight.data, y0 * img.width * 4);
}

/**
 * 16×32 packing sprite: keep feature-preserving shrink on the head only.
 * Body and limbs use majority-color shrink (no high-contrast speckle promote),
 * then similar shades are snapped within each region. Not area-mean.
 */
export function resizeCharacterSprite(src: RgbaImage, tw: number, th: number): RgbaImage {
  if (src.width === tw && src.height === th) return src;
  const shrinking = tw < src.width || th < src.height;
  if (!shrinking) return resizeNearest(src, tw, th);
  const headH = Math.max(1, Math.round((th * 8) / 32));
  const data = new Uint8Array(tw * th * 4);
  const writeBand = (y0: number, y1: number, preserve: boolean) => {
    const full = resizeNearestPreserveFeatures(src, tw, th, preserve);
    data.set(full.data.subarray(y0 * tw * 4, y1 * tw * 4), y0 * tw * 4);
  };
  writeBand(0, Math.min(headH, th), true);
  if (headH < th) writeBand(headH, th, false);
  const out: RgbaImage = { width: tw, height: th, data };
  tightenPaletteRows(out, 0, Math.min(headH, th));
  if (headH < th) tightenPaletteRows(out, headH, th);
  return out;
}

/**
 * Merge spatially isolated pixels into the neighbouring majority color.
 * Connected runs (including 1-pixel-wide stripes) are kept. No area-mean.
 */
export function consolidateIsolatedPixels(img: RgbaImage, x: number, y: number, w: number, h: number, passes = 3): void {
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  const x1 = Math.min(img.width, x + w);
  const y1 = Math.min(img.height, y + h);
  const dirs8: Array<[number, number]> = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
  for (let pass = 0; pass < passes; pass++) {
    type Rep = { i: number; r: number; g: number; b: number; a: number };
    const reps: Rep[] = [];
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        const i = at(img, xx, yy);
        const a = img.data[i + 3];
        if (a < 16) continue;
        const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
        let same = 0;
        const counts = new Map<number, { n: number; r: number; g: number; b: number; a: number }>();
        for (const [dx, dy] of dirs8) {
          const nx = xx + dx, ny = yy + dy;
          if (nx < x0 || nx >= x1 || ny < y0 || ny >= y1) continue;
          const ni = at(img, nx, ny);
          if (img.data[ni + 3] < 16) continue;
          const nr = img.data[ni], ng = img.data[ni + 1], nb = img.data[ni + 2];
          if (Math.abs(dx) + Math.abs(dy) === 1 && nr === r && ng === g && nb === b) same++;
          const key = rgbaKey(nr, ng, nb);
          const prev = counts.get(key);
          if (prev) prev.n++;
          else counts.set(key, { n: 1, r: nr, g: ng, b: nb, a: img.data[ni + 3] });
        }
        if (same > 0 || counts.size === 0) continue;
        let best: { n: number; r: number; g: number; b: number; a: number } | null = null;
        for (const entry of counts.values()) {
          if (!best || entry.n > best.n) best = entry;
        }
        if (!best || (best.r === r && best.g === g && best.b === b)) continue;
        reps.push({ i, r: best.r, g: best.g, b: best.b, a: best.a });
      }
    }
    if (!reps.length) break;
    for (const rep of reps) {
      img.data[rep.i] = rep.r;
      img.data[rep.i + 1] = rep.g;
      img.data[rep.i + 2] = rep.b;
      img.data[rep.i + 3] = rep.a;
    }
  }
}

export function countIsolatedPixels(img: RgbaImage, x: number, y: number, w: number, h: number): number {
  let n = 0;
  const x1 = x + w;
  const y1 = y + h;
  for (let yy = y; yy < y1; yy++) {
    for (let xx = x; xx < x1; xx++) {
      const i = at(img, xx, yy);
      if (img.data[i + 3] < 16) continue;
      const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
      let same = 0;
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
        const nx = xx + dx, ny = yy + dy;
        if (nx < x || nx >= x1 || ny < y || ny >= y1) continue;
        const ni = at(img, nx, ny);
        if (img.data[ni + 3] >= 16 && img.data[ni] === r && img.data[ni + 1] === g && img.data[ni + 2] === b) same++;
      }
      if (same === 0) n++;
    }
  }
  return n;
}

function placeBustInSprite(src: RgbaImage, boxW: number, boxH: number): RgbaImage {
  // Fit the bust to the box width and park it at the top so the face lands on
  // the head island. Extending the last row downward fills the legs; a uniform
  // stretch would paint the face onto the torso.
  const scale = boxW / Math.max(1, src.width);
  const th = Math.max(1, Math.min(boxH, Math.round(src.height * scale)));
  const fitted = (boxW === 16 && boxH === 32) ? resizeCharacterSprite(src, boxW, th) : resizeSprite(src, boxW, th);
  const data = new Uint8Array(boxW * boxH * 4);
  for (let y = 0; y < th; y++) {
    data.set(fitted.data.subarray(y * boxW * 4, (y + 1) * boxW * 4), y * boxW * 4);
  }
  if (th < boxH) {
    const last = fitted.data.subarray((th - 1) * boxW * 4, th * boxW * 4);
    for (let y = th; y < boxH; y++) data.set(last, y * boxW * 4);
  }
  return { width: boxW, height: boxH, data };
}

function placeInBox(src: RgbaImage, boxW: number, boxH: number, alignBottom: boolean): RgbaImage {
  const aspectSrc = src.height / Math.max(1, src.width);
  const aspectBox = boxH / Math.max(1, boxW);
  // Close to 16:32: stretch to fill so empty rows do not shift the head/torso/leg slices.
  // A slightly squat crop (e.g. 16×28 after trimming) must still stretch; 8% was too tight
  // and left a transparent head band, packing the face onto the torso.
  const rel = (aspectSrc - aspectBox) / aspectBox;
  if (Math.abs(rel) < 0.25) {
    return (boxW === 16 && boxH === 32) ? resizeCharacterSprite(src, boxW, boxH) : resizeSprite(src, boxW, boxH);
  }
  // A bust / close-up (aspect well below 16:32): do not letterbox (empty head)
  // and do not stretch the face onto the torso.
  if (rel <= -0.25) {
    return placeBustInSprite(src, boxW, boxH);
  }
  const scale = Math.min(boxW / src.width, boxH / src.height);
  const tw = Math.max(1, Math.round(src.width * scale));
  const th = Math.max(1, Math.round(src.height * scale));
  const fitted = resizeSprite(src, tw, th);
  const data = new Uint8Array(boxW * boxH * 4);
  const ox = Math.floor((boxW - tw) / 2);
  const oy = alignBottom ? boxH - th : Math.floor((boxH - th) / 2);
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const si = (y * tw + x) * 4;
      const di = ((y + oy) * boxW + (x + ox)) * 4;
      data[di] = fitted.data[si];
      data[di + 1] = fitted.data[si + 1];
      data[di + 2] = fitted.data[si + 2];
      data[di + 3] = fitted.data[si + 3];
    }
  }
  return { width: boxW, height: boxH, data };
}

function clearBackground(src: RgbaImage, bg: BgInfo, mask?: Uint8Array | null): RgbaImage {
  if (bg.mode === "none" || bg.mode === "dark") return src;
  if (bg.mode === "color" && !mask) return src;
  const out: RgbaImage = { width: src.width, height: src.height, data: new Uint8Array(src.data) };
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      if (isForeground(src, x, y, bg, mask)) continue;
      const i = at(out, x, y);
      out.data[i] = 0;
      out.data[i + 1] = 0;
      out.data[i + 2] = 0;
      out.data[i + 3] = 0;
    }
  }
  return out;
}

export function isSkinTone(r: number, g: number, b: number, a: number): boolean {
  if (a < 16) return false;
  if (r < 90 || g < 50 || b < 30) return false;
  if (r < g * 0.95 || r < b) return false;
  if (g < b - 10) return false;
  const y = luma(r, g, b);
  if (y < 70 || y > 250) return false;
  const maxc = Math.max(r, g, b);
  const minc = Math.min(r, g, b);
  const sat = maxc === 0 ? 0 : (maxc - minc) / maxc;
  // Vivid hat/clothing red (e.g. 200,56,48) is not skin; light skin
  // (250,184,166) / (254,233,220) and medium/dark tan still pass.
  if (sat > 0.62) return false;
  if (g < r * 0.55) return false;
  // Dark, fairly saturated red-browns (hat mid-tones like 127,72,54) are not
  // the face; lit tan and light skin keep a higher green ratio or luma.
  if (y < 150 && sat > 0.50 && g < r * 0.62) return false;
  if (maxc - minc < 10) return false;
  return true;
}

/** Topmost compact skin-tone band in the middle columns — the face, not the hands. */
function findFaceBand(img: RgbaImage): { x0: number; y0: number; x1: number; y1: number } | null {
  const midX0 = Math.floor(img.width * 0.25);
  const midX1 = Math.max(midX0 + 1, Math.ceil(img.width * 0.75));
  const rowCounts = new Int32Array(img.height);
  const rowX0 = new Int32Array(img.height);
  const rowX1 = new Int32Array(img.height);
  for (let y = 0; y < img.height; y++) {
    rowX0[y] = img.width;
    rowX1[y] = -1;
  }
  for (let y = 0; y < img.height; y++) {
    for (let x = midX0; x < midX1; x++) {
      const i = at(img, x, y);
      if (!isSkinTone(img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3])) continue;
      rowCounts[y]++;
      if (x < rowX0[y]) rowX0[y] = x;
      if (x > rowX1[y]) rowX1[y] = x;
    }
  }
  const minCount = Math.max(2, Math.round((midX1 - midX0) * 0.08));
  let best: { x0: number; y0: number; x1: number; y1: number; len: number } | null = null;
  let y = 0;
  while (y < img.height) {
    if (rowCounts[y] < minCount) {
      y++;
      continue;
    }
    let y1 = y;
    let x0 = rowX0[y];
    let x1 = rowX1[y];
    while (y1 + 1 < img.height && rowCounts[y1 + 1] >= minCount) {
      y1++;
      if (rowX0[y1] < x0) x0 = rowX0[y1];
      if (rowX1[y1] > x1) x1 = rowX1[y1];
    }
    const len = y1 - y + 1;
    // Prefer the topmost run that is at least two rows (a face, not a single speck).
    if (len >= 2 && (best === null || y < best.y0)) best = { x0, y0: y, x1, y1, len };
    y = y1 + 1;
  }
  return best ? { x0: best.x0, y0: best.y0, x1: best.x1, y1: best.y1 } : null;
}

function definiteForegroundBounds(img: RgbaImage, bg: BgInfo): { x0: number; y0: number; x1: number; y1: number; count: number } | null {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1, count = 0;
  const hasColor = bg.mode === "dark" || bg.mode === "color";
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const i = at(img, x, y);
      if (img.data[i + 3] < 16) continue;
      if (hasColor && colorDist3(img.data[i], img.data[i + 1], img.data[i + 2], bg.r, bg.g, bg.b) <= COLOR_BG_TOLERANCE) {
        continue;
      }
      count++;
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  }
  if (count < 16 || x1 < x0 || y1 < y0) return null;
  return { x0, y0, x1, y1, count };
}

function clampBox(x0: number, y0: number, x1: number, y1: number, w: number, h: number): { x0: number; y0: number; x1: number; y1: number } {
  x0 = Math.max(0, Math.min(w - 1, Math.round(x0)));
  y0 = Math.max(0, Math.min(h - 1, Math.round(y0)));
  x1 = Math.max(x0, Math.min(w - 1, Math.round(x1)));
  y1 = Math.max(y0, Math.min(h - 1, Math.round(y1)));
  return { x0, y0, x1, y1 };
}

/** Estimate a 16:32 character window from a visible face, keeping dark clothes and hats inside the crop. */
function characterBoxFromFace(img: RgbaImage, face: { x0: number; y0: number; x1: number; y1: number }): { x0: number; y0: number; x1: number; y1: number } {
  const faceH = Math.max(1, face.y1 - face.y0 + 1);
  const faceW = Math.max(1, face.x1 - face.x0 + 1);
  // Face sits in the lower part of the 8-row head; leave room above for a fedora/crown.
  const hatPad = Math.max(Math.round(faceH * 0.9), Math.round(img.height * 0.03));
  const headTop = face.y0 - hatPad;
  const chin = face.y1 + 1;
  const headH = Math.max(faceH + hatPad, chin - headTop);
  const charH = headH * 4;
  const charW = Math.max(faceW * 2, Math.round(charH / 2));
  const cx = (face.x0 + face.x1 + 1) / 2;
  let x0 = cx - charW / 2;
  let x1 = x0 + charW - 1;
  let y0 = headTop;
  let y1 = y0 + charH - 1;
  if (y1 >= img.height) {
    y1 = img.height - 1;
    y0 = Math.max(0, y1 - charH + 1);
  }
  if (y0 < 0) {
    y0 = 0;
    y1 = Math.min(img.height - 1, y0 + charH - 1);
  }
  return clampBox(x0, y0, x1, y1, img.width, img.height);
}

function maybeSplitHat(cropped: RgbaImage): FrontSprite {
  const bw = cropped.width, bh = cropped.height;
  const aspect = bh / Math.max(1, bw);
  // Arms-out figure is ~16:32 (aspect 2). A hat adds height but keeps similar width.
  // Do not treat a narrow no-arms figure (aspect ~4) as "hat + body".
  if (aspect >= 2.18 && aspect <= 2.85) {
    const bodyH = Math.max(1, Math.round(bw * 2));
    const extra = bh - bodyH;
    if (extra >= Math.max(2, Math.round(bodyH * 0.06))) {
      const hatH = Math.min(extra, Math.max(1, bh - bodyH));
      const hat = cropRect(cropped, 0, 0, bw, hatH);
      const body = cropRect(cropped, 0, hatH, bw, bh - hatH);
      return {
        sprite: placeInBox(body, 16, 32, true),
        hat: placeInBox(hat, 16, Math.max(4, Math.min(8, Math.round((hatH / bodyH) * 32))), false),
      };
    }
  }
  return { sprite: placeInBox(cropped, 16, 32, true), hat: null };
}

function opaqueInRect(img: RgbaImage, x: number, y: number, w: number, h: number): number {
  let n = 0;
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      if (xx < 0 || yy < 0 || xx >= img.width || yy >= img.height) continue;
      if (img.data[(yy * img.width + xx) * 4 + 3] > 16) n++;
    }
  }
  return n;
}

/** If packing left a hollow head and a face on the chest, trim empty rows and stretch into the 16×32 grid. */
function realignSprite(sprite: RgbaImage): RgbaImage {
  if (sprite.width !== 16 || sprite.height !== 32) return sprite;
  const headOpaque = opaqueInRect(sprite, 4, 0, 8, 8);
  const face = findFaceBand(sprite);
  const faceOnTorso = !!(face && face.y0 >= 8);
  if (headOpaque >= 32 && !faceOnTorso) return sprite;
  const dens = densityBounds(sprite);
  if (!dens) return sprite;
  const trimmed = cropRect(sprite, dens.x0, dens.y0, dens.x1 - dens.x0 + 1, dens.y1 - dens.y0 + 1);
  // Place the trimmed bust in the top of the 16×32 grid; do not letterbox or
  // uniformly stretch (both left the face on the torso).
  return placeBustInSprite(trimmed, 16, 32);
}

function tightCrop(work: RgbaImage, x0: number, y0: number, x1: number, y1: number): RgbaImage {
  const pad = Math.max(1, Math.round(Math.max(x1 - x0, y1 - y0) * 0.015));
  const cx0 = Math.max(0, x0 - pad);
  const cy0 = Math.max(0, y0 - pad);
  const cx1 = Math.min(work.width - 1, x1 + pad);
  const cy1 = Math.min(work.height - 1, y1 + pad);
  let cropped = cropRect(work, cx0, cy0, cx1 - cx0 + 1, cy1 - cy0 + 1);
  const dens = densityBounds(cropped);
  if (dens && (dens.y0 > 0 || dens.x0 > 0 || dens.y1 < cropped.height - 1 || dens.x1 < cropped.width - 1)) {
    cropped = cropRect(cropped, dens.x0, dens.y0, dens.x1 - dens.x0 + 1, dens.y1 - dens.y0 + 1);
  }
  return cropped;
}

export interface FrontSprite {
  sprite: RgbaImage;
  hat: RgbaImage | null;
}

/** Tight-crop a front-view character and fit it to the 16×32 Minecraft sprite grid. */
export function extractFrontSprite(src: RgbaImage): FrontSprite {
  const bg = detectBackground(src);
  let cropped: RgbaImage | null = null;

  if (bg.mode === "alpha" || bg.mode === "color") {
    const mask = bg.mode === "color" ? floodBackgroundMask(src, bg) : null;
    const work = clearBackground(src, bg, mask);
    const bounds =
      foregroundBounds(work, { mode: "alpha", r: 0, g: 0, b: 0 }) ??
      foregroundBounds(src, bg, mask);
    if (bounds) cropped = tightCrop(work, bounds.x0, bounds.y0, bounds.x1, bounds.y1);
  }

  if (!cropped) {
    // Dark or inconsistent ground: do not chroma-key black clothes. Keep dark
    // pixels inside a character window. Prefer the distinctly non-ground
    // silhouette when it already looks like a full figure; only extrapolate
    // from a visible face when most of the outfit matched the ground and vanished
    // from the definite-foreground box (black fedora/jacket/jeans on black).
    const face = findFaceBand(src);
    const definite = definiteForegroundBounds(src, bg);
    const faceH = face ? face.y1 - face.y0 + 1 : 0;
    const defH = definite ? definite.y1 - definite.y0 + 1 : 0;
    const incomplete = !!(face && (!definite || defH < faceH * 6));
    if (incomplete && face) {
      const box = characterBoxFromFace(src, face);
      cropped = cropRect(src, box.x0, box.y0, box.x1 - box.x0 + 1, box.y1 - box.y0 + 1);
    } else if (definite) {
      const padX = Math.max(2, Math.round((definite.x1 - definite.x0) * 0.12));
      const padTop = Math.max(2, Math.round((definite.y1 - definite.y0) * 0.22));
      const padBot = Math.max(2, Math.round((definite.y1 - definite.y0) * 0.08));
      const box = clampBox(
        definite.x0 - padX,
        definite.y0 - padTop,
        definite.x1 + padX,
        definite.y1 + padBot,
        src.width,
        src.height,
      );
      cropped = cropRect(src, box.x0, box.y0, box.x1 - box.x0 + 1, box.y1 - box.y0 + 1);
    } else if (face) {
      const box = characterBoxFromFace(src, face);
      cropped = cropRect(src, box.x0, box.y0, box.x1 - box.x0 + 1, box.y1 - box.y0 + 1);
    } else {
      cropped = src;
    }
  }

  const extracted = maybeSplitHat(cropped);
  extracted.sprite = realignSprite(extracted.sprite);
  return extracted;
}

/**
 * Max overlay-front / side / back rows used as a 3D brim. Stretching the hat
 * strip into a full 8×8 overlay front paints an opaque mask over the inner
 * face (eyes, sunglasses, beard) in Minecraft's composite.
 */
const HAT_OVERLAY_BRIM_ROWS = 2;

function isSkinTonePixel(r: number, g: number, b: number, a: number): boolean {
  return a >= 16 && r > 120 && g > 80 && b > 50 && r > g && g > b - 5;
}

/**
 * True when the inner head-front pixel must stay visible in the 3D composite.
 * Row 0–1 may be fedora/brim; skin there is still a feature. Rows 2–7 hold
 * eyes, glasses, nose, mouth, and beard — including dark pixels.
 */
function isInnerFacialFeature(out: RgbaImage, x: number, y: number): boolean {
  const i = at(out, 8 + x, 8 + y);
  const r = out.data[i], g = out.data[i + 1], b = out.data[i + 2], a = out.data[i + 3];
  if (a < 16) return false;
  if (isSkinTonePixel(r, g, b, a)) return true;
  return y >= 2;
}

/**
 * Clear head-overlay front pixels that would occlude inner facial features.
 * Does not touch the inner head, overlay top/bottom, or dark clothing islands.
 */
export function clearHatOverlayOverInnerFace(out: RgbaImage): void {
  if (out.width !== 64 || out.height !== 64) return;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      if (!isInnerFacialFeature(out, x, y)) continue;
      const oi = at(out, 40 + x, 8 + y);
      out.data[oi + 3] = 0;
    }
  }
}

export function paintHatOverlay(out: RgbaImage, hat: RgbaImage): void {
  // Crown stays on overlay top only. An opaque overlay bottom paints a thin
  // plate under the chin in Minecraft's 3D hat cube; leave [48,0,8,8] clear.
  // A short brim may still use the upper overlay front/sides/back.
  const midX = Math.max(0, Math.floor((hat.width - 8) / 2));
  const strip = cropRect(hat, midX, 0, Math.min(8, hat.width), hat.height);
  const brimRows = Math.min(HAT_OVERLAY_BRIM_ROWS, Math.max(1, strip.height));
  const scaledH = Math.max(brimRows, Math.min(8, strip.height));
  const scaled = resizeSprite(strip, 8, scaledH);
  const [tr, tg, tb] = averageRow(scaled, 0, 0, 8);
  fillRectColor(out, 40, 0, 8, 8, tr, tg, tb);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      out.data[at(out, 48 + x, y) + 3] = 0;
    }
  }
  const srcY = Math.max(0, scaled.height - brimRows);
  copyRect(scaled, 40, 8, 0, srcY, 8, brimRows, out);
  shadeRect(scaled, out, 56, 8, 0, srcY, 8, brimRows, 0.72, true);
  edgeColumn(scaled, out, 32, 8, 0, srcY, 8, brimRows, 0.85);
  edgeColumn(scaled, out, 48, 8, 7, srcY, 8, brimRows, 0.85);
  clearHatOverlayOverInnerFace(out);
}

function templateMae(img: RgbaImage, needle: Rect, hayX: number, hayY: number): number {
  const [nx, ny, nw, nh] = needle;
  let sum = 0, n = 0;
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      const ia = at(img, nx + x, ny + y);
      const ib = at(img, hayX + x, hayY + y);
      const aa = img.data[ia + 3], ba = img.data[ib + 3];
      if (aa < 16 && ba < 16) continue;
      sum += Math.abs(img.data[ia] - img.data[ib]) + Math.abs(img.data[ia + 1] - img.data[ib + 1]) + Math.abs(img.data[ia + 2] - img.data[ib + 2]);
      n++;
    }
  }
  return n ? sum / (n * 3) : 999;
}

/** True when the torso front contains a near-copy of the head front (second face). */
export function secondFaceOnTorso(img: RgbaImage): boolean {
  if (img.width !== 64 || img.height !== 64) return false;
  const needle: Rect = [8, 8, 8, 8];
  let best = 999;
  for (let y = 20; y <= 24; y++) {
    best = Math.min(best, templateMae(img, needle, 20, y));
  }
  return best < 22;
}

export function looksLikeOfficialUv(img: RgbaImage, model: SkinModel): boolean {
  if (!(img.width === img.height && img.width % 64 === 0 && img.width >= 64)) return false;
  const sample = downscaleTo64(img);
  if (uvLayoutScore(sample, model) < UV_ACCEPT_THRESHOLD) return false;
  const unused = varianceAndOpaque(sample, unusedRects(model), 1);
  const unusedFill = unused.opaque / Math.max(1, unused.pixels);
  if (unusedFill > 0.3) {
    // Opaque unused is allowed only when it is a backdrop (not portrait/scene)
    // and the official used islands still hold character paint.
    if (!unusedLooksLikeBackdrop(sample, model) || !coreIslandsHaveContent(sample, model)) return false;
  }
  const armW = model === "slim" ? 3 : 4;
  const core: Rect[] = [
    [8, 8, 8, 8],
    [20, 20, 8, 12],
    [4, 20, 4, 12],
    [44, 20, armW, 12],
    [20, 52, 4, 12],
    [36, 52, armW, 12],
  ];
  for (const rect of core) {
    const v = varianceAndOpaque(sample, [rect], 1);
    if (v.opaque < Math.ceil(rect[2] * rect[3] * 0.5)) return false;
  }
  if (secondFaceOnTorso(sample)) return false;
  return true;
}


type Rgb = [number, number, number];

function shadeRgb(color: Rgb, factor: number): Rgb {
  return [
    Math.max(0, Math.min(255, Math.round(color[0] * factor))),
    Math.max(0, Math.min(255, Math.round(color[1] * factor))),
    Math.max(0, Math.min(255, Math.round(color[2] * factor))),
  ];
}

function averageRgb(list: Rgb[]): Rgb | null {
  if (!list.length) return null;
  let r = 0, g = 0, b = 0;
  for (const c of list) {
    r += c[0];
    g += c[1];
    b += c[2];
  }
  const n = list.length;
  return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
}

type HeadPalette = {
  skin: Rgb | null;
  hairHatRow: Array<Rgb | null>;
  skinRow: Array<Rgb | null>;
  firstFaceRow: number;
};

/**
 * Split the 8×8 front head into hair/hat vs skin, and ignore inner eyes / mouth
 * so the back and sides are not painted from facial features.
 */
export function analyzeHeadSprite(src: RgbaImage, sx: number, sy: number): HeadPalette {
  const skins: Rgb[] = [];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const i = at(src, Math.min(src.width - 1, Math.max(0, sx + x)), Math.min(src.height - 1, Math.max(0, sy + y)));
      if (isSkinTone(src.data[i], src.data[i + 1], src.data[i + 2], src.data[i + 3])) {
        skins.push([src.data[i], src.data[i + 1], src.data[i + 2]]);
      }
    }
  }
  const skin = averageRgb(skins);
  const hairHatRow: Array<Rgb | null> = [];
  const skinRow: Array<Rgb | null> = [];
  let firstFaceRow = 8;
  for (let y = 0; y < 8; y++) {
    const skinPx: Rgb[] = [];
    const others: { x: number; rgb: Rgb }[] = [];
    for (let x = 0; x < 8; x++) {
      const i = at(src, Math.min(src.width - 1, Math.max(0, sx + x)), Math.min(src.height - 1, Math.max(0, sy + y)));
      const r = src.data[i], g = src.data[i + 1], b = src.data[i + 2], a = src.data[i + 3];
      if (a < 16) continue;
      if (isSkinTone(r, g, b, a)) {
        skinPx.push([r, g, b]);
        continue;
      }
      others.push({ x, rgb: [r, g, b] });
    }
    // One or two skin-tone holes in bangs are not the start of the face.
    const faceRow = skinPx.length >= 3 && skinPx.length >= others.length;
    if (faceRow && firstFaceRow === 8) firstFaceRow = y;
    if (firstFaceRow === 8 && y >= 5 && skinPx.length >= 1) firstFaceRow = y;
    const hair: Rgb[] = [];
    let innerHair = 0;
    for (const o of others) {
      const inner = o.x >= 1 && o.x <= 6;
      const dark = luma(o.rgb[0], o.rgb[1], o.rgb[2]) < 70;
      const farFromSkin = skin ? colorDist3(o.rgb[0], o.rgb[1], o.rgb[2], skin[0], skin[1], skin[2]) > 55 : false;
      const feature = faceRow && inner && (dark || farFromSkin);
      if (!feature) {
        hair.push(o.rgb);
        if (inner) innerHair++;
      }
    }
    // Face-row temples / jaw corners alone are not the back of the head.
    hairHatRow.push(faceRow && innerHair === 0 ? null : averageRgb(hair));
    const cheek = skin && skinPx.length
      ? skinPx.filter((c) => colorDist3(c[0], c[1], c[2], skin[0], skin[1], skin[2]) <= 55)
      : skinPx;
    skinRow.push(averageRgb(cheek.length ? cheek : skinPx));
  }
  return { skin, hairHatRow, skinRow, firstFaceRow };
}

/** Head back: hair and/or hat from the front, darkened. Never a flipped face. */
function paintHeadBack(src: RgbaImage, dest: RgbaImage, head: { sx: number; sy: number }): void {
  const pal = analyzeHeadSprite(src, head.sx, head.sy);
  let lastHair: Rgb | null = null;
  for (let y = 0; y < 8; y++) {
    if (pal.hairHatRow[y]) {
      lastHair = pal.hairHatRow[y];
      break;
    }
  }
  for (let y = 0; y < 8; y++) {
    if (pal.hairHatRow[y]) lastHair = pal.hairHatRow[y];
    // Prefer hair/hat on every back row so eyes/mouth never appear. If a lower
    // row has no hair, extend the last hair/hat color; only use skin when the
    // sprite has no hair or hat at all (a bald head).
    const color = pal.hairHatRow[y] ?? lastHair ?? pal.skinRow[y] ?? pal.skin;
    if (!color) continue;
    const [r, g, b] = shadeRgb(color, 0.72);
    fillRectColor(dest, 24, 8 + y, 8, 1, r, g, b);
  }
}

/**
 * Head sides: hair/hat above the face, cheek skin on face rows.
 * Do not stretch an edge column that contains an eye or mouth.
 */
function paintHeadSides(src: RgbaImage, dest: RgbaImage, head: { sx: number; sy: number }): void {
  const pal = analyzeHeadSprite(src, head.sx, head.sy);
  let lastHair: Rgb | null = null;
  for (let y = 0; y < 8; y++) {
    if (pal.hairHatRow[y]) {
      lastHair = pal.hairHatRow[y];
      break;
    }
  }
  for (let y = 0; y < 8; y++) {
    if (pal.hairHatRow[y]) lastHair = pal.hairHatRow[y];
    const color =
      y < pal.firstFaceRow
        ? (pal.hairHatRow[y] ?? lastHair ?? pal.skin)
        : (pal.skinRow[y] ?? pal.skin ?? lastHair);
    if (!color) continue;
    const [r, g, b] = shadeRgb(color, 0.85);
    fillRectColor(dest, 0, 8 + y, 8, 1, r, g, b);
    fillRectColor(dest, 16, 8 + y, 8, 1, r, g, b);
  }
}

/** Pack a front-facing picture onto Classic/Slim UV islands. Not a whole-image stretch. */
export function packFrontViewToSkin(src: RgbaImage, model: SkinModel): RgbaImage {
  const extracted = extractFrontSprite(src);
  const sprite: RgbaImage = {
    width: extracted.sprite.width,
    height: extracted.sprite.height,
    data: new Uint8Array(extracted.sprite.data),
  };
  // Head (rows 0–7) stays feature-preserved. Body and limbs consolidate
  // isolated speckles into neighbour-majority colors before fronts and
  // backs are painted, so the back is inferred from the cleaned garment
  // rather than a darkened flip of the noisy front.
  if (sprite.height >= 32) consolidateIsolatedPixels(sprite, 0, 8, sprite.width, sprite.height - 8);
  const out = transparent64();
  const armW = model === "slim" ? 3 : 4;
  // 16x32 front sprite slices (Minecraft character proportions).
  const head = { sx: 4, sy: 0, w: 8, h: 8 };
  const body = { sx: 4, sy: 8, w: 8, h: 12 };
  const rArm = { sx: 4 - armW, sy: 8, w: armW, h: 12 };
  const lArm = { sx: 12, sy: 8, w: armW, h: 12 };
  const rLeg = { sx: 4, sy: 20, w: 4, h: 12 };
  const lLeg = { sx: 8, sy: 20, w: 4, h: 12 };

  // Head
  copyRect(sprite, 8, 8, head.sx, head.sy, 8, 8, out); // front
  paintHeadBack(sprite, out, head);
  paintHeadSides(sprite, out, head);
  const [tr, tg, tb] = averageRow(sprite, head.sx, head.sy, 8);
  const [br, bg, bb] = averageRow(sprite, head.sx, head.sy + 7, 8);
  fillRectColor(out, 8, 0, 8, 8, Math.min(255, tr + 12), Math.min(255, tg + 12), Math.min(255, tb + 12));
  fillRectColor(out, 16, 0, 8, 8, Math.max(0, br - 20), Math.max(0, bg - 20), Math.max(0, bb - 20));

  // Body
  copyRect(sprite, 20, 20, body.sx, body.sy, 8, 12, out);
  shadeRect(sprite, out, 32, 20, body.sx, body.sy, 8, 12, 0.75, true);
  edgeColumn(sprite, out, 16, 20, body.sx, body.sy, 4, 12, 0.88);
  edgeColumn(sprite, out, 28, 20, body.sx + 7, body.sy, 4, 12, 0.88);
  const [btr, btg, btb] = averageRow(sprite, body.sx, body.sy, 8);
  const [bbr, bbg, bbb] = averageRow(sprite, body.sx, body.sy + 11, 8);
  fillRectColor(out, 20, 16, 8, 4, btr, btg, btb);
  fillRectColor(out, 28, 16, 8, 4, Math.max(0, bbr - 16), Math.max(0, bbg - 16), Math.max(0, bbb - 16));

  // Arms
  const rArmDestFrontX = 44;
  const lArmDestFrontX = 36;
  const rArmBackX = model === "slim" ? 51 : 52;
  const lArmBackX = model === "slim" ? 43 : 44;
  const rArmLeftX = model === "slim" ? 47 : 48;
  const lArmLeftX = model === "slim" ? 39 : 40;
  copyRect(sprite, rArmDestFrontX, 20, rArm.sx, rArm.sy, armW, 12, out);
  shadeRect(sprite, out, rArmBackX, 20, rArm.sx, rArm.sy, armW, 12, 0.75, true);
  edgeColumn(sprite, out, 40, 20, rArm.sx, rArm.sy, 4, 12, 0.88);
  edgeColumn(sprite, out, rArmLeftX, 20, rArm.sx + armW - 1, rArm.sy, 4, 12, 0.88);
  const [atr, atg, atb] = averageRow(sprite, rArm.sx, rArm.sy, armW);
  const [abr, abg, abb] = averageRow(sprite, rArm.sx, rArm.sy + 11, armW);
  fillRectColor(out, 44, 16, armW, 4, atr, atg, atb);
  fillRectColor(out, model === "slim" ? 47 : 48, 16, armW, 4, Math.max(0, abr - 16), Math.max(0, abg - 16), Math.max(0, abb - 16));

  copyRect(sprite, lArmDestFrontX, 52, lArm.sx, lArm.sy, armW, 12, out);
  shadeRect(sprite, out, lArmBackX, 52, lArm.sx, lArm.sy, armW, 12, 0.75, true);
  edgeColumn(sprite, out, 32, 52, lArm.sx, lArm.sy, 4, 12, 0.88);
  edgeColumn(sprite, out, lArmLeftX, 52, lArm.sx + armW - 1, lArm.sy, 4, 12, 0.88);
  const [ltr, ltg, ltb] = averageRow(sprite, lArm.sx, lArm.sy, armW);
  const [lbr, lbg, lbb] = averageRow(sprite, lArm.sx, lArm.sy + 11, armW);
  fillRectColor(out, 36, 48, armW, 4, ltr, ltg, ltb);
  fillRectColor(out, model === "slim" ? 39 : 40, 48, armW, 4, Math.max(0, lbr - 16), Math.max(0, lbg - 16), Math.max(0, lbb - 16));

  // Legs
  copyRect(sprite, 4, 20, rLeg.sx, rLeg.sy, 4, 12, out);
  shadeRect(sprite, out, 12, 20, rLeg.sx, rLeg.sy, 4, 12, 0.75, true);
  edgeColumn(sprite, out, 0, 20, rLeg.sx, rLeg.sy, 4, 12, 0.88);
  edgeColumn(sprite, out, 8, 20, rLeg.sx + 3, rLeg.sy, 4, 12, 0.88);
  const [rtr, rtg, rtb] = averageRow(sprite, rLeg.sx, rLeg.sy, 4);
  const [rbr, rbg, rbb] = averageRow(sprite, rLeg.sx, rLeg.sy + 11, 4);
  fillRectColor(out, 4, 16, 4, 4, rtr, rtg, rtb);
  fillRectColor(out, 8, 16, 4, 4, Math.max(0, rbr - 16), Math.max(0, rbg - 16), Math.max(0, rbb - 16));

  copyRect(sprite, 20, 52, lLeg.sx, lLeg.sy, 4, 12, out);
  shadeRect(sprite, out, 28, 52, lLeg.sx, lLeg.sy, 4, 12, 0.75, true);
  edgeColumn(sprite, out, 16, 52, lLeg.sx, lLeg.sy, 4, 12, 0.88);
  edgeColumn(sprite, out, 24, 52, lLeg.sx + 3, lLeg.sy, 4, 12, 0.88);
  const [lltr, lltg, lltb] = averageRow(sprite, lLeg.sx, lLeg.sy, 4);
  const [llbr, llbg, llbb] = averageRow(sprite, lLeg.sx, lLeg.sy + 11, 4);
  fillRectColor(out, 20, 48, 4, 4, lltr, lltg, lltb);
  fillRectColor(out, 24, 48, 4, 4, Math.max(0, llbr - 16), Math.max(0, llbg - 16), Math.max(0, llbb - 16));

  if (extracted.hat) paintHatOverlay(out, extracted.hat);
  return out;
}

function downscaleTo64(img: RgbaImage): RgbaImage {
  if (img.width === 64 && img.height === 64) return img;
  if (img.width === img.height && img.width % 64 === 0) return resizeNearest(img, 64, 64);
  // Not a multiple of 64: still nearest-neighbor to 64, caller decides if it is a UV.
  return resizeNearest(img, 64, 64);
}

export type WearableComponentScores = {
  head_opaque: number;
  head_variance: number;
  body_opaque: number;
  body_variance: number;
  leg_opaque: number;
  leg_variance: number;
  arm_opaque: number;
  arm_variance: number;
  wearable: boolean;
};

export function wearableComponentScores(img: RgbaImage, model: SkinModel): WearableComponentScores {
  const head = varianceAndOpaque(img, [[8, 8, 8, 8]], 1);
  const body = varianceAndOpaque(img, [[20, 20, 8, 12]], 1);
  const leg = varianceAndOpaque(img, [[4, 20, 4, 12]], 1);
  const arm = varianceAndOpaque(img, [[44, 20, model === "slim" ? 3 : 4, 12]], 1);
  const wearable =
    img.width === 64 &&
    img.height === 64 &&
    head.opaque >= 8 &&
    body.opaque >= 16 &&
    leg.opaque >= 8 &&
    arm.opaque >= 6 &&
    head.variance + body.variance >= 20;
  return {
    head_opaque: head.opaque,
    head_variance: head.variance,
    body_opaque: body.opaque,
    body_variance: body.variance,
    leg_opaque: leg.opaque,
    leg_variance: leg.variance,
    arm_opaque: arm.opaque,
    arm_variance: arm.variance,
    wearable,
  };
}

export function skinLooksWearable(img: RgbaImage, model: SkinModel): boolean {
  return wearableComponentScores(img, model).wearable;
}

export type PackingDiagnostics = {
  generated_width: number;
  generated_height: number;
  uv_score: number;
  looksLikeOfficialUv: boolean;
  preferPack: boolean;
  extractFrontSprite: { sprite_width: number; sprite_height: number; has_hat: boolean };
  packed_wearable: WearableComponentScores;
};

export const PACKING_FAILURE_MESSAGE = "The model image could not be converted into a wearable 64×64 skin.";

export class PackingFailure extends Error {
  readonly diagnostics: PackingDiagnostics;
  readonly generatedPng: Uint8Array;
  readonly packedPng: Uint8Array;
  constructor(diagnostics: PackingDiagnostics, generatedPng: Uint8Array, packedPng: Uint8Array) {
    super(PACKING_FAILURE_MESSAGE);
    this.name = "PackingFailure";
    this.diagnostics = diagnostics;
    this.generatedPng = generatedPng;
    this.packedPng = packedPng;
  }
}

export function collectPackingDiagnostics(
  generated: RgbaImage,
  model: SkinModel,
  options?: ConvertOptions,
): { diagnostics: PackingDiagnostics; packed: RgbaImage } {
  const preferPack = !!options?.preferPack;
  const packed = packFrontViewToSkin(generated, model);
  const extracted = extractFrontSprite(generated);
  const diagnostics: PackingDiagnostics = {
    generated_width: generated.width,
    generated_height: generated.height,
    uv_score: uvLayoutScore(generated, model),
    looksLikeOfficialUv: looksLikeOfficialUv(generated, model),
    preferPack,
    extractFrontSprite: {
      sprite_width: extracted.sprite.width,
      sprite_height: extracted.sprite.height,
      has_hat: !!extracted.hat,
    },
    packed_wearable: wearableComponentScores(packed, model),
  };
  return { diagnostics, packed };
}

export type UvAtlasRegion = { region: RgbaImage; x: number; y: number; size: number };

function unusedFillOf(img: RgbaImage, model: SkinModel): number {
  const sample = img.width === 64 && img.height === 64 ? img : downscaleTo64(img);
  const unused = varianceAndOpaque(sample, unusedRects(model), 1);
  return unused.opaque / Math.max(1, unused.pixels);
}

const BACKDROP_LUMA_MIN = 200;
const BACKDROP_CHROMA_MAX = 28;
const BACKDROP_FRACTION = 0.65;

/** Transparent, near-white/light-gray, or similar low-chroma light pixels — not character content. */
export function isLightBackdropPixel(r: number, g: number, b: number, a: number): boolean {
  if (a <= 16) return true;
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  return luma >= BACKDROP_LUMA_MIN && chroma <= BACKDROP_CHROMA_MAX;
}

/**
 * Official unused gaps are a backdrop rather than body/scene/portrait content:
 * transparent or near-transparent, flat near-white / light-gray, or a regular
 * two-color light checkerboard baked into unused pixels.
 *
 * A little hat or garment paint may spill into the official unused corner
 * gaps next to those islands (especially on an otherwise opaque light
 * backdrop). Count that spill so it does not, by itself, force packing.
 * Other unused pixels that are neither backdrop nor official-gap spill still
 * count against the fraction — a front-view portrait or scene in unused
 * cells must not pass this gate.
 */
function inOfficialUnusedGaps(x: number, y: number, model: SkinModel): boolean {
  for (const [rx, ry, rw, rh] of unusedRects(model)) {
    if (x >= rx && x < rx + rw && y >= ry && y < ry + rh) return true;
  }
  return false;
}

export function unusedLooksLikeBackdrop(img: RgbaImage, model: SkinModel): boolean {
  const sample = img.width === 64 && img.height === 64 ? img : downscaleTo64(img);
  if (sample.width !== 64 || sample.height !== 64) return false;
  const mask = uvMask(model, true);
  let unused = 0;
  let backdrop = 0;
  let spill = 0;
  let opaque = 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) continue;
    unused++;
    const p = i * 4;
    const r = sample.data[p], g = sample.data[p + 1], b = sample.data[p + 2], a = sample.data[p + 3];
    if (a > 16) opaque++;
    if (isLightBackdropPixel(r, g, b, a)) {
      backdrop++;
    } else if (inOfficialUnusedGaps(i % 64, Math.floor(i / 64), model)) {
      spill++;
    }
  }
  if (!unused) return false;
  if (opaque / unused <= 0.3) return true;
  return (backdrop + spill) / unused >= BACKDROP_FRACTION;
}

function unusedIsAcceptable(img: RgbaImage, model: SkinModel, fillLimit = 0.3): boolean {
  return unusedFillOf(img, model) <= fillLimit || unusedLooksLikeBackdrop(img, model);
}

function colorDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  return Math.abs(r1 - r2) + Math.abs(g1 - g2) + Math.abs(b1 - b2);
}

/**
 * Leftover canvas color on the official hat-overlay underside [48,0,8,8]
 * paints a thin white plate under the chin in 3D (packed-hat already leaves
 * this face clear). Clear those pixels only when they match the unused page
 * *and* the island still has a real painted underside (at least two
 * full-height chromatic columns). A 1-column paint sliver next to an almost
 * entirely page-colored underside is left untouched so locked official 64s
 * such as t238u are not rewritten. Does not touch the sailor shirt or other
 * garments. Does not fill official unused gaps.
 */
const HAT_OVERLAY_BOTTOM: Rect = [48, 0, 8, 8];
const HAT_BTM_PAINTED_COL_MIN = 7;
const HAT_BTM_PAINTED_COLS_MIN = 2;
const HAT_BTM_PAGE_FRAC_MIN = 0.5;

function clearPageBackdropOnHatOverlayBottom(img: RgbaImage, model: SkinModel): void {
  if (img.width !== 64 || img.height !== 64) return;
  const [x, y, w, h] = HAT_OVERLAY_BOTTOM;
  const palette = unusedBackdropPalette(img, model);
  const unusedIsLight = unusedLooksLikeBackdrop(img, model)
    || palette.some(([pr, pg, pb]) => isLightBackdropPixel(pr, pg, pb, 255));
  if (!unusedIsLight) return;
  let paintedCols = 0;
  let pagePixels = 0;
  const page: boolean[] = new Array(w * h).fill(false);
  for (let col = 0; col < w; col++) {
    let painted = 0;
    for (let row = 0; row < h; row++) {
      const p = ((y + row) * img.width + (x + col)) * 4;
      const r = img.data[p], g = img.data[p + 1], b = img.data[p + 2], a = img.data[p + 3];
      if (a <= 16) continue;
      // Once unused is a light page, any light-backdrop texel on this face is
      // leftover canvas (tight RGB distance misses mid-gray 220–240 page rims).
      const pageLike = isLightBackdropPixel(r, g, b, a);
      if (pageLike) {
        page[row * w + col] = true;
        pagePixels++;
      } else {
        painted++;
      }
    }
    if (painted >= HAT_BTM_PAINTED_COL_MIN) paintedCols++;
  }
  if (paintedCols < HAT_BTM_PAINTED_COLS_MIN) return;
  if (pagePixels / (w * h) < HAT_BTM_PAGE_FRAC_MIN) return;
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      if (!page[row * w + col]) continue;
      img.data[((y + row) * img.width + (x + col)) * 4 + 3] = 0;
    }
  }
}

/** Dominant unused colors (light backdrop or transparent). Used to tell character paint from page background. */
function unusedBackdropPalette(sample: RgbaImage, model: SkinModel): Array<[number, number, number]> {
  const mask = uvMask(model, true);
  const counts = new Map<number, { c: [number, number, number]; n: number }>();
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) continue;
    const p = i * 4;
    const a = sample.data[p + 3];
    if (a <= 16) continue;
    const r = sample.data[p], g = sample.data[p + 1], b = sample.data[p + 2];
    // Quantize so near-white checkerboard cells cluster.
    const qr = r >> 3, qg = g >> 3, qb = b >> 3;
    const key = (qr << 10) | (qg << 5) | qb;
    const hit = counts.get(key);
    if (hit) hit.n++;
    else counts.set(key, { c: [r, g, b], n: 1 });
  }
  return [...counts.values()].sort((a, b) => b.n - a.n).slice(0, 3).map((x) => x.c);
}

function isNearBackdrop(r: number, g: number, b: number, a: number, palette: Array<[number, number, number]>): boolean {
  if (a <= 16) return true;
  if (isLightBackdropPixel(r, g, b, a) && palette.length === 0) return true;
  for (const [pr, pg, pb] of palette) {
    if (colorDist(r, g, b, pr, pg, pb) <= 36) return true;
  }
  return false;
}

/**
 * A used island is “just the page background” only when it is flat and close
 * to the unused palette. A light garment (white shirt, white socks) can sit
 * near a light checker / near-white unused backdrop in RGB distance, but it
 * still has character structure (a second color such as a blue skirt or
 * collar, or real shading). Do not reject those islands.
 */
const CORE_ISLAND_STRUCTURE_VARIANCE = 2000;

function coreIslandHasContent(
  sample: RgbaImage,
  x: number,
  y: number,
  w: number,
  h: number,
  palette: Array<[number, number, number]>,
): boolean {
  const need = Math.ceil(w * h * 0.5);
  const structuredNeed = Math.ceil(w * h * 0.18);
  let content = 0;
  let opaque = 0;
  let sumR = 0, sumG = 0, sumB = 0;
  const colors: Array<[number, number, number]> = [];
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const i = ((y + yy) * sample.width + (x + xx)) * 4;
      const r = sample.data[i], g = sample.data[i + 1], b = sample.data[i + 2], a = sample.data[i + 3];
      if (a <= 16) continue;
      opaque++;
      sumR += r;
      sumG += g;
      sumB += b;
      colors.push([r, g, b]);
      if (!isNearBackdrop(r, g, b, a, palette)) content++;
    }
  }
  if (content >= need) return true;
  if (content < structuredNeed || opaque < need) return false;
  const n = colors.length;
  const mR = sumR / n, mG = sumG / n, mB = sumB / n;
  let acc = 0;
  for (const [r, g, b] of colors) acc += (r - mR) ** 2 + (g - mG) ** 2 + (b - mB) ** 2;
  // Two-tone unused checker variance is typically a few hundred. A white
  // shirt plus a blue skirt, bow, or shaded limb is an order of magnitude more.
  return acc / n >= CORE_ISLAND_STRUCTURE_VARIANCE;
}

/** Core used islands must contain character paint, not just the unused backdrop / page background. */
function coreIslandsHaveContent(sample: RgbaImage, model: SkinModel): boolean {
  const palette = unusedBackdropPalette(sample, model);
  const armW = model === "slim" ? 3 : 4;
  const core: Rect[] = [
    [8, 8, 8, 8],
    [20, 20, 8, 12],
    [4, 20, 4, 12],
    [44, 20, armW, 12],
    [20, 52, 4, 12],
    [36, 52, armW, 12],
  ];
  for (const [x, y, w, h] of core) {
    if (!coreIslandHasContent(sample, x, y, w, h, palette)) return false;
  }
  return true;
}

/** Square atlas / already-folded skin with official unused gaps — not a portrait. */
export function looksLikeUvChart(img: RgbaImage, model: SkinModel): boolean {
  if (!(img.width === img.height && img.width % 64 === 0 && img.width >= 64)) return false;
  if (looksLikeOfficialUv(img, model)) return true;
  const sample = downscaleTo64(img);
  if (secondFaceOnTorso(sample)) return false;
  const unusedFill = unusedFillOf(sample, model);
  const score = uvLayoutScore(sample, model);
  // Backdrop unused (light/checkerboard) is only a chart when official island
  // content is present — looksLikeOfficialUv already covers that. Do not treat
  // a front-view figure on a light canvas as a UV chart.
  return unusedFill <= 0.3 && score >= UV_ACCEPT_THRESHOLD * 0.7;
}

/** Light leftover canvas padding on used islands: a nearly full first row
 *  of page-edge backdrop on the hat crown that does not also fill the rest
 *  of the island. Hat-overlay top is excluded — a correctly aligned official
 *  atlas (t238u at 1216@(8,8)) may leave that first row unpainted. A white
 *  garment or an already-light unpainted face does not match this gap.
 */
const PAGE_EDGE_MIN_FRAC = 0.75;
const PAGE_EDGE_INTERIOR_GAP = 0.4;

function usedIslandPageEdgeFrac(scaled: RgbaImage, model: SkinModel): number {
  void model;
  if (scaled.width !== 64 || scaled.height !== 64) return 0;
  const topFaces: Rect[] = [HEAD[0]];
  let penalty = 0;
  for (const [x, y, w, h] of topFaces) {
    if (w < 3 || h < 3) continue;
    let edgeN = 0, edgeLight = 0, intN = 0, intLight = 0;
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) {
        const p = (yy * scaled.width + xx) * 4;
        const light = isLightBackdropPixel(scaled.data[p], scaled.data[p + 1], scaled.data[p + 2], scaled.data[p + 3]);
        if (yy === y) {
          edgeN++;
          if (light) edgeLight++;
        } else {
          intN++;
          if (light) intLight++;
        }
      }
    }
    const edgeFrac = edgeN ? edgeLight / edgeN : 0;
    const intFrac = intN ? intLight / intN : 0;
    if (edgeFrac >= PAGE_EDGE_MIN_FRAC && edgeFrac - intFrac >= PAGE_EDGE_INTERIOR_GAP) {
      penalty += edgeFrac;
    }
  }
  return penalty;
}

function uvWindowAlignment(scaled: RgbaImage, model: SkinModel): number {
  // Prefer a 64-multiple crop whose unused gaps stay backdrop and whose
  // used islands (hat crown first row, not only unused gaps) are not a
  // row of leftover page-edge padding from a mis-anchored window.
  const backdrop = unusedLooksLikeBackdrop(scaled, model) ? 1 : 0;
  let unused = 0, unusedBackdrop = 0;
  const mask = uvMask(model, true);
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) continue;
    unused++;
    const p = i * 4;
    if (isLightBackdropPixel(scaled.data[p], scaled.data[p + 1], scaled.data[p + 2], scaled.data[p + 3])) unusedBackdrop++;
  }
  let headTopLight = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 8; x < 16; x++) {
      const i = (y * scaled.width + x) * 4;
      if (isLightBackdropPixel(scaled.data[i], scaled.data[i + 1], scaled.data[i + 2], scaled.data[i + 3])) headTopLight++;
    }
  }
  const unusedFrac = unused ? unusedBackdrop / unused : 0;
  const usedPageEdge = usedIslandPageEdgeFrac(scaled, model);
  return unusedFrac + backdrop - (headTopLight / 64) - usedPageEdge;
}

function uvWindowQuality(img: RgbaImage, model: SkinModel): { official: boolean; score: number; unusedFill: number; wearable: boolean; backdrop: boolean; alignment: number } {
  if (!(img.width === img.height && img.width >= 64)) {
    return { official: false, score: 0, unusedFill: 1, wearable: false, backdrop: false, alignment: 0 };
  }
  const official = looksLikeOfficialUv(img, model);
  const scaled = downscaleTo64(img);
  const score = uvLayoutScore(scaled, model);
  const unusedFill = unusedFillOf(scaled, model);
  const skin = applyOfficialUvOverlays(scaled, model);
  const backdrop = unusedLooksLikeBackdrop(scaled, model);
  const wearable = skinLooksWearable(skin, model) && !secondFaceOnTorso(skin) && unusedFill <= 0.35;
  const alignment = uvWindowAlignment(scaled, model);
  return { official, score, unusedFill, wearable, backdrop, alignment };
}

function isExtractableUvWindow(q: { official: boolean; score: number; unusedFill: number; wearable: boolean; backdrop?: boolean; alignment?: number }): boolean {
  if (q.official) return true;
  return q.wearable && q.unusedFill <= 0.3 && q.score >= UV_ACCEPT_THRESHOLD * 0.8;
}

/**
 * Find a wearable official (or slightly messy) UV atlas in the canvas.
 * Used for ChatGPT-style compositions (character preview + four views + UV sheet).
 * Returns the whole image when it is already a square atlas. Null when none found.
 */
function sampleWindowTo64(img: RgbaImage, x: number, y: number, size: number): RgbaImage {
  const data = new Uint8Array(64 * 64 * 4);
  for (let yy = 0; yy < 64; yy++) {
    const sy = Math.max(0, Math.min(img.height - 1, y + Math.floor((yy * size) / 64)));
    for (let xx = 0; xx < 64; xx++) {
      const sx = Math.max(0, Math.min(img.width - 1, x + Math.floor((xx * size) / 64)));
      const si = (sy * img.width + sx) * 4;
      const di = (yy * 64 + xx) * 4;
      data[di] = img.data[si];
      data[di + 1] = img.data[si + 1];
      data[di + 2] = img.data[si + 2];
      data[di + 3] = img.data[si + 3];
    }
  }
  return { width: 64, height: 64, data };
}

export function extractUvAtlasRegion(img: RgbaImage, model: SkinModel): UvAtlasRegion | null {
  if (img.width === img.height && img.width % 64 === 0 && img.width >= 64) {
    const q = uvWindowQuality(img, model);
    if (isExtractableUvWindow(q)) return { region: img, x: 0, y: 0, size: img.width };
  }

  const found: { best: { x: number; y: number; size: number; official: boolean; score: number; alignment: number } | null } = { best: null };
  const consider = (x: number, y: number, size: number) => {
    if (size < 64 || x < 0 || y < 0 || x + size > img.width || y + size > img.height) return;
    const sample = cropRect(img, x, y, size, size);
    const q = uvWindowQuality(sample, model);
    if (!isExtractableUvWindow(q)) return;
    const best = found.best;
    const cand = { x, y, size, official: q.official, score: q.score, alignment: q.alignment };
    const nearFull = (s: number) => s >= Math.floor(Math.min(img.width, img.height) * 0.85);
    if (!best) {
      found.best = cand;
    } else if (nearFull(size) && !nearFull(best.size)) {
      // A padded full-canvas atlas must win over a smaller official crop of one island row.
      found.best = cand;
    } else if (nearFull(best.size) && !nearFull(size)) {
      // Keep the near-full atlas.
    } else if (q.official === best.official) {
      if (size >= best.size * 1.5 && size > best.size) {
        found.best = cand;
      } else if (best.size >= size * 1.5 && best.size > size) {
        // Keep the substantially larger window.
      } else if (q.score > best.score || (q.score === best.score && size > best.size)) {
        found.best = cand;
      } else if (q.score === best.score && size === best.size && q.alignment > best.alignment) {
        // Same official sheet, better crop: less leftover padding on the crown.
        found.best = cand;
      }
    } else if (q.official && !best.official) {
      if (!(nearFull(best.size) && size < best.size * 0.75)) {
        found.best = cand;
      }
    } else if (nearFull(size) && size > best.size * 1.5) {
      found.best = cand;
    }
  };

  const minDim = Math.min(img.width, img.height);
  // Bounded size set — scanning every 64px size on a 1024–2048 sheet exceeds Worker CPU (1102).
  // Try the largest 64-multiple (padded full atlas) first, then common ChatGPT sheet sizes.
  const preferred = [256, 512, 384, 320, 192, 128, 768, 640, 1024, 64];
  const sizesUnique: number[] = [];
  for (const s of preferred) {
    if (s <= minDim && s >= 64) sizesUnique.push(s);
  }
  const maxMultiple = Math.floor(minDim / 64) * 64;
  if (maxMultiple >= 64 && !sizesUnique.includes(maxMultiple)) sizesUnique.unshift(maxMultiple);
  else if (maxMultiple >= 64) {
    const idx = sizesUnique.indexOf(maxMultiple);
    if (idx > 0) {
      sizesUnique.splice(idx, 1);
      sizesUnique.unshift(maxMultiple);
    }
  }

  let evaluates = 0;
  const budget = 280;
  const considerBudgeted = (x: number, y: number, size: number) => {
    if (evaluates >= budget) return;
    evaluates++;
    consider(x, y, size);
  };

  for (const size of sizesUnique) {
    if (evaluates >= budget) break;
    const coarse = size >= 512 ? Math.max(32, Math.floor(size / 4)) : size >= 256 ? Math.max(16, Math.floor(size / 8)) : Math.max(16, Math.floor(size / 4));
    const xs: number[] = [];
    const ys: number[] = [];
    for (let x = 0; x + size <= img.width; x += coarse) xs.push(x);
    for (let y = 0; y + size <= img.height; y += coarse) ys.push(y);
    // Evaluate padded / corner / edge positions first so a ChatGPT sheet in the
    // bottom-right is not dropped when the coarse grid exhausts the CPU budget.
    const priority: Array<[number, number]> = [];
    const grid: Array<[number, number]> = [];
    const lastX = img.width - size;
    const lastY = img.height - size;
    const seen = new Set<string>();
    const push = (list: Array<[number, number]>, x: number, y: number) => {
      if (x < 0 || y < 0 || x + size > img.width || y + size > img.height) return;
      const k = `${x},${y}`;
      if (seen.has(k)) return;
      seen.add(k);
      list.push([x, y]);
    };
    push(priority, 0, 0);
    push(priority, lastX, 0);
    push(priority, 0, lastY);
    push(priority, lastX, lastY);
    push(priority, Math.floor((img.width - size) / 2), lastY);
    push(priority, lastX, Math.floor((img.height - size) / 2));
    for (const pad of [8, 16, 19, 20, 24, 30, 32, 38, 40, 48, 64]) {
      push(priority, img.width - size - pad, img.height - size - pad);
      push(priority, img.width - size - pad, lastY);
      push(priority, lastX, img.height - size - pad);
      push(priority, pad, pad);
      push(priority, pad, 0);
      push(priority, 0, pad);
    }
    for (const y of ys) {
      for (const x of xs) push(grid, x, y);
    }
    for (const [x, y] of priority) considerBudgeted(x, y, size);
    for (const [x, y] of grid) considerBudgeted(x, y, size);
    // Stop after a near-full atlas (official or slightly messy). Do not continue
    // to a 256 island-row crop that can also look official on its own.
    if (found.best && found.best.size >= Math.floor(minDim * 0.85)) break;
    if (found.best?.official && size >= Math.min(maxMultiple, Math.max(512, Math.floor(minDim * 0.8)))) break;
  }

  if (found.best && !found.best.official) {
    const size = found.best.size;
    const fine = 8;
    const y0 = Math.max(0, found.best.y - 32);
    const x0 = Math.max(0, found.best.x - 32);
    const y1 = Math.min(img.height - size, found.best.y + 32);
    const x1 = Math.min(img.width - size, found.best.x + 32);
    for (let y = y0; y <= y1; y += fine) {
      for (let x = x0; x <= x1; x += fine) consider(x, y, size);
    }
  }

  if (!found.best) return null;
  const region = cropRect(img, found.best.x, found.best.y, found.best.size, found.best.size);
  return { region, x: found.best.x, y: found.best.y, size: found.best.size };
}

function finalizeUvSkin(
  source: RgbaImage,
  model: SkinModel,
  template64: RgbaImage | null | undefined,
  score: number,
  throwOnBlankTemplate: boolean,
): { skin: RgbaImage; method: PackMethod; score: number } | null {
  const scaled = downscaleTo64(source);
  const skin = applyOfficialUvOverlays(scaled, model);
  if (template64) {
    const same = fractionMatching(skin, template64, model);
    if (same > 0.55) {
      if (!throwOnBlankTemplate) return null;
      // Model left the guide mostly unpainted — do not ship the blank template (or a re-pack of it) as a skin.
      throw new Error("The model did not paint a wearable skin layout.");
    }
  }
  if (skinLooksWearable(skin, model) && !secondFaceOnTorso(skin)) return { skin, method: "uv", score };
  return null;
}

function acceptUvIfPossible(
  source: RgbaImage,
  model: SkinModel,
  template64: RgbaImage | null | undefined,
  score: number,
): { skin: RgbaImage; method: PackMethod; score: number } | null {
  if (looksLikeOfficialUv(source, model)) {
    return finalizeUvSkin(source, model, template64, score, true);
  }
  if (!(source.width === source.height && source.width % 64 === 0 && source.width >= 64)) return null;
  const scaled = downscaleTo64(source);
  const unusedFill = unusedFillOf(scaled, model);
  // Slightly messy square atlases with mostly empty unused gaps. Do not treat
  // a light-background portrait as a UV just because unused gaps are a backdrop;
  // that path requires official island structure (looksLikeOfficialUv above).
  if (unusedFill <= 0.3 && !secondFaceOnTorso(scaled)) {
    return finalizeUvSkin(source, model, template64, score, true);
  }
  return null;
}

export function convertModelImageToSkin(
  generated: RgbaImage,
  model: SkinModel,
  template64?: RgbaImage | null,
  options?: ConvertOptions,
): { skin: RgbaImage; method: PackMethod; score: number } {
  const score = uvLayoutScore(generated, model);
  const extracted = extractUvAtlasRegion(generated, model);
  const extractedIsSubregion = !!(
    extracted &&
    (extracted.x !== 0 || extracted.y !== 0 || extracted.size !== generated.width || generated.height !== generated.width)
  );
  const minDim = Math.min(generated.width, generated.height);
  const extractedIsNearFull = !!(extracted && extracted.size >= Math.floor(minDim * 0.85));

  // ChatGPT-style composed sheet: extract only the UV atlas region.
  // Do not downscale or packFrontViewToSkin the entire composition.
  // A near-full padded atlas (e.g. 1216 on a 1254 canvas) wins over a 256 crop.
  if (extractedIsSubregion && extracted && extractedIsNearFull) {
    const accepted = acceptUvIfPossible(extracted.region, model, template64, uvLayoutScore(extracted.region, model));
    if (accepted) return accepted;
  }

  // Full-canvas official atlas, including non-64-multiple squares such as 1254×1254
  // with checkerboard unused. Prefer this over a small official-looking island crop.
  if (generated.width === generated.height && generated.width >= 64) {
    const scaledWhole = downscaleTo64(generated);
    if (looksLikeOfficialUv(scaledWhole, model)) {
      const accepted = finalizeUvSkin(generated, model, template64, uvLayoutScore(scaledWhole, model), true);
      if (accepted) return accepted;
    }
  }

  if (extractedIsSubregion && extracted) {
    const accepted = acceptUvIfPossible(extracted.region, model, template64, uvLayoutScore(extracted.region, model));
    if (accepted) return accepted;
  }

  // Clean official UV (including 512×512 with the same island positions) and
  // slightly messy square atlases, even when preferPack is set.
  const acceptedWhole = acceptUvIfPossible(generated, model, template64, score);
  if (acceptedWhole) return acceptedWhole;

  // Do not re-pack an already folded 64×64 or a UV atlas / chart as a portrait.
  if (extractedIsSubregion || looksLikeUvChart(generated, model)) {
    const { diagnostics, packed: packedAttempt } = collectPackingDiagnostics(generated, model, options);
    throw new PackingFailure(diagnostics, encodePng(generated), encodePng(packedAttempt));
  }

  // Last resort: pack only a clearly single front-view character that is not a chart.
  const packed = packFrontViewToSkin(generated, model);
  if (skinLooksWearable(packed, model)) return { skin: packed, method: "packed", score };

  // Packing failed. A slightly messy square atlas may still mask to a wearable
  // skin even if unused-gap fill was a bit high. Do not skip this just because
  // preferPack is set — the figure path already failed.
  if (generated.width === generated.height && generated.width % 64 === 0 && generated.width >= 64) {
    const last = finalizeUvSkin(generated, model, template64, score, false);
    if (last) return last;
  }

  const { diagnostics, packed: packedAttempt } = collectPackingDiagnostics(generated, model, options);
  throw new PackingFailure(diagnostics, encodePng(generated), encodePng(packedAttempt));
}

export function pngToSkin(
  bytes: Uint8Array,
  model: SkinModel,
  templatePng?: Uint8Array | null,
  options?: ConvertOptions,
): { png: Uint8Array; method: PackMethod; score: number; width: number; height: number } {
  const generated = decodePng(bytes);
  const template = templatePng ? decodePng(templatePng) : null;
  const result = convertModelImageToSkin(generated, model, template, options);
  return {
    png: encodePng(result.skin),
    method: result.method,
    score: result.score,
    width: generated.width,
    height: generated.height,
  };
}

export function imageToSkin(
  generated: RgbaImage,
  model: SkinModel,
  template64?: RgbaImage | null,
  options?: ConvertOptions,
): { png: Uint8Array; method: PackMethod; score: number } {
  const result = convertModelImageToSkin(generated, model, template64, options);
  return { png: encodePng(result.skin), method: result.method, score: result.score };
}


export const UV_BASE_PIXELS = USED_BASE;
