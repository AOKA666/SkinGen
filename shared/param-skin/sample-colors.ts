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
  /** Helmet crown / dome (often red); may differ from faceplate. */
  crown: Rgb | null;
  /** Faceplate / mask (often gold). */
  faceplate: Rgb | null;
  accent: Rgb | null;
  glow: Rgb | null;
  legs: Rgb | null;
  bounds: { x0: number; y0: number; x1: number; y1: number } | null;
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

function cornerBackground(img: RgbaBuffer): Rgb {
  const w = img.width;
  const h = img.height;
  const pts: Rgb[] = [];
  const push = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    if (img.data[i + 3] < 200) return;
    pts.push([img.data[i], img.data[i + 1], img.data[i + 2]]);
  };
  for (let dy = 0; dy < 6; dy++) {
    for (let dx = 0; dx < 6; dx++) {
      push(dx, dy);
      push(w - 1 - dx, dy);
      push(dx, h - 1 - dy);
      push(w - 1 - dx, h - 1 - dy);
    }
  }
  // Also sample top strip center (viewer title bars often sit there).
  for (let x = Math.floor(w * 0.2); x < Math.floor(w * 0.8); x += Math.max(1, Math.floor(w / 40))) {
    for (let y = 0; y < Math.max(4, Math.floor(h * 0.04)); y++) push(x, y);
  }
  return mean(pts) || [0, 0, 0];
}

function farFromBg(c: Rgb, bg: Rgb): boolean {
  return dist(c, bg) >= 32;
}

/**
 * Foreground character bounds via coarse occupancy + largest blob.
 * Avoids title bars / page chrome and top padding deciding the sample box.
 * Returns normalized [0,1] box or null if no usable figure is found.
 */
export function findCharacterBounds(img: RgbaBuffer): { x0: number; y0: number; x1: number; y1: number } | null {
  const w = img.width;
  const h = img.height;
  if (w < 8 || h < 8) return null;
  const bg = cornerBackground(img);
  const bgL = lum(bg);

  // Coarse grid keeps the scan cheap and avoids the old step-grid x1 miss bug.
  const gw = Math.min(96, Math.max(24, Math.floor(w / 8)));
  const gh = Math.min(128, Math.max(32, Math.floor(h / 8)));
  const cellW = w / gw;
  const cellH = h / gh;
  const occ = new Uint8Array(gw * gh);
  const satScore = new Float32Array(gw * gh);

  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      const x0 = Math.floor(gx * cellW);
      const y0 = Math.floor(gy * cellH);
      const x1 = Math.min(w, Math.floor((gx + 1) * cellW));
      const y1 = Math.min(h, Math.floor((gy + 1) * cellH));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 3));
      const stepY = Math.max(1, Math.floor((y1 - y0) / 3));
      let hits = 0;
      let samples = 0;
      let satAcc = 0;
      for (let y = y0; y < y1; y += stepY) {
        for (let x = x0; x < x1; x += stepX) {
          const i = (y * w + x) * 4;
          if (img.data[i + 3] < 200) continue;
          samples++;
          const c: Rgb = [img.data[i], img.data[i + 1], img.data[i + 2]];
          const L = lum(c);
          const s = sat(c);
          // Dark chrome on dark bg, or near-bg wash, is not the figure.
          if (!farFromBg(c, bg)) continue;
          if (bgL < 60 && L < 40 && s < 0.22) continue;
          // Pale UI text / light panels on light pages: need some chroma or mid tone.
          if (bgL > 180 && L > 200 && s < 0.12) continue;
          hits++;
          satAcc += s;
        }
      }
      if (samples > 0 && hits / samples >= 0.28) {
        const meanSat = satAcc / Math.max(1, hits);
        // On light pages, unsaturated UI text/chrome is not the figure unless very dense
        // (gray knight plates are dense blocks). Armored heroes keep chroma.
        if (bgL > 160 && meanSat < 0.1 && hits / samples < 0.55) continue;
        if (bgL < 80 && meanSat < 0.06) continue;
        const idx = gy * gw + gx;
        occ[idx] = 1;
        satScore[idx] = meanSat;
      }
    }
  }

  // Connected components (4-connected); prefer tall saturated character blobs over thin chrome bars.
  const seen = new Uint8Array(gw * gh);
  type Blob = { cells: number[]; minX: number; maxX: number; minY: number; maxY: number; sat: number };
  const blobs: Blob[] = [];
  const stack: number[] = [];

  for (let i = 0; i < occ.length; i++) {
    if (!occ[i] || seen[i]) continue;
    stack.length = 0;
    stack.push(i);
    seen[i] = 1;
    const cells: number[] = [];
    let minX = gw, maxX = 0, minY = gh, maxY = 0, satSum = 0;
    while (stack.length) {
      const cur = stack.pop()!;
      cells.push(cur);
      const cx = cur % gw;
      const cy = (cur / gw) | 0;
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;
      satSum += satScore[cur];
      const nbs = [cur - 1, cur + 1, cur - gw, cur + gw];
      for (const n of nbs) {
        if (n < 0 || n >= occ.length) continue;
        const nx = n % gw;
        const ny = (n / gw) | 0;
        if (Math.abs(nx - cx) + Math.abs(ny - cy) !== 1) continue;
        if (!occ[n] || seen[n]) continue;
        seen[n] = 1;
        stack.push(n);
      }
    }
    blobs.push({ cells, minX, maxX, minY, maxY, sat: satSum / cells.length });
  }

  if (!blobs.length) return null;

  const scoreBlob = (b: Blob): number => {
    const bw = (b.maxX - b.minX + 1) / gw;
    const bh = (b.maxY - b.minY + 1) / gh;
    const area = b.cells.length / (gw * gh);
    const aspect = bh / Math.max(0.01, bw);
    // Reject thin title bars / page chrome strips.
    if (bh < 0.12 || bw < 0.06) return -1;
    if (bh < 0.2 && bw > 0.7) return -1; // wide short bar
    if (area < 0.015) return -1;
    // Prefer standing figures: taller than wide, decent area, some chroma.
    let s = area * 4 + Math.min(aspect, 3) * 0.35 + b.sat * 0.8;
    // Prefer blobs that are not glued to the very top edge alone (title bar).
    if (b.minY === 0 && bh < 0.25) s -= 1.5;
    // Prefer roughly centered horizontally for single-character uploads.
    const mid = (b.minX + b.maxX) / 2 / gw;
    s -= Math.abs(mid - 0.5) * 0.25;
    return s;
  };

  let best: Blob | null = null;
  let bestScore = -1;
  for (const b of blobs) {
    const s = scoreBlob(b);
    if (s > bestScore) {
      bestScore = s;
      best = b;
    }
  }
  if (!best || bestScore < 0) return null;

  // If the winning blob spans most of the width (side-by-side compare shots),
  // split into left/right halves and keep the half with stronger chroma / figure density.
  let use = best;
  const wide = (best.maxX - best.minX + 1) / gw >= 0.7;
  // Side-by-side Lock compare shots are landscape; single-character uploads are portrait.
  const landscape = w > h * 1.12;
  if (wide && landscape) {
    const mid = ((best.minX + best.maxX) / 2) | 0;
    const halves = [
      { minX: best.minX, maxX: mid, minY: best.minY, maxY: best.maxY, cells: best.cells.filter((c) => (c % gw) <= mid), sat: 0 },
      { minX: mid + 1, maxX: best.maxX, minY: best.minY, maxY: best.maxY, cells: best.cells.filter((c) => (c % gw) > mid), sat: 0 },
    ];
    for (const hlf of halves) {
      if (!hlf.cells.length) continue;
      hlf.sat = hlf.cells.reduce((a, c) => a + satScore[c], 0) / hlf.cells.length;
      // denser columns near a standing figure beat sparse UI.
      const colDense = hlf.cells.length / Math.max(1, (hlf.maxX - hlf.minX + 1) * (hlf.maxY - hlf.minY + 1));
      (hlf as { score?: number }).score = hlf.sat * 2 + colDense * 3 + (hlf.maxY - hlf.minY) / gh;
    }
    halves.sort((a, b) => ((b as { score?: number }).score || 0) - ((a as { score?: number }).score || 0));
    if (halves[0] && halves[0].cells.length >= 12) {
      // recompute tight bbox from cells only
      let minX = gw, maxX = 0, minY = gh, maxY = 0;
      for (const c of halves[0].cells) {
        const cx = c % gw; const cy = (c / gw) | 0;
        if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
      }
      use = { cells: halves[0].cells, minX, maxX, minY, maxY, sat: halves[0].sat };
    }
  }

  // Pad a little so crown / hands are inside the box.
  const padX = Math.max(1, Math.floor((use.maxX - use.minX + 1) * 0.06));
  const padY = Math.max(1, Math.floor((use.maxY - use.minY + 1) * 0.04));
  let gx0 = clamp(use.minX - padX, 0, gw - 1);
  let gy0 = clamp(use.minY - padY, 0, gh - 1);
  let gx1 = clamp(use.maxX + padX + 1, gx0 + 1, gw);
  let gy1 = clamp(use.maxY + padY + 1, gy0 + 1, gh);

  const x0 = gx0 / gw;
  const y0 = gy0 / gh;
  const x1 = gx1 / gw;
  const y1 = gy1 / gh;
  if (x1 - x0 < 0.1 || y1 - y0 < 0.16) return null;
  return { x0, y0, x1, y1 };
}

function collectAbs(img: RgbaBuffer, x0: number, y0: number, x1: number, y1: number, bg: Rgb): Rgb[] {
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
      if (L < 18 || L > 250) continue;
      if (!farFromBg(c, bg)) continue;
      out.push(c);
    }
  }
  return out;
}

/** Regions relative to character bounds (nx0.. in 0..1 of the character box). */
function collectInBounds(
  img: RgbaBuffer,
  b: { x0: number; y0: number; x1: number; y1: number },
  nx0: number,
  ny0: number,
  nx1: number,
  ny1: number,
  bg: Rgb,
): Rgb[] {
  const x0 = b.x0 + (b.x1 - b.x0) * nx0;
  const x1 = b.x0 + (b.x1 - b.x0) * nx1;
  const y0 = b.y0 + (b.y1 - b.y0) * ny0;
  const y1 = b.y0 + (b.y1 - b.y0) * ny1;
  return collectAbs(img, x0, y0, x1, y1, bg);
}

/** Mean of samples whose hue sits in [lo,hi] (circular) with enough sat/luma. */
function pickHueBand(cs: Rgb[], lo: number, hi: number, minSat: number, minLum: number): Rgb | null {
  const hit: Rgb[] = [];
  for (const c of cs) {
    const s = sat(c);
    const L = lum(c);
    if (s < minSat || L < minLum || L > 245) continue;
    const h = hue(c);
    let ok = false;
    if (lo <= hi) ok = h >= lo && h <= hi;
    else ok = h >= lo || h <= hi; // wrap, e.g. red 350..25
    if (ok) hit.push(c);
  }
  if (hit.length < 5) return null;
  return mean(hit);
}

function dominantSaturated(cs: Rgb[]): Rgb | null {
  const bins: Rgb[][] = Array.from({ length: 12 }, () => []);
  for (const c of cs) {
    if (sat(c) < 0.18 || lum(c) < 40 || lum(c) > 235) continue;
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
  if (best < 0 || bestN < 5) return mean(cs.filter((c) => sat(c) >= 0.1 && lum(c) >= 40));
  return mean(bins[best]);
}

function accentAwayFrom(cs: Rgb[], primary: Rgb): Rgb | null {
  const ph = hue(primary);
  const candidates = cs.filter((c) => {
    if (dist(c, primary) < 35) return false;
    const s = sat(c);
    const L = lum(c);
    if (s >= 0.22 && hueDist(hue(c), ph) >= 25) return true;
    if (s <= 0.25 && L >= lum(primary) + 18 && L >= 120) return true;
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
  if (h >= 28 && h <= 65 && s >= 0.25 && L >= 90) return true;
  if (s <= 0.25 && L >= 110 && L <= 230 && dist(c, primary) >= 28) return true;
  if (L >= 160 && c[2] >= c[0] - 5 && sat(primary) <= 0.3 && dist(c, primary) >= 25) return true;
  return false;
}

function glowSample(cs: Rgb[], bg: Rgb): Rgb | null {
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

export function detectArmorCues(img: RgbaBuffer): ArmorCueReport {
  const bg = cornerBackground(img);
  const bounds = findCharacterBounds(img);
  const b = bounds || { x0: 0.2, y0: 0.05, x1: 0.8, y1: 0.95 };

  // Sample relative to the character box, not the full canvas.
  const headCs = collectInBounds(img, b, 0.15, 0.0, 0.85, 0.28, bg);
  const crownCs = collectInBounds(img, b, 0.2, 0.0, 0.8, 0.12, bg);
  const faceplateCs = collectInBounds(img, b, 0.22, 0.1, 0.78, 0.26, bg);
  const torsoCs = collectInBounds(img, b, 0.12, 0.26, 0.88, 0.58, bg);
  const chestCs = collectInBounds(img, b, 0.3, 0.32, 0.7, 0.5, bg);
  const legCs = collectInBounds(img, b, 0.15, 0.55, 0.85, 0.98, bg);

  const torso = dominantSaturated(torsoCs);
  const head = dominantSaturated(headCs);
  // Crown: prefer red / warm shell (Iron Man top), not the gold face.
  let crown: Rgb | null =
    pickHueBand(crownCs, 350, 25, 0.28, 55) ||
    pickHueBand(headCs, 350, 25, 0.28, 55) ||
    dominantSaturated(crownCs) ||
    head;
  // Faceplate: gold/brass only — never the cyan chest/eye glow.
  const goldPool = faceplateCs.concat(headCs).concat(torsoCs);
  let faceplate: Rgb | null =
    pickHueBand(goldPool, 28, 65, 0.25, 85) ||
    pickHueBand(goldPool, 20, 70, 0.2, 70);
  if (!faceplate) {
    const alt = accentAwayFrom(goldPool, crown || torso || [128, 128, 128]);
    if (alt) {
      const ah = hue(alt);
      // Reject cool cyan/blue glow (arc reactor / eyes) as a faceplate.
      if (!(ah >= 160 && ah <= 250)) faceplate = alt;
    }
  }
  if (!faceplate && torso) {
    const fromTorso = accentAwayFrom(torsoCs, torso);
    if (fromTorso) {
      const ah = hue(fromTorso);
      if (ah >= 20 && ah <= 70) faceplate = fromTorso;
    }
  }
  if (!faceplate) faceplate = dominantSaturated(faceplateCs);
  // Snap roles: redder → crown, golder → faceplate.
  if (crown && faceplate) {
    const ch = hue(crown);
    const fh = hue(faceplate);
    const crownIsGold = ch >= 28 && ch <= 65 && sat(crown) >= 0.25;
    const faceIsRed = (fh <= 25 || fh >= 350) && sat(faceplate) >= 0.25;
    if (crownIsGold && faceIsRed) {
      const tmp = crown; crown = faceplate; faceplate = tmp;
    } else if (crownIsGold) {
      const red = pickHueBand(crownCs.concat(torsoCs), 350, 25, 0.3, 50);
      if (red) {
        faceplate = crown;
        crown = red;
      }
    }
  }
  // Brighten dull gold so the faceplate reads metal, not brown shell.
  if (faceplate) {
    const fh = hue(faceplate);
    if (fh >= 28 && fh <= 65 && sat(faceplate) >= 0.2 && lum(faceplate) < 170) {
      const lift = Math.min(1.4, 180 / Math.max(1, lum(faceplate)));
      faceplate = [
        Math.min(255, Math.round(faceplate[0] * lift)),
        Math.min(255, Math.round(faceplate[1] * lift)),
        Math.min(255, Math.round(faceplate[2] * lift)),
      ];
    }
  }
  const legs = dominantSaturated(legCs);
  const accent = torso ? accentAwayFrom(torsoCs.concat(headCs), torso) : null;
  const glow = glowSample(chestCs, bg) || glowSample(torsoCs, bg);

  const headLooksLikeSkin = !!(head && looksLikeSkin(head));
  const torsoLooksLikeSkin = !!(torso && looksLikeSkin(torso));
  // Helmet faceplates are often brighter/gold than the torso shell; allow a wider
  // distance or a crown that still shares the armor hue family.
  const headMatchesTorso = !!(
    torso &&
    !headLooksLikeSkin &&
    ((head && dist(torso, head) < 115) ||
      (crown && dist(torso, crown) < 110) ||
      (head && crown && hueDist(hue(crown), hue(torso)) < 45 && dist(torso, crown) < 130))
  );
  const hasMetallicAccent = !!(
    (accent && torso && isMetallicAccent(accent, torso)) ||
    (faceplate && crown && isMetallicAccent(faceplate, crown))
  );
  const hasChestGlow = !!glow;
  const legsMatchTorso = !!(torso && legs && dist(torso, legs) < 95 && !looksLikeSkin(legs));

  let score = 0;
  if (headMatchesTorso) score += 2;
  if (hasMetallicAccent) score += 2;
  if (hasChestGlow) score += 2;
  if (legsMatchTorso) score += 1;
  if (torso && !torsoLooksLikeSkin && sat(torso) >= 0.25) score += 1;
  if (headLooksLikeSkin && torso && head && dist(torso, head) >= 55) score -= 3;

  const shouldUpgradeArmor =
    score >= 4 && headMatchesTorso && (hasMetallicAccent || hasChestGlow) && !headLooksLikeSkin;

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
    crown,
    faceplate: faceplate || accent,
    accent: accent || faceplate,
    glow,
    legs,
    bounds,
  };
}

function applyArmorUpgrade(out: SkinSpec, cues: ArmorCueReport): void {
  const plate = cues.torso ? toHex(cues.torso) : out.top.color;
  const trim = cues.accent ? toHex(cues.accent) : cues.faceplate ? toHex(cues.faceplate) : out.top.accent;
  const glow = cues.glow ? toHex(cues.glow) : out.top.extra;
  const crown = cues.crown ? toHex(cues.crown) : plate;
  const faceplate = cues.faceplate ? toHex(cues.faceplate) : trim;

  out.top.style = "armor";
  out.top.color = plate;
  out.top.accent = trim;
  out.top.extra = glow;
  out.top.detail = cues.hasChestGlow || cues.hasMetallicAccent ? "emblem" : out.top.detail === "plain" ? "stripes" : out.top.detail;

  out.hat.style = "helmet";
  out.hat.color = crown;
  out.hat.color2 = faceplate;
  out.hair.style = "none";
  out.mouth = "none";
  if (cues.glow) out.eyes.color = glow;

  if (out.bottom.style === "skirt") out.bottom.style = "jeans";
  out.bottom.color = plate;
  out.bottom.accent = trim;
  out.shoes.style =
    out.shoes.style === "barefoot" ? "boot" : out.shoes.style === "sneaker" || out.shoes.style === "loafer" ? "boot" : out.shoes.style;
  out.shoes.color = trim;
  if (out.shade === "none") out.shade = "rich";
  if (out.texture === "none") out.texture = "mid";
}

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
  const canLiftCasual = casualTop || (out.top.style === "jacket" && !cues.headLooksLikeSkin);

  if (cues.shouldUpgradeArmor && canLiftCasual) {
    applyArmorUpgrade(out, cues);
  } else if (alreadyArmor) {
    if (cues.crown) out.hat.color = toHex(cues.crown);
    if (cues.faceplate) out.hat.color2 = toHex(cues.faceplate);
    if (cues.head && !cues.headLooksLikeSkin && (out.hat.style === "none" || out.hat.style === "cap") && cues.headMatchesTorso) {
      out.hat.style = "helmet";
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
  } else if (cues.head && out.hair.style !== "none" && !cues.headLooksLikeSkin && sat(cues.head) > 0.15) {
    if (!cues.headMatchesTorso) out.hair.color = toHex(cues.head);
  }

  return out;
}
