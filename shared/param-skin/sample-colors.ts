import type { SkinSpec } from "./types";
import { hex as toHex } from "./uv";

export type RgbaBuffer = { width: number; height: number; data: Uint8Array | Uint8ClampedArray };

type Rgb = [number, number, number];

function clamp(n: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, n));
}

function dist(a: Rgb, b: Rgb): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function sat(c: Rgb): number {
  const mx = Math.max(c[0], c[1], c[2]);
  const mn = Math.min(c[0], c[1], c[2]);
  return mx === 0 ? 0 : (mx - mn) / mx;
}

function lum(c: Rgb): number {
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

function hue(c: Rgb): number {
  const r = c[0] / 255;
  const g = c[1] / 255;
  const b = c[2] / 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  if (d < 1e-6) return 0;
  let h = 0;
  if (mx === r) h = ((g - b) / d) % 6;
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return h;
}

function hueDist(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function collect(img: RgbaBuffer, x0: number, y0: number, x1: number, y1: number): Rgb[] {
  const w = img.width;
  const h = img.height;
  const xa = clamp(Math.floor(x0 * w), 0, w - 1);
  const xb = clamp(Math.ceil(x1 * w), xa + 1, w);
  const ya = clamp(Math.floor(y0 * h), 0, h - 1);
  const yb = clamp(Math.ceil(y1 * h), ya + 1, h);
  const stepY = Math.max(1, Math.floor((yb - ya) / 64));
  const stepX = Math.max(1, Math.floor((xb - xa) / 64));
  const out: Rgb[] = [];
  for (let y = ya; y < yb; y += stepY) {
    for (let x = xa; x < xb; x += stepX) {
      const i = (y * w + x) * 4;
      if (img.data[i + 3] < 200) continue;
      const c: Rgb = [img.data[i], img.data[i + 1], img.data[i + 2]];
      const L = lum(c);
      if (L < 20 || L > 248) continue;
      out.push(c);
    }
  }
  return out;
}

function mean(cs: Rgb[]): Rgb | null {
  if (!cs.length) return null;
  const acc: Rgb = [0, 0, 0];
  for (const c of cs) {
    acc[0] += c[0];
    acc[1] += c[1];
    acc[2] += c[2];
  }
  return [Math.round(acc[0] / cs.length), Math.round(acc[1] / cs.length), Math.round(acc[2] / cs.length)];
}

/** Dominant saturated hue cluster (12 bins). */
function dominantSaturated(cs: Rgb[]): Rgb | null {
  const bins: Rgb[][] = Array.from({ length: 12 }, () => []);
  for (const c of cs) {
    // Prefer mid-bright suit plates; skip near-black photo backdrop / deep shade.
    if (sat(c) < 0.22 || lum(c) < 45 || lum(c) > 235) continue;
    const b = Math.min(11, Math.floor(hue(c) / 30));
    bins[b].push(c);
  }
  let best = -1;
  let bestN = 0;
  for (let i = 0; i < bins.length; i++) {
    if (bins[i].length > bestN) {
      bestN = bins[i].length;
      best = i;
    }
  }
  if (best < 0 || bestN < 6) return mean(cs.filter((c) => sat(c) >= 0.12));
  return mean(bins[best]);
}

function accentAwayFrom(cs: Rgb[], primary: Rgb): Rgb | null {
  const ph = hue(primary);
  const candidates = cs.filter((c) => sat(c) >= 0.22 && hueDist(hue(c), ph) >= 25 && dist(c, primary) >= 45);
  if (candidates.length < 5) return null;
  // Prefer brighter accents (gold / trim) over darker shadows.
  candidates.sort((a, b) => lum(b) * sat(b) - lum(a) * sat(a));
  return mean(candidates.slice(0, Math.min(30, candidates.length)));
}

function glowSample(cs: Rgb[]): Rgb | null {
  const scored = cs.filter((c) => {
    const L = lum(c);
    const s = sat(c);
    if (L > 210 && s < 0.4) return true;
    if (L > 150 && c[2] > c[0] + 15 && c[2] > 130) return true;
    return false;
  });
  if (scored.length < 4) return null;
  scored.sort((a, b) => lum(b) - lum(a));
  return mean(scored.slice(0, Math.min(24, scored.length)));
}

/**
 * Refine a sanitized SkinSpec using coarse region colors from the reference image.
 * Only overrides hex colors (and lightly reinforces armor cues already present).
 */
export function refineSpecColorsFromImage(spec: SkinSpec, img: RgbaBuffer): SkinSpec {
  const out: SkinSpec = {
    ...spec,
    hair: { ...spec.hair },
    eyes: { ...spec.eyes },
    hat: { ...spec.hat },
    top: { ...spec.top },
    bottom: { ...spec.bottom },
    socks: { ...spec.socks },
    shoes: { ...spec.shoes },
  };

  const torsoCs = collect(img, 0.25, 0.25, 0.75, 0.65);
  const headCs = collect(img, 0.3, 0.02, 0.7, 0.3);
  const legCs = collect(img, 0.28, 0.55, 0.72, 0.95);
  const allCs = torsoCs.concat(headCs, legCs);

  const torso = dominantSaturated(torsoCs);
  const head = dominantSaturated(headCs);
  const legs = dominantSaturated(legCs);
  if (torso) {
    out.top.color = toHex(torso);
    const accent = accentAwayFrom(torsoCs.concat(headCs), torso);
    if (accent) out.top.accent = toHex(accent);
  }
  if (legs) out.bottom.color = toHex(legs);
  if (head) {
    if (out.hat.style === "helmet" || out.top.style === "armor") {
      out.hat.color = toHex(head);
      if (out.top.accent) out.hat.color2 = out.top.accent;
    } else if (out.hair.style !== "none" && sat(head) > 0.15) {
      out.hair.color = toHex(head);
    }
  }
  const glow = glowSample(allCs);
  if (glow) {
    out.top.extra = toHex(glow);
    if (out.top.style === "armor") {
      out.eyes.color = toHex(glow);
      if (out.top.detail === "plain") out.top.detail = "emblem";
    }
  }
  if (out.top.style === "armor") {
    if ((out.hat.style === "none" || out.hat.style === "cap") && torso && head && dist(torso, head) < 90) {
      out.hat.style = "helmet";
      out.hat.color = toHex(head);
      out.hat.color2 = out.top.accent;
      out.hair.style = "none";
    }
    if (out.bottom.style === "skirt") out.bottom.style = "jeans";
    out.bottom.color = out.top.color;
    out.bottom.accent = out.top.accent;
    out.shoes.color = out.top.accent;
    if (out.shoes.style === "sneaker" || out.shoes.style === "loafer") out.shoes.style = "boot";
  }
  return out;
}
