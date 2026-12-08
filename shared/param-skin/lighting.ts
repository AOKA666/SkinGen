import { FACES, hex, rect, rgb, type Parts } from "./uv";

/** Violet clothing shadows; warm skin shadows; warm highlights. */
const SHADOW: [number, number, number] = [58, 48, 110];
const SKIN_SHADOW: [number, number, number] = [150, 72, 86];
const LIGHT: [number, number, number] = [255, 243, 214];

const AMP: Record<string, number> = {
  head: 0.8,
  body: 1.0,
  rArm: 0.9,
  lArm: 0.9,
  rLeg: 1.0,
  lLeg: 1.0,
};

const LIMB: Record<string, number> = { rArm: 1, lArm: 1, rLeg: 1, lLeg: 1 };

function mixc(a: number[], b: number[], t: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** lv runs from -3 (deep shadow) to +3 (bright highlight); skin uses its own warmer ramp. */
export function tone(c: number[], lv: number, skin: boolean): [number, number, number] {
  if (!lv) return [c[0], c[1], c[2]];
  if (lv < 0) {
    const a = -lv / 3;
    const m = skin ? mixc(c, SKIN_SHADOW, 0.22 * a) : mixc(c, SHADOW, 0.18 * a);
    const k = 1 - (skin ? 0.22 : 0.34) * a;
    return [m[0] * k, m[1] * k, m[2] * k];
  }
  const a = lv / 3;
  const k = 1 + 0.3 * a;
  return mixc([c[0] * k, c[1] * k, c[2] * k], LIGHT, 0.12 * a);
}

/** Same colour one shading step lighter or darker (clothing / hair helpers). */
export function col(hexColor: string, lv: number): string {
  return hex(tone(rgb(hexColor), lv, false));
}

export type LightingTarget = {
  P: Parts;
  buf: Uint8ClampedArray;
  lock: Uint8Array;
  skinRgb?: [number, number, number];
};

/**
 * Baked gradients, bevels, contact shadows and rim darkening with hue-shifted ramps.
 * Skips locked face-feature pixels. strength 0 = none, ~0.55 soft, 1 rich.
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
    for (const f of FACES) {
      const [rx, ry, w, h] = R[k][f];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = (ry + y) * 64 + rx + x;
          const o = idx * 4;
          if (!buf[o + 3] || lock[idx]) continue;
          let g = 0;
          let e = 0;
          /* smooth part: top to bottom, and for limbs outer to inner */
          if (f !== "top" && f !== "bottom") g = (0.5 - (h > 1 ? y / (h - 1) : 0)) * 2 * (AMP[bk] ?? 1);
          if (limb && (f === "front" || f === "back")) {
            const innerRight = f === "front" ? isRight : !isRight;
            const t = w > 1 ? x / (w - 1) : 0;
            const d = innerRight ? t : 1 - t;
            g += (0.5 - d) * 1.0;
          }
          /* hard part: face direction, bevelled edges, rims and contact shadows */
          if (f === "top") e += 1;
          else if (f === "bottom") e -= 2;
          if (limb && ((isRight && f === "left") || (!isRight && f === "right"))) e -= 2;
          if (f === "front" || f === "back") {
            if (x === 0) e += 1;
            if (x === w - 1) e -= 1.5;
          } else if (f === "right") {
            if (x === w - 1) e += 1;
            if (x === 0) e -= 1.5;
          } else if (f === "left") {
            if (x === 0) e += 1;
            if (x === w - 1) e -= 1.5;
          } else if (f === "top") {
            if (y === 0) e -= 1.5;
            if (y === h - 1) e += 1;
          }
          if (isO) {
            if (
              alpha(k, f, x - 1, y) === false ||
              alpha(k, f, x + 1, y) === false ||
              alpha(k, f, x, y - 1) === false ||
              alpha(k, f, x, y + 1) === false
            ) {
              e -= 1.2;
            }
          } else {
            const a = (xx: number, yy: number) => alpha(ok, f, xx, yy) === true;
            if (!a(x, y)) {
              if (a(x, y - 1)) e -= 3;
              else if (a(x, y - 2)) e -= 1.5;
              if (a(x - 1, y) || a(x + 1, y)) e -= 1;
            }
          }
          const lv = Math.max(-3, Math.min(3, Math.round(g * strength) + Math.round(e * strength)));
          if (!lv) continue;
          const r0 = buf[o];
          const g0 = buf[o + 1];
          const b0 = buf[o + 2];
          const isSkin = Math.abs(r0 - sk[0]) + Math.abs(g0 - sk[1]) + Math.abs(b0 - sk[2]) < 70;
          const c = tone([r0, g0, b0], lv, isSkin);
          buf[o] = c[0];
          buf[o + 1] = c[1];
          buf[o + 2] = c[2];
        }
      }
    }
  }
}

export const SHADE_STRENGTH = { none: 0, soft: 0.55, rich: 1 } as const;
