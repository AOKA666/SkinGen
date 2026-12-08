import type { SkinSpec } from "./types";
import { hex as toHex } from "./uv";

export type RgbaBuffer = { width: number; height: number; data: Uint8Array | Uint8ClampedArray };

type Rgb = [number, number, number];

export type ArmorCueReport = {
  headMatchesTorso: boolean;
  headLooksLikeSkin: boolean;
  torsoLooksLikeSkin: boolean;
  hasMetallicAccent: boolean;
  hasChestGlow: boolean;
  legsMatchTorso: boolean;
  score: number;
  shouldUpgradeArmor: boolean;
  torso: Rgb | null;
  head: Rgb | null;
  accent: Rgb | null;
  glow: Rgb | null;
  legs: Rgb | null;
};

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

/** Typical photo skin: warm hue, moderate sat, mid luminance, R≥G≥B-ish. */
function looksLikeSkin(c: Rgb): boolean {
  const h = hue(c);
  const s = sat(c);
  const L = lum(c);
  if (L < 70 || L > 230) return false;
  if (s < 0.12 || s > 0.62) return false;
  if (h < 8 || h > 55) return false;
  if (c[0] + 8 < c[1]) return false;
  if (c[2] > c[1] + 25) return false;
  return true;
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

function cornerBackground(img: RgbaBuffer): Rgb | null {
  const w = img.width;
  const h = img.height;
  const pts: Rgb[] = [];
  const push = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    if (img.data[i + 3] < 200) return;
    pts.push([img.data[i], img.data[i + 1], img.data[i + 2]]);
  };
  for (const [x, y] of [
    [2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3],
    [Math.floor(w / 2), 2], [2, Math.floor(h / 2)],
  ] as const) push(x, y);
  return mean(pts);
}

function farFromBg(c: Rgb, bg: Rgb | null): boolean {
  if (!bg) return true;
  return dist(c, bg) >= 28;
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

/** Dominant saturated hue cluster (12 bins). Prefer mid-bright plates. */
function dominantSaturated(cs: Rgb[]): Rgb | null {
  const bins: Rgb[][] = Array.from({ length: 12 }, () => []);
  for (const c of cs) {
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
  if (best < 0 || bestN < 6) return mean(cs.filter((c) => sat(c) >= 0.12 && lum(c) >= 45));
  return mean(bins[best]);
}

function accentAwayFrom(cs: Rgb[], primary: Rgb): Rgb | null {
  const ph = hue(primary);
  // Gold/colored trim OR brighter steel/silver plates away from the primary wash.
  const candidates = cs.filter((c) => {
    if (dist(c, primary) < 35) return false;
    const s = sat(c);
    const L = lum(c);
    if (s >= 0.22 && hueDist(hue(c), ph) >= 25) return true;
    if (s <= 0.25 && L >= lum(primary) + 18 && L >= 120) return true; // steel highlight
    return false;
  });
  if (candidates.length < 5) return null;
  candidates.sort((a, b) => lum(b) * (0.5 + sat(b)) - lum(a) * (0.5 + sat(a)));
  return mean(candidates.slice(0, Math.min(30, candidates.length)));
}

function isMetallicAccent(c: Rgb, primary: Rgb): boolean {
  const h = hue(c);
  const s = sat(c);
  const L = lum(c);
  // Gold / brass
  if (h >= 28 && h <= 65 && s >= 0.25 && L >= 90) return true;
  // Silver / steel
  if (s <= 0.25 && L >= 110 && L <= 230 && dist(c, primary) >= 28) return true;
  // Cool steel highlight (pale blue-white) over a gray/blue plate.
  if (L >= 160 && c[2] >= c[0] - 5 && sat(primary) <= 0.3 && dist(c, primary) >= 25) return true;
  return false;
}

function glowSample(cs: Rgb[], bg: Rgb | null = null): Rgb | null {
  const scored = cs.filter((c) => {
    if (!farFromBg(c, bg)) return false;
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

/** Bright glow concentrated on the chest band (arc reactor / chest lamp). */
function chestGlowSample(img: RgbaBuffer, bg: Rgb | null = null): Rgb | null {
  const chest = collect(img, 0.35, 0.32, 0.65, 0.52);
  const glow = glowSample(chest, bg);
  if (!glow) return null;
  // Require the chest glow to be locally brighter than the surrounding torso wash.
  const torso = dominantSaturated(collect(img, 0.25, 0.28, 0.75, 0.62));
  if (torso && lum(glow) < lum(torso) + 18 && sat(glow) < 0.2) return null;
  return glow;
}

export function detectArmorCues(img: RgbaBuffer): ArmorCueReport {
  const bg = cornerBackground(img);
  const torsoCs = collect(img, 0.25, 0.25, 0.75, 0.65).filter((c) => farFromBg(c, bg));
  const headCs = collect(img, 0.3, 0.02, 0.7, 0.3).filter((c) => farFromBg(c, bg));
  const faceCs = collect(img, 0.36, 0.1, 0.64, 0.26).filter((c) => farFromBg(c, bg));
  const legCs = collect(img, 0.28, 0.55, 0.72, 0.95).filter((c) => farFromBg(c, bg));

  const torso = dominantSaturated(torsoCs);
  const head = dominantSaturated(headCs) || dominantSaturated(faceCs);
  const legs = dominantSaturated(legCs);
  const accent = torso ? accentAwayFrom(torsoCs.concat(headCs), torso) : null;
  const glow = chestGlowSample(img, bg) || glowSample(torsoCs.concat(faceCs), bg);

  const headLooksLikeSkin = !!(head && looksLikeSkin(head));
  const torsoLooksLikeSkin = !!(torso && looksLikeSkin(torso));
  const headMatchesTorso = !!(torso && head && dist(torso, head) < 85 && !headLooksLikeSkin);
  const hasMetallicAccent = !!(accent && torso && isMetallicAccent(accent, torso));
  const hasChestGlow = !!glow;
  const legsMatchTorso = !!(torso && legs && dist(torso, legs) < 90 && !looksLikeSkin(legs));

  let score = 0;
  if (headMatchesTorso) score += 2;
  if (hasMetallicAccent) score += 2;
  if (hasChestGlow) score += 2;
  if (legsMatchTorso) score += 1;
  if (torso && !torsoLooksLikeSkin && sat(torso) >= 0.28) score += 1;
  // Strong negative: bare skin face over a different-colored shirt.
  if (headLooksLikeSkin && torso && head && dist(torso, head) >= 55) score -= 3;

  // Upgrade only with clear multi-cue armor evidence.
  const shouldUpgradeArmor =
    score >= 4 &&
    headMatchesTorso &&
    (hasMetallicAccent || hasChestGlow) &&
    !headLooksLikeSkin;

  return {
    headMatchesTorso,
    headLooksLikeSkin,
    torsoLooksLikeSkin,
    hasMetallicAccent,
    hasChestGlow,
    legsMatchTorso,
    score,
    shouldUpgradeArmor,
    torso,
    head,
    accent,
    glow,
    legs,
  };
}

function applyArmorUpgrade(out: SkinSpec, cues: ArmorCueReport): void {
  const plate = cues.torso ? toHex(cues.torso) : out.top.color;
  const trim = cues.accent ? toHex(cues.accent) : out.top.accent;
  const glow = cues.glow ? toHex(cues.glow) : out.top.extra;

  out.top.style = "armor";
  out.top.color = plate;
  out.top.accent = trim;
  out.top.extra = glow;
  out.top.detail = cues.hasChestGlow || cues.hasMetallicAccent ? "emblem" : out.top.detail === "plain" ? "stripes" : out.top.detail;

  out.hat.style = "helmet";
  out.hat.color = cues.head ? toHex(cues.head) : plate;
  out.hat.color2 = trim;
  out.hair.style = "none";
  out.mouth = "none";
  if (cues.glow) out.eyes.color = glow;

  if (out.bottom.style === "skirt") out.bottom.style = "jeans";
  out.bottom.color = plate;
  out.bottom.accent = trim;
  out.shoes.style = out.shoes.style === "barefoot" ? "boot" : out.shoes.style === "sneaker" || out.shoes.style === "loafer" ? "boot" : out.shoes.style;
  out.shoes.color = trim;
  if (out.shade === "none") out.shade = "rich";
  if (out.texture === "none") out.texture = "mid";
}

/**
 * Refine a sanitized SkinSpec using the reference image:
 * - always best-effort region colors
 * - when armor cues are strong, lift collapsed casual clothes (tshirt/hoodie/…) into armor+helmet+emblem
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

  const cues = detectArmorCues(img);

  if (cues.torso) {
    out.top.color = toHex(cues.torso);
    if (cues.accent) out.top.accent = toHex(cues.accent);
  }
  if (cues.legs) out.bottom.color = toHex(cues.legs);
  if (cues.glow) out.top.extra = toHex(cues.glow);

  const casualTop = out.top.style === "tshirt" || out.top.style === "hoodie" || out.top.style === "sailor";
  const alreadyArmor = out.top.style === "armor";
  // Do not turn a jacket/robe with a skin face into armor (preserves long-coat likeness).
  const canLiftCasual = casualTop || (out.top.style === "jacket" && !cues.headLooksLikeSkin);

  if (cues.shouldUpgradeArmor && canLiftCasual) {
    applyArmorUpgrade(out, cues);
  } else if (alreadyArmor) {
    // Reinforce existing armor without requiring the full upgrade gate.
    if (cues.head && !cues.headLooksLikeSkin && (out.hat.style === "none" || out.hat.style === "cap") && cues.headMatchesTorso) {
      out.hat.style = "helmet";
      out.hat.color = toHex(cues.head);
      out.hat.color2 = out.top.accent;
      out.hair.style = "none";
      out.mouth = "none";
    }
    if (cues.glow) {
      out.top.extra = toHex(cues.glow);
      out.eyes.color = toHex(cues.glow);
      if (out.top.detail === "plain") out.top.detail = "emblem";
    }
    if (out.bottom.style === "skirt") out.bottom.style = "jeans";
    out.bottom.color = out.top.color;
    out.bottom.accent = out.top.accent;
    out.shoes.color = out.top.accent;
    if (out.shoes.style === "sneaker" || out.shoes.style === "loafer") out.shoes.style = "boot";
  } else if (cues.head && out.hair.style !== "none" && cues.headLooksLikeSkin === false && sat(cues.head) > 0.15) {
    // Non-armor: saturated head sample may still be hair dye.
    if (!cues.headMatchesTorso) out.hair.color = toHex(cues.head);
  }

  return out;
}
