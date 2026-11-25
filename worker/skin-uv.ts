import type { SkinModel } from "../contracts/types";
import {
  type RgbaImage,
  decodePng,
  encodePng,
  resizeBilinear,
  resizeNearest,
} from "./image-codec";

export type PackMethod = "uv" | "packed";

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
  let r = 0, g = 0, b = 0, n = 0;
  for (let x = 0; x < w; x++) {
    const i = at(src, Math.min(src.width - 1, sx + x), Math.min(src.height - 1, Math.max(0, sy)));
    if (src.data[i + 3] < 16) continue;
    r += src.data[i];
    g += src.data[i + 1];
    b += src.data[i + 2];
    n++;
  }
  if (!n) return [120, 120, 120];
  return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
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

export function applyUvMask(src64: RgbaImage, model: SkinModel, includeOverlay: boolean): RgbaImage {
  const mask = uvMask(model, includeOverlay);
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

function overlayWorthKeeping(img: RgbaImage, model: SkinModel): boolean {
  const over = varianceAndOpaque(
    img,
    model === "slim"
      ? [...HEAD_OVERLAY, ...BODY_OVERLAY]
      : [...HEAD_OVERLAY, ...BODY_OVERLAY],
    1,
  );
  // Keep overlays only when they look intentionally painted (some variance, not a full-bleed copy).
  const fill = over.opaque / Math.max(1, over.pixels);
  return fill > 0.05 && fill < 0.95 && over.variance > 80;
}

function colorDist3(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function detectBackground(img: RgbaImage): { mode: "alpha" | "color" | "none"; r: number; g: number; b: number } {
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
  return { mode: "color", r: Math.round(mR), g: Math.round(mG), b: Math.round(mB) };
}

function isForeground(img: RgbaImage, x: number, y: number, bg: { mode: "alpha" | "color" | "none"; r: number; g: number; b: number }): boolean {
  const i = at(img, x, y);
  if (img.data[i + 3] < 16) return false;
  if (bg.mode === "color") return colorDist3(img.data[i], img.data[i + 1], img.data[i + 2], bg.r, bg.g, bg.b) > 42;
  return true;
}

function foregroundBounds(img: RgbaImage, bg: { mode: "alpha" | "color" | "none"; r: number; g: number; b: number }): { x0: number; y0: number; x1: number; y1: number; count: number } | null {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1, count = 0;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (!isForeground(img, x, y, bg)) continue;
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

function resizeArea(src: RgbaImage, tw: number, th: number): RgbaImage {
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

function resizeSprite(src: RgbaImage, tw: number, th: number): RgbaImage {
  if (src.width === tw && src.height === th) return src;
  if (src.width % tw === 0 && src.height % th === 0) return resizeNearest(src, tw, th);
  return resizeArea(src, tw, th);
}

function placeInBox(src: RgbaImage, boxW: number, boxH: number, alignBottom: boolean): RgbaImage {
  const aspectSrc = src.height / Math.max(1, src.width);
  const aspectBox = boxH / Math.max(1, boxW);
  // Close to 16:32: stretch to fill so empty rows do not shift the head/torso/leg slices.
  if (Math.abs(aspectSrc - aspectBox) / aspectBox < 0.08) {
    return resizeSprite(src, boxW, boxH);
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

function clearBackground(src: RgbaImage, bg: { mode: "alpha" | "color" | "none"; r: number; g: number; b: number }): RgbaImage {
  if (bg.mode === "none") return src;
  const out: RgbaImage = { width: src.width, height: src.height, data: new Uint8Array(src.data) };
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      if (isForeground(src, x, y, bg)) continue;
      const i = at(out, x, y);
      out.data[i] = 0;
      out.data[i + 1] = 0;
      out.data[i + 2] = 0;
      out.data[i + 3] = 0;
    }
  }
  return out;
}

export interface FrontSprite {
  sprite: RgbaImage;
  hat: RgbaImage | null;
}

/** Tight-crop a front-view character and fit it to the 16×32 Minecraft sprite grid. */
export function extractFrontSprite(src: RgbaImage): FrontSprite {
  const bg = detectBackground(src);
  let work = clearBackground(src, bg);
  const bounds = foregroundBounds(work, { mode: "alpha", r: 0, g: 0, b: 0 }) ?? foregroundBounds(src, bg);
  if (!bounds) {
    return { sprite: placeInBox(src, 16, 32, true), hat: null };
  }
  const pad = Math.max(1, Math.round(Math.max(bounds.x1 - bounds.x0, bounds.y1 - bounds.y0) * 0.015));
  const x0 = Math.max(0, bounds.x0 - pad);
  const y0 = Math.max(0, bounds.y0 - pad);
  const x1 = Math.min(work.width - 1, bounds.x1 + pad);
  const y1 = Math.min(work.height - 1, bounds.y1 + pad);
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  const cropped = cropRect(work, x0, y0, bw, bh);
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
      return { sprite: placeInBox(body, 16, 32, true), hat: placeInBox(hat, 16, Math.max(4, Math.min(8, Math.round((hatH / bodyH) * 32))), false) };
    }
  }
  return { sprite: placeInBox(cropped, 16, 32, true), hat: null };
}

function paintHatOverlay(out: RgbaImage, hat: RgbaImage): void {
  // Middle 8 columns of the hat strip go onto the head overlay front and top.
  const midX = Math.max(0, Math.floor((hat.width - 8) / 2));
  const front = resizeSprite(cropRect(hat, midX, 0, Math.min(8, hat.width), hat.height), 8, 8);
  copyRect(front, 40, 8, 0, 0, 8, 8, out);
  shadeRect(front, out, 56, 8, 0, 0, 8, 8, 0.72, true);
  edgeColumn(front, out, 32, 8, 0, 0, 8, 8, 0.85);
  edgeColumn(front, out, 48, 8, 7, 0, 8, 8, 0.85);
  const [tr, tg, tb] = averageRow(front, 0, 0, 8);
  fillRectColor(out, 40, 0, 8, 8, tr, tg, tb);
  fillRectColor(out, 48, 0, 8, 8, Math.max(0, tr - 20), Math.max(0, tg - 20), Math.max(0, tb - 20));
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
  if (unused.opaque / Math.max(1, unused.pixels) > 0.3) return false;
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

/** Pack a front-facing picture onto Classic/Slim UV islands. Not a whole-image stretch. */
export function packFrontViewToSkin(src: RgbaImage, model: SkinModel): RgbaImage {
  const extracted = extractFrontSprite(src);
  const sprite = extracted.sprite;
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
  shadeRect(sprite, out, 24, 8, head.sx, head.sy, 8, 8, 0.72, true); // back
  edgeColumn(sprite, out, 0, 8, head.sx, head.sy, 8, 8, 0.85); // right
  edgeColumn(sprite, out, 16, 8, head.sx + 7, head.sy, 8, 8, 0.85); // left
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

export function skinLooksWearable(img: RgbaImage, model: SkinModel): boolean {
  if (img.width !== 64 || img.height !== 64) return false;
  const head = varianceAndOpaque(img, [[8, 8, 8, 8]], 1);
  const body = varianceAndOpaque(img, [[20, 20, 8, 12]], 1);
  const leg = varianceAndOpaque(img, [[4, 20, 4, 12]], 1);
  const arm = varianceAndOpaque(img, [[44, 20, model === "slim" ? 3 : 4, 12]], 1);
  if (head.opaque < 8 || body.opaque < 16 || leg.opaque < 8 || arm.opaque < 6) return false;
  // Need some variation so a flat color square is rejected.
  if (head.variance + body.variance < 20) return false;
  return true;
}

export function convertModelImageToSkin(
  generated: RgbaImage,
  model: SkinModel,
  template64?: RgbaImage | null,
  options?: ConvertOptions,
): { skin: RgbaImage; method: PackMethod; score: number } {
  const score = uvLayoutScore(generated, model);
  const acceptUv = !options?.preferPack && looksLikeOfficialUv(generated, model);
  if (acceptUv) {
    const scaled = downscaleTo64(generated);
    const keepOverlay = overlayWorthKeeping(scaled, model);
    let skin = applyUvMask(scaled, model, keepOverlay);
    if (template64) {
      const same = fractionMatching(skin, template64, model);
      if (same > 0.55) {
        // Model left the guide mostly unpainted — do not ship the blank template (or a re-pack of it) as a skin.
        throw new Error("The model did not paint a wearable skin layout.");
      }
    }
    if (skinLooksWearable(skin, model) && !secondFaceOnTorso(skin)) return { skin, method: "uv", score };
  }
  const packed = packFrontViewToSkin(generated, model);
  if (skinLooksWearable(packed, model)) return { skin: packed, method: "packed", score };

  // Image/remix may return a slightly messy but wearable official atlas that failed the
  // strict UV gate. Packing that atlas as a front-view figure is not wearable; fall back
  // to a masked atlas when it is wearable and does not have a second face on the torso.
  if (!options?.preferPack && generated.width === generated.height && generated.width % 64 === 0 && generated.width >= 64) {
    const scaled = downscaleTo64(generated);
    const keepOverlay = overlayWorthKeeping(scaled, model);
    const skin = applyUvMask(scaled, model, keepOverlay);
    if (template64) {
      const same = fractionMatching(skin, template64, model);
      if (same > 0.55) {
        throw new Error("The model did not paint a wearable skin layout.");
      }
    }
    if (skinLooksWearable(skin, model) && !secondFaceOnTorso(skin)) return { skin, method: "uv", score };
  }
  throw new Error("The model image could not be converted into a wearable 64×64 skin.");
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
