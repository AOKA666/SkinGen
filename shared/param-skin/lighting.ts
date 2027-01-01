import { FACES, hex, rect, rgb, type Parts } from "./uv";

/** Soft cool-indigo shadows for clothing/hair; rosy-coral shadows for warm skin, cool periwinkle for cool/pale skin. */
const SHADOW: [number, number, number] = [62, 54, 122];
const SKIN_SHADOW: [number, number, number] = [178, 96, 110];
const COOL_SKIN_SHADOW: [number, number, number] = [132, 146, 204];
const WARM_LIGHT: [number, number, number] = [255, 248, 232];
const COOL_LIGHT: [number, number, number] = [242, 248, 255];

const AMP: Record<string, number> = {
  head: 0.72,
  body: 0.95,
  rArm: 0.88,
  lArm: 0.88,
  rLeg: 0.95,
  lLeg: 0.95,
};

const LIMB: Record<string, number> = { rArm: 1, lArm: 1, rLeg: 1, lLeg: 1 };

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function mixc(a: number[], b: number[], t: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = clamp(r, 0, 255) / 255;
  const gn = clamp(g, 0, 255) / 255;
  const bn = clamp(b, 0, 255) / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h * 60, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hh = ((h % 360) + 360) % 360;
  const ss = clamp(s, 0, 1);
  const ll = clamp(l, 0, 1);
  const c = (1 - Math.abs(2 * ll - 1)) * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = ll - c / 2;
  let r = 0, g = 0, b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

function shiftHueTowards(h: number, target: number, maxDeg: number): number {
  let diff = ((target - h + 540) % 360) - 180;
  if (Math.abs(diff) <= maxDeg) return target;
  return (h + Math.sign(diff) * maxDeg + 360) % 360;
}

/**
 * Perceptual hue-shifting color ramp helper.
 * lv runs from -3 (deep violet-indigo / rosy shadow) to +3 (luminous warm/ice highlight).
 * Skin preserves warm vs cool polarity cleanly without turning muddy brown-grey.
 */
export function tone(c: number[], lv: number, skin: boolean, coolSkin = false): [number, number, number] {
  if (!lv) return [c[0], c[1], c[2]];
  const [h, s, l] = rgbToHsl(c[0], c[1], c[2]);
  if (lv < 0) {
    const a = clamp(-lv / 3, 0, 1);
    if (skin) {
      const targetH = coolSkin ? 228 : 352;
      const nh = s < 0.04 ? targetH : shiftHueTowards(h, targetH, (coolSkin ? 12 : 14) * a);
      const ns = clamp(s + (coolSkin ? 0.04 : 0.06) * a, 0, 0.85);
      const nl = clamp(l * (1 - (coolSkin ? 0.10 : 0.13) * a), 0.08, 0.98);
      const shifted = hslToRgb(nh, ns, nl);
      return mixc(shifted, coolSkin ? COOL_SKIN_SHADOW : SKIN_SHADOW, (coolSkin ? 0.07 : 0.09) * a);
    }
    // Clothing / hair: shift shadows toward cool indigo-violet (246 deg) with smooth, painterly chroma.
    // Use true RGB chroma (not HSL saturation, which reaches 1.0 on near-white tints like #eef4ff!)
    // so pale/silver-white tones shade smoothly into soft lavender-silver instead of neon royal blue.
    const chroma = (Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2])) / 255;
    const isNearNeutral = chroma < 0.08;
    const isPale = l > 0.78 && chroma < 0.24;
    const isYellow = !isNearNeutral && h >= 32 && h <= 75;
    const baseS = isPale ? Math.min(s, chroma * 1.4 + 0.12) : s;
    const nh = isNearNeutral
      ? 236
      : isYellow
        ? shiftHueTowards(h, 28, 8 * a)
        : shiftHueTowards(h, 246, (isPale ? 10 : 15) * a);
    const ns = isNearNeutral
      ? clamp(baseS + (isPale ? 0.06 : 0.10) * a, 0, isPale ? 0.22 : 0.26)
      : isPale
        ? clamp(baseS + 0.04 * a, 0, 0.28)
        : isYellow
          ? clamp(baseS * (1 - 0.08 * a), 0, 0.78)
          : clamp(baseS + 0.04 * a, 0, 0.86);
    const nl = clamp(l * (1 - (isPale ? 0.16 : 0.22) * a), Math.min(l, 0.08), 0.96);
    const shifted = hslToRgb(nh, ns, nl);
    return mixc(shifted, SHADOW, (isPale ? 0.04 : isYellow ? 0.04 : 0.07) * a);
  }

  const a = clamp(lv / 3, 0, 1);
  if (skin) {
    const targetH = coolSkin ? 205 : 32;
    const nh = s < 0.04 ? h : shiftHueTowards(h, targetH, 8 * a);
    const ns = clamp(s * (1 - 0.10 * a), 0, 0.9);
    const nl = clamp(l + (1 - l) * 0.24 * a, 0.04, 0.99);
    return mixc(hslToRgb(nh, ns, nl), coolSkin ? COOL_LIGHT : WARM_LIGHT, 0.09 * a);
  }

  // Highlights: cool hues lift toward crisp ice-white; warm & green hues lift toward sunlit cream.
  const isCool = h >= 175 && h <= 295;
  const targetH = isCool ? 214 : h >= 80 && h < 175 ? 74 : 46;
  const nh = s < 0.06 ? (isCool ? 215 : 46) : shiftHueTowards(h, targetH, 16 * a);
  const ns = s < 0.06 ? s * (1 - 0.3 * a) : clamp(s * (1 - 0.14 * a), 0, 0.92);
  const nl = clamp(l + (1 - l) * 0.36 * a, 0.06, 0.98);
  const shifted = hslToRgb(nh, ns, nl);
  return mixc(shifted, isCool ? COOL_LIGHT : WARM_LIGHT, 0.11 * a);
}

/** Same colour shifted along the perceptual hue-shifted ramp (-3..+3). */
export function col(hexColor: string, lv: number, skin = false): string {
  const c = rgb(hexColor);
  const coolSkin = skin && c[2] >= c[0] - 6;
  return hex(tone(c, lv, skin, coolSkin));
}

export type ColorRamp = {
  deep: string;
  dark: string;
  mid: string;
  base: string;
  light: string;
  hi: string;
  spec: string;
};

/** Generate a coordinated 7-stop hue-shifted pixel-art color ramp from any base hex. */
export function makeRamp(hexColor: string, skin = false): ColorRamp {
  const baseRgb = rgb(hexColor);
  const lum = 0.2126 * baseRgb[0] + 0.7152 * baseRgb[1] + 0.0722 * baseRgb[2];
  const coolSkin = skin && baseRgb[2] >= baseRgb[0] - 6;
  const at = (lv: number) => hex(tone(baseRgb, lv, skin, coolSkin));
  // Very dark hair/fabric: keep `mid` strictly darker than `base` (never brighter grey stripes!),
  // and keep highlights subtle so black coats and dark clothes stay rich, velvety, and cohesive.
  if (!skin && lum < 45) {
    const [, s] = rgbToHsl(baseRgb[0], baseRgb[1], baseRgb[2]);
    const tint = s < 0.18 ? [64, 70, 88] : tone(baseRgb, 1.8, false);
    return {
      deep: hex(mixc(baseRgb, [8, 9, 16], 0.45)),
      dark: hex(mixc(baseRgb, [12, 14, 24], 0.28)),
      mid: hex(mixc(baseRgb, [14, 16, 26], 0.14)),
      base: hexColor,
      light: hex(mixc(baseRgb, tint, 0.20)),
      hi: hex(mixc(baseRgb, tint, 0.34)),
      spec: hex(mixc(baseRgb, [170, 178, 204], 0.30)),
    };
  }
  return {
    deep: at(-2.6),
    dark: at(-1.5),
    mid: at(-0.65),
    base: hexColor,
    light: at(0.9),
    hi: at(1.75),
    spec: at(2.6),
  };
}

export type LightingTarget = {
  P: Parts;
  buf: Uint8ClampedArray;
  lock: Uint8Array;
  skinRgb?: [number, number, number];
};

/**
 * Baked gradients, bevels, anatomical ambient occlusion, contact shadows and rim darkening
 * with perceptual hue-shifted ramps. Skips locked face-feature pixels.
 * strength 0 = none, ~0.55 soft, 1 rich.
 */
export function apply(p: LightingTarget, strength: number): void {
  if (!strength) return;
  const P = p.P;
  const buf = p.buf;
  const lock = p.lock;
  const sk = p.skinRgb || ([0, 0, 0] as [number, number, number]);
  const R: Record<string, Record<string, [number, number, number, number]>> = {};
  for (const k in P) {
    R[k] = {};
    for (const f of FACES) R[k][f] = rect(P[k as keyof Parts], f);
  }
  /** true / false inside the face, null outside it */
  const alpha = (k: string, f: string, x: number, y: number): boolean | null => {
    const r = R[k]?.[f];
    if (!r) return null;
    if (x < 0 || y < 0 || x >= r[2] || y >= r[3]) return null;
    return buf[((r[1] + y) * 64 + r[0] + x) * 4 + 3] > 0;
  };

  for (const k in P) {
    const part = P[k as keyof Parts];
    const isO = !!part.inf;
    const bk = isO ? k.slice(0, -1) : k;
    const ok = bk + "O";
    const limb = !!LIMB[bk];
    const isRight = limb && bk[0] === "r";
    const isLeg = bk === "rLeg" || bk === "lLeg";
    for (const f of FACES) {
      const [rx, ry, w, h] = R[k][f];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = (ry + y) * 64 + rx + x;
          const o = idx * 4;
          if (!buf[o + 3] || lock[idx]) continue;
          let g = 0;
          let e = 0;
          /* smooth part: daylight-balanced top-to-bottom gradient, and for limbs outer to inner */
          if (f !== "top" && f !== "bottom") g = (0.58 - (h > 1 ? y / (h - 1) : 0)) * 1.75 * (AMP[bk] ?? 1);
          if (limb && (f === "front" || f === "back")) {
            const innerRight = f === "front" ? isRight : !isRight;
            const t = w > 1 ? x / (w - 1) : 0;
            const d = innerRight ? t : 1 - t;
            g += (0.5 - d) * 0.85;
          }
          /* hard part: face direction, balanced bevelled edges, rims and gentle contact shadows */
          if (f === "top") e += 0.95;
          else if (f === "bottom") e -= 1.45;
          if (limb && ((isRight && f === "left") || (!isRight && f === "right"))) e -= 1.3;
          if (f === "front" || f === "back") {
            if (x === 0) e += 0.75;
            if (x === w - 1) e -= 0.85;
          } else if (f === "right") {
            if (x === w - 1) e += 0.75;
            if (x === 0) e -= 0.85;
          } else if (f === "left") {
            if (x === 0) e += 0.75;
            if (x === w - 1) e -= 0.85;
          } else if (f === "top") {
            if (y === 0) e -= 0.85;
            if (y === h - 1) e += 0.85;
          }
          // Subtle anatomical AO: neck shadow on upper chest, chin shadow, underarm & waist crease.
          if (!isO) {
            if (bk === "head" && f === "front" && y === 7 && x >= 1 && x <= 6) e -= 0.3;
            if (bk === "body" && f === "front" && y === 0 && x >= 2 && x <= 5) e -= 0.35;
            if (bk === "body" && (f === "front" || f === "back") && y >= 1 && y <= 5 && (x === 0 || x === w - 1)) {
              e -= 0.25;
            }
            if (isLeg && (f === "front" || f === "back") && y === 0) e -= 0.35;
          }
          if (isO) {
            if (
              alpha(k, f, x - 1, y) === false ||
              alpha(k, f, x + 1, y) === false ||
              alpha(k, f, x, y - 1) === false ||
              alpha(k, f, x, y + 1) === false
            ) {
              e -= 0.32;
            }
          } else {
            const a = (xx: number, yy: number) => alpha(ok, f, xx, yy) === true;
            if (!a(x, y)) {
              if (a(x, y - 1)) e -= 0.6;
              if (a(x - 1, y) || a(x + 1, y)) e -= 0.24;
            }
          }
          const lv = clamp(Math.round((g + e) * strength * 10) / 10, -3, 3);
          if (Math.abs(lv) < 0.25) continue;
          const r0 = buf[o];
          const g0 = buf[o + 1];
          const b0 = buf[o + 2];
          const isSkin = Math.abs(r0 - sk[0]) + Math.abs(g0 - sk[1]) + Math.abs(b0 - sk[2]) < 70;
          const coolSkin = sk[2] >= sk[0] - 6;
          const c = tone([r0, g0, b0], lv, isSkin, coolSkin);
          buf[o] = c[0];
          buf[o + 1] = c[1];
          buf[o + 2] = c[2];
        }
      }
    }
  }
}

export const SHADE_STRENGTH = { none: 0, soft: 0.55, rich: 1 } as const;
