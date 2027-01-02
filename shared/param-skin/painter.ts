import { paintDesign } from "./design";
import { col as hueCol, makeRamp } from "./lighting";
import { FACES, hash, mix, mul, rgb, rect, type Parts } from "./uv";
import { isFullFaceHelmet, type SkinSpec } from "./types";

export const SIDES = ["front", "back", "right", "left"] as const;

export type Painter = {
  buf: Uint8ClampedArray;
  lock: Uint8Array;
  P: Parts;
  lockOn: boolean;
  skinRgb?: [number, number, number];
  px: (k: string, f: string, x: number, y: number, col: string, nz: number) => void;
  rect: (k: string, f: string, x: number, y: number, w: number, h: number, col: string, nz: number) => void;
  fill: (k: string, f: string, col: string, nz: number) => void;
  clear: (k: string, f: string) => void;
  clearRect: (k: string, f: string, x: number, y: number, w: number, h: number) => void;
  pat: (
    k: string,
    f: string,
    rows: string[],
    map: Record<string, string | undefined>,
    nz: number,
    ox?: number,
    oy?: number,
  ) => void;
  dims: (k: string, f: string) => [number, number];
};

/** Face-local coordinates: x runs left to right and y top to bottom, as seen from outside the box. */
export function Painter(P: Parts, seed: number, amp: number): Painter {
  const buf = new Uint8ClampedArray(16384);
  const lock = new Uint8Array(4096);
  const api: Painter = {
    buf,
    lock,
    P,
    lockOn: false,
    px: () => {},
    rect: () => {},
    fill: () => {},
    clear: () => {},
    clearRect: () => {},
    pat: () => {},
    dims: () => [0, 0],
  };
  const dims = (k: string, f: string): [number, number] => {
    const r = rect(P[k as keyof Parts], f);
    return [r[2], r[3]];
  };
  function px(k: string, f: string, x: number, y: number, col: string, nz: number) {
    const r = rect(P[k as keyof Parts], f);
    if (x < 0 || y < 0 || x >= r[2] || y >= r[3]) return;
    const i = ((r[1] + y) * 64 + r[0] + x) * 4;
    // Face features (and other lockOn paints) stay put; hair/clothes must not overwrite them.
    if (lock[i >> 2] && !api.lockOn) return;
    let c = rgb(col) as number[];
    if (nz && amp) {
      const n = (Math.floor(hash(r[0] + x, r[1] + y, seed) * 3) - 1) * amp * nz;
      c = c.map((v) => v + n);
    }
    buf[i] = c[0];
    buf[i + 1] = c[1];
    buf[i + 2] = c[2];
    buf[i + 3] = 255;
    if (api.lockOn) lock[i >> 2] = 1;
  }
  function fillRect(k: string, f: string, x: number, y: number, w: number, h: number, col: string, nz: number) {
    const d = dims(k, f);
    for (let j = y; j < Math.min(y + h, d[1]); j++) {
      for (let i = x; i < Math.min(x + w, d[0]); i++) px(k, f, i, j, col, nz);
    }
  }
  const fill = (k: string, f: string, col: string, nz: number) => fillRect(k, f, 0, 0, 99, 99, col, nz);
  function clearRect(k: string, f: string, x: number, y: number, w: number, h: number) {
    const r = rect(P[k as keyof Parts], f);
    for (let j = Math.max(0, y); j < Math.min(r[3], y + h); j++) {
      for (let i = Math.max(0, x); i < Math.min(r[2], x + w); i++) {
        const idx = (r[1] + j) * 64 + r[0] + i;
        const o = idx * 4;
        buf[o] = 0;
        buf[o + 1] = 0;
        buf[o + 2] = 0;
        buf[o + 3] = 0;
        lock[idx] = 0;
      }
    }
  }
  function clear(k: string, f: string) {
    const r = rect(P[k as keyof Parts], f);
    clearRect(k, f, 0, 0, r[2], r[3]);
  }
  function pat(
    k: string,
    f: string,
    rows: string[],
    map: Record<string, string | undefined>,
    nz: number,
    ox?: number,
    oy?: number,
  ) {
    rows.forEach((row, y) =>
      [...row].forEach((ch, x) => {
        if (map[ch]) px(k, f, x + (ox || 0), y + (oy || 0), map[ch] as string, nz);
      }),
    );
  }
  api.px = px;
  api.rect = fillRect;
  api.fill = fill;
  api.clear = clear;
  api.clearRect = clearRect;
  api.pat = pat;
  api.dims = dims;
  return api;
}

/** Hair coverage in rows from the top: f = front, b = back, s = side (index 0 = back edge, 7 = front edge). */
const HAIR: Record<string, { f: number[]; b: number[]; s: number[] }> = {
  // Short: clean forehead hairline (leaves brows/eyes visible) + natural tapered nape at back & sideburns.
  short: { f: [3, 2, 2, 1, 1, 2, 2, 3], b: [4, 5, 6, 6, 6, 6, 5, 4], s: [5, 5, 4, 4, 3, 2, 2, 3] },
  // Long: full back/sides on the head box; front keeps a clear face window (eye/mouth rows).
  // Edge columns frame the face without a solid hair helmet over eyes/mouth.
  long: { f: [6, 3, 2, 2, 2, 2, 3, 6], b: [8, 8, 8, 8, 8, 8, 8, 8], s: [8, 8, 8, 8, 7, 6, 5, 4] },
  bob: { f: [6, 3, 3, 2, 2, 3, 3, 6], b: [6, 6, 6, 6, 6, 6, 6, 6], s: [6, 6, 6, 6, 6, 6, 6, 6] },
  spiky: { f: [4, 2, 3, 2, 2, 3, 2, 4], b: [5, 4, 5, 4, 4, 5, 4, 5], s: [5, 4, 3, 3, 3, 3, 3, 4] },
};

function openAnimeFace(S: SkinSpec) {
  return S.photo && S.eyes.style === "anime" && S.hair.style === "long" &&
    S.hat.style === "none" && (!S.hair.bangs || S.hair.bangs === "none");
}

function eyes(p: Painter, S: SkinSpec) {
  const ec = S.eyes.color;
  const st = S.eyes.style;
  const W = S.photo ? mix("#f4f6fb", S.skin, 0.24) : "#f6f8ff";
  const K = "#1c1b26";
  const hr = makeRamp(S.hair.color);
  const darkHair = pixelLum(S.hair.color) < 55;
  const isRoblox = S.subject === "roblox";
  // Isolated Roblox/Lego smiley face pipeline: ONLY activates when explicitly classified as subject="roblox"
  // so pale anime or yellow non-Roblox characters are NEVER contaminated!
  if (isRoblox && st === "round" && !S.glasses) {
    const dotCol = pixelLum(ec) < 95 ? ec : K;
    [2, 5].forEach((x) => p.px("head", "front", x, 3, dotCol, 0));
    return;
  }
  const brow =
    S.hair.style === "none"
      ? mix(S.skin, "#3a2420", 0.50)
      : darkHair
        ? mix(hr.mid, S.skin, 0.22)
        : mix(hr.dark, S.skin, 0.16);
  // A gap between a dark brow and the fringe reads as a hole in the hair.
  // Skip heavy brown brows on bald Roblox/Lego heads (never affects human/anime portraits).
  if (
    !(S.photo?.fringe && S.hair.style === "short" && S.hat.style === "none" && S.top.style !== "bodysuit") &&
    !(isRoblox && S.hair.style === "none") && !openAnimeFace(S)
  ) {
    [1, 2, 5, 6].forEach((x) => p.px("head", "front", x, 3, brow, 0));
  }
  if (st === "normal") {
    const er = makeRamp(ec);
    ([[1, W], [2, er.mid], [5, er.mid], [6, W]] as const).forEach(([x, c]) => p.px("head", "front", x, 4, c, 0));
  } else if (st === "anime") {
    // High-craft 2x2 Minecraft anime eyes: crisp outer catchlight/sclera, deep hue-shifted upper iris,
    // soft lower sclera rim, and luminous jewel lower iris.
    const er = makeRamp(ec);
    const deepIris = mix(er.deep, "#1c1930", 0.45);
    const jewelIris = openAnimeFace(S) ? ec : mix(er.light, "#ffffff", 0.28);
    const softSclera = mix(er.hi, "#eef2ff", 0.62);
    const catchlight = "#f8faff";
    // Top row: outer catchlight, inner deep upper iris/pupil
    p.px("head", "front", 1, 4, catchlight, 0);
    p.px("head", "front", 2, 4, deepIris, 0);
    p.px("head", "front", 5, 4, deepIris, 0);
    p.px("head", "front", 6, 4, catchlight, 0);
    // Bottom row: outer soft tinted sclera, inner bright jewel iris
    p.px("head", "front", 1, 5, softSclera, 0);
    p.px("head", "front", 2, 5, jewelIris, 0);
    p.px("head", "front", 5, 5, jewelIris, 0);
    p.px("head", "front", 6, 5, softSclera, 0);
  } else if (st === "wide") {
    // Expressive cartoon wide eyes: crisp bright white sclera + small dark pupil.
    const sclera = "#f7f9fc";
    const pupil = pixelLum(ec) < 95 ? ec : K;
    [1, 2, 5, 6].forEach((x) => {
      p.px("head", "front", x, 4, sclera, 0);
      p.px("head", "front", x, 5, sclera, 0);
    });
    // Slightly inward-facing 1x2 pupils (classic readable Minecraft cartoon look).
    [2, 5].forEach((x) => {
      p.px("head", "front", x, 4, pupil, 0);
      p.px("head", "front", x, 5, pupil, 0);
    });
  } else {
    [2, 5].forEach((x) => {
      p.px("head", "front", x, 4, K, 0);
      p.px("head", "front", x, 5, K, 0);
    });
  }
}

function mouth(p: Painter, S: SkinSpec) {
  const skRgb = rgb(S.skin);
  const coolSkin = skRgb[2] >= skRgb[0] - 6;
  const isRoblox = S.subject === "roblox";
  const isAnime = S.subject === "anime" || S.eyes.style === "anime";
  const m = ({
    smile: isRoblox ? "#1e2028" : mix(S.skin, "#be555c", isAnime ? 0.48 : 0.72),
    flat: isRoblox ? "#383b44" : mix(S.skin, "#7a4442", isAnime ? 0.42 : 0.65),
    open: isRoblox ? "#b8283e" : "#62222c",
  } as Record<string, string>)[S.mouth];
  if (m) {
    if (isRoblox && S.mouth === "smile" && S.eyes.style === "round" && !S.glasses) {
      // Iconic wide upturned Roblox/Lego smiley curve ONLY when mouth === "smile" (never for open/flat!).
      [2, 3, 4, 5].forEach((x) => p.px("head", "front", x, 6, m, 0));
      [1, 6].forEach((x) => p.px("head", "front", x, 5, mix(S.skin, m, 0.85), 0));
    } else if (isRoblox && S.mouth === "open") {
      // Cheerful open laughing mouth (e.g. Roblox Elliot) without black wide-smile corners!
      [3, 4].forEach((x) => p.px("head", "front", x, 5, "#781828", 0));
      [3, 4].forEach((x) => p.px("head", "front", x, 6, m, 0));
    } else {
      const lipCol = isRoblox
        ? m
        : S.photo && S.mouth !== "open"
          ? mix(S.skin, m, 0.42)
          : m;
      [3, 4].forEach((x) => p.px("head", "front", x, 6, lipCol, 0));
      if (isRoblox && S.mouth === "smile") {
        // Softly tapered dark smile ends at y=6 for Roblox heads using normal/wide eyes.
        [2, 5].forEach((x) => p.px("head", "front", x, 6, mix(S.skin, m, 0.35), 0));
      }
      if (S.mouth === "open") [3, 4].forEach((x) => p.px("head", "front", x, 7, mix("#62222c", S.skin, 0.25), 0));
    }
  }
  const blushTint = coolSkin ? "#d89ad6" : "#ff889e";
  if (S.blush) {
    [1, 6].forEach((x) => p.px("head", "front", x, 6, mix(S.skin, blushTint, 0.44), 0));
    if (isAnime) {
      [2, 5].forEach((x) => p.px("head", "front", x, 6, mix(S.skin, blushTint, 0.16), 0));
    }
  } else if (isAnime && !isRoblox) {
    // Delicate rosy cheek warmth so stylized anime faces stay luminous and alive (never on Roblox/human).
    [1, 6].forEach((x) => p.px("head", "front", x, 6, mix(S.skin, blushTint, 0.20), 0));
  }
}

/**
 * Structured hair strand tone selector using a hue-shifted ramp.
 * Creates alternating glossy/base/shadow vertical strands + a curved specular highlight band.
 */
function hairStrandColor(
  hr: ReturnType<typeof makeRamp>,
  face: string,
  x: number,
  y: number,
  depth: number,
  isOverlay: boolean,
): string {
  // Repeating organic strand rhythm (0 = shadow valley, 1 = base strand, 2 = bright glossy strand)
  const rhythm = face === "front" ? [0, 1, 2, 2, 1, 2, 1, 0] : [0, 1, 2, 1, 0, 2, 1, 0];
  const strand = rhythm[x & 7] ?? 1;
  const isTip = y === depth - 1;
  const isEdge = x === 0 || x === 7;
  // Curved specular sheen halo around y=1..2 (slightly arched across the head)
  const haloY = face === "front" ? (x === 3 || x === 4 ? 1 : 2) : x >= 2 && x <= 5 ? 2 : 1;
  const inHalo = isOverlay && y === haloY && !isEdge;
  const inSubHalo = isOverlay && y === haloY - 1 && strand === 2 && !isEdge;

  if (!isOverlay) {
    // Base layer under headO carries deeper framing depth & shadow crevices.
    if (isTip) return hr.deep;
    return strand === 0 ? hr.deep : strand === 2 ? hr.mid : hr.dark;
  }
  if (inHalo) return strand === 2 ? hr.spec : strand === 1 ? hr.hi : hr.light;
  if (inSubHalo) return hr.hi;
  // On headO.front, lighting.apply() already shades overlay edges; keep outer framing locks luminous
  // so pale silver/white/blonde hair never double-darkens into heavy dark bars beside the face.
  if (face === "front" && isEdge && y >= 3) return y >= 5 ? hr.mid : hr.base;
  if (isTip && depth >= 4) return isEdge ? hr.dark : hr.mid;
  if (isEdge && y >= 3) return y >= 5 ? hr.dark : hr.mid;
  if (y === 0) return strand === 2 ? hr.hi : strand === 1 ? hr.light : hr.base;
  if (y >= 6) return strand === 0 ? hr.dark : hr.mid;
  return strand === 2 ? hr.light : strand === 0 ? hr.mid : hr.base;
}

function hair(p: Painter, S: SkinSpec) {
  const H = HAIR[S.hair.style];
  if (!H) return;
  const c = S.hair.color;
  const hr = makeRamp(c);
  const { deep, dark, mid, light, hi, spec } = hr;
  const tousled = S.photo?.fringe && S.hair.style === "short" && S.hat.style === "none";
  const heroCurl = S.hair.style === "short" && S.top.style === "bodysuit" && S.hat.style === "none";

  // Top of head: layered crown gradient + glossy part highlight.
  p.fill("head", "top", dark, 0.7);
  p.rect("head", "top", 1, 1, 6, 6, c, 0.5);
  p.rect("head", "top", 2, 2, 4, 1, light, 0.3);
  p.rect("head", "top", 2, 3, 4, 1, hi, 0.2);

  if (S.hair.style === "short") {
    // Paint sleek sculpted short hair on the base head so it never inflates into a thick helmet/bucket.
    const prof: Record<string, number[]> = {
      front: heroCurl ? [3, 2, 1, 1, 2, 1, 2, 3] : tousled ? [3, 2, 2, 3, 2, 2, 2, 3] : H.f,
      back: H.b,
      right: H.s,
      left: H.s.slice().reverse(),
    };
    SIDES.forEach((f) =>
      prof[f].forEach((d, x) => {
        for (let y = 0; y < d && y < 8; y++) {
          const isBottom = y === d - 1;
          const isSheen = y === 1 || (f === "back" && y === 2 && x >= 1 && x <= 6);
          const col = isBottom ? dark : isSheen && x % 2 === 1 ? hi : (x + y) % 3 === 0 ? mid : c;
          p.px("head", f, x, y, col, 0.65);
        }
      }),
    );
    // Subtle tapered sideburns down toward ears on front edges.
    if (heroCurl) {
      // Classic small curved spit-curl on forehead without blocking eyes.
      p.px("head", "front", 3, 1, mid, 0);
      p.px("head", "front", 3, 2, c, 0);
      p.px("head", "front", 4, 2, dark, 0);
      // Slight sculpted brow-line volume on outer temples only (skip solid top cube!).
      p.rect("headO", "top", 1, 1, 6, 5, c, 0.6);
      p.rect("headO", "top", 2, 2, 3, 1, hi, 0.25);
      p.px("headO", "top", 0, 2, mid, 0.4);
      p.px("headO", "top", 7, 2, mid, 0.4);
      // Light textured fringe tufts on front (leaves center/brows open and sleek).
      p.px("headO", "front", 0, 0, mid, 0.25);
      p.px("headO", "front", 1, 0, light, 0.25);
      p.px("headO", "front", 2, 0, c, 0.25);
      p.px("headO", "front", 4, 0, hi, 0.25);
      p.px("headO", "front", 5, 0, mid, 0.25);
      p.px("headO", "front", 6, 0, c, 0.25);
      p.px("headO", "front", 3, 1, c, 0.15);
      p.px("headO", "front", 0, 1, dark, 0.15);
      p.px("headO", "front", 7, 1, dark, 0.15);
      // Minimal upper back tuft only — NO heavy horizontal bar across the nape.
      p.rect("headO", "back", 1, 0, 6, 1, mid, 0.4);
      p.px("headO", "back", 2, 1, light, 0.25);
      p.px("headO", "back", 5, 1, c, 0.25);
      p.px("headO", "back", 3, 2, dark, 0.2);
      p.px("headO", "back", 4, 2, c, 0.2);
      // Subtle upper side tufts.
      p.rect("headO", "right", 1, 0, 4, 1, c, 0.35);
      p.rect("headO", "left", 3, 0, 4, 1, c, 0.35);
    } else {
      // Non-hero short hair: light crown + airy fringe accents (no bulbous solid headO cube).
      p.rect("headO", "top", 1, 1, 6, 6, c, 0.6);
      p.rect("headO", "top", 2, 2, 4, 1, light, 0.3);
      p.rect("headO", "top", 2, 3, 4, 1, hi, 0.25);
      for (let x = 0; x < 8; x++) {
        if (x === 0 || x === 7 || x === 2 || x === 4 || x === 5) p.px("headO", "front", x, 0, x % 2 ? hi : light, 0.45);
        if (tousled && (x === 1 || x === 3 || x === 6)) p.px("headO", "front", x, 1, mid, 0.35);
      }
      p.rect("headO", "back", 1, 0, 6, 2, c, 0.55);
      p.px("headO", "back", 2, 1, light, 0.25);
      p.px("headO", "back", 5, 1, light, 0.25);
      p.px("headO", "back", 2, 2, dark, 0.3);
      p.px("headO", "back", 5, 2, dark, 0.3);
      p.rect("headO", "right", 1, 0, 5, 1, c, 0.5);
      p.rect("headO", "left", 2, 0, 5, 1, c, 0.5);
    }
    return;
  }

  // Crown overlay with layered gradient & crisp central specular shine.
  p.fill("head", "top", dark, 0.6);
  p.fill("headO", "top", mid, 0.5);
  p.rect("headO", "top", 1, 1, 6, 6, c, 0.45);
  p.rect("headO", "top", 1, 2, 6, 1, light, 0.25);
  p.rect("headO", "top", 2, 3, 4, 1, hi, 0.15);
  p.rect("headO", "top", 3, 3, 2, 1, spec, 0);
  // Subtle dark outer crown rim for volumetric roundness.
  p.rect("headO", "top", 0, 0, 8, 1, dark, 0.3);
  p.rect("headO", "top", 0, 7, 8, 1, mid, 0.3);

  const prof: Record<string, number[]> = { front: H.f, back: H.b, right: H.s, left: H.s.slice().reverse() };
  SIDES.forEach((f) =>
    prof[f].forEach((d, x) => {
      for (let y = 0; y < d && y < 8; y++) {
        p.px("head", f, x, y, hairStrandColor(hr, f, x, y, d, false), 0.5);
        p.px("headO", f, x, y, hairStrandColor(hr, f, x, y, d, true), 0.45);
      }
    }),
  );

  // Delicate center hair highlight strand & soft forehead framing on long/bob styles
  // (keeps y=4..5 eye window completely clear and leaves (3,1) richly hair-colored).
  if (S.hair.style === "long" || S.hair.style === "bob") {
    p.px("headO", "front", 3, 0, hi, 0);
    p.px("headO", "front", 4, 0, spec, 0);
    p.px("headO", "front", 3, 1, light, 0);
    p.px("headO", "front", 4, 1, hi, 0);
    // Feathery center lock tip at y=2 (above eye/brow line) for anime-grade silhouette.
    if (S.hair.style === "long") {
      if (openAnimeFace(S)) {
        for (const x of [1, 6]) {
          p.px("headO", "front", x, 3, dark, 0);
          p.px("headO", "front", x === 1 ? 2 : 5, 2, mid, 0);
        }
      } else {
        p.px("headO", "front", 3, 2, hi, 0);
        p.px("headO", "front", 4, 2, light, 0);
      }
      // Tapered outer face-framing side-lock tips at y=6 on headO (leaves cheeks/mouth open).
      p.px("headO", "front", 0, 6, deep, 0.2);
      p.px("headO", "front", 7, 6, deep, 0.2);
    }
  }

  // Long: sculpted shaded tips on back + rear side columns (keep front face window open).
  if (S.hair.style === "long") {
    for (let x = 0; x < 8; x++) {
      p.px("headO", "back", x, 7, x % 2 === 0 ? dark : mid, 0.35);
      if (x === 0 || x === 7) p.px("headO", "back", x, 6, dark, 0.35);
    }
    // Side rear edge (local x near back): deepen without covering front eye columns.
    for (let y = 4; y < 8; y++) {
      p.px("headO", "right", 0, y, y >= 6 ? dark : mid, 0.35);
      p.px("headO", "right", 1, y, y >= 6 ? mid : c, 0.35);
      p.px("headO", "left", 7, y, y >= 6 ? dark : mid, 0.35);
      p.px("headO", "left", 6, y, y >= 6 ? mid : c, 0.35);
    }
  }

  // Asymmetric side-swept bangs covering one eye (e.g. bangs="left" covers wearer's left / viewer's RIGHT).
  if (S.hair.bangs === "left" || S.hair.bangs === "right") {
    const coverLeft = S.hair.bangs === "left";
    // Diagonal cascading sweep covering the eye cleanly on both base & raised headO.
    for (let y = 0; y < 8; y++) {
      const span = y <= 2 ? [3, 4, 5, 6, 7] : y <= 4 ? [4, 5, 6, 7] : y === 5 ? [5, 6, 7] : [6, 7];
      for (const rawX of span) {
        const x = coverLeft ? rawX : 7 - rawX;
        const shade = y === 1 && rawX === span[1] ? hi : y === 0 ? light : rawX === span[0] ? mid : y >= 6 ? deep : c;
        p.px("head", "front", x, y, y >= 5 ? deep : dark, 0.45);
        p.px("headO", "front", x, y, shade, 0.45);
      }
    }
    // Wrap lower lock onto the matching side face so 3D rotation stays sculpted & seamless.
    const sf = coverLeft ? "left" : "right";
    for (let y = 0; y < 8; y++) {
      const cols = coverLeft ? [0, 1, 2] : [7, 6, 5];
      for (const x of cols) {
        if (y === 7 && (coverLeft ? x === 2 : x === 5)) continue;
        p.px("head", sf, x, y, dark, 0.45);
        p.px("headO", sf, x, y, y === 2 ? light : y % 3 === 0 ? mid : c, 0.45);
      }
    }
  }
}

/** Long hair past the neck: hang layered vertical strands with specular wave on bodyO back & sides. */
function longHairHang(p: Painter, S: SkinSpec) {
  const c = S.hair.color;
  const hr = makeRamp(c);
  const { deep, dark, mid, light, hi } = hr;
  if (S.hair.style === "long") {
    // bodyO back is 8×12; leave lower hem for skirts (y>=9 often skirt overlay).
    const colTone = [0, 1, 2, 1, 2, 1, 0, 0];
    for (let x = 0; x < 8; x++) {
      const len = x === 0 || x === 7 ? 9 : x === 1 || x === 6 ? 8 : 7;
      const st = colTone[x]!;
      for (let y = 0; y < len; y++) {
        let col = st === 0 ? mid : st === 2 ? light : c;
        if (y === 0) col = mid; // soft shadow directly beneath head
        else if (y === 2 && st >= 1) col = st === 2 ? hi : light; // mid-back glossy wave
        else if (y === len - 1) col = dark;
        else if (y === len - 2) col = mid;
        p.px("bodyO", "back", x, y, col, 0.35);
      }
    }
    // Light side columns so 3D reads hair past the neck without filling the torso front.
    for (let y = 0; y < 5; y++) {
      p.px("bodyO", "right", 0, y, y === 4 ? dark : mid, 0.35);
      p.px("bodyO", "right", 1, y, y === 2 ? light : c, 0.35);
      p.px("bodyO", "left", 3, y, y === 4 ? dark : mid, 0.35);
      p.px("bodyO", "left", 2, y, y === 2 ? light : c, 0.35);
    }
  }
  if (openAnimeFace(S) && !S.photo?.backpack && !S.photo?.headphones) {
    p.pat("bodyO", "front", ["dc....cd", "dc....cd", "dh....cd", "dc....d.", ".d....c.", ".c......"],
      { d: dark, c, h: light }, 0);
  }
  // Connect asymmetric side-swept bangs seamlessly onto the front shoulder (bodyO.front).
  if (S.hair.bangs === "left" || S.hair.bangs === "right") {
    const coverLeft = S.hair.bangs === "left";
    const xs = coverLeft ? [6, 7] : [0, 1];
    for (const x of xs) {
      const len = (coverLeft ? x === 7 : x === 0) ? 4 : 3;
      for (let y = 0; y < len; y++) {
        p.px("bodyO", "front", x, y, y === len - 1 ? deep : y === 1 ? light : mid, 0.4);
      }
    }
  }
}

function glasses(p: Painter, S: SkinSpec) {
  if (!S.glasses) return;
  const c = S.glassesColor;
  // All 2px-tall eye styles (anime, wide, round) occupy y=4..5, so place bottom rim at y=6 to avoid slicing eyes.
  const bot = S.eyes.style === "normal" ? 5 : 6;
  for (let x = 0; x < 8; x++) p.px("headO", "front", x, 3, c, 0);
  [1, 2, 5, 6].forEach((x) => p.px("headO", "front", x, bot, c, 0));
  for (let y = 4; y < bot; y++) [0, 3, 4, 7].forEach((x) => p.px("headO", "front", x, y, c, 0));
  p.rect("headO", "right", 4, 3, 4, 1, c, 0);
  p.rect("headO", "left", 0, 3, 4, 1, c, 0);
}

function hat(p: Painter, S: SkinSpec) {
  const H = S.hat;
  if (H.style === "none") return;
  const c = H.color;
  const d = mul(c, 0.78);
  const trim = H.color2;
  if (H.style === "cap") {
    p.fill("headO", "top", c, 1);
    p.rect("headO", "front", 0, 0, 8, 2, c, 1);
    p.rect("headO", "front", 0, 2, 8, 1, d, 0);
    p.px("headO", "front", 3, 0, trim, 0);
    p.px("headO", "front", 4, 0, trim, 0);
    (["right", "left", "back"] as const).forEach((f) => p.rect("headO", f, 0, 0, 8, 2, c, 1));
    p.rect("headO", "right", 4, 2, 4, 1, d, 0);
    p.rect("headO", "left", 0, 2, 4, 1, d, 0);
  } else if (H.style === "helmet") {
    const shell = c;
    const plate = trim;
    if (!isFullFaceHelmet(S)) {
      // Open-face hard hat / construction / bike helmet on headO (y=0..2 only): preserves bare face, eyes, and smile!
      const hr = makeRamp(shell);
      const brim = plate.toLowerCase() !== shell.toLowerCase() ? plate : hr.dark;
      p.fill("headO", "top", shell, 0.5);
      p.rect("headO", "top", 3, 0, 2, 8, hr.hi, 0.25); // raised center crown ridge
      p.rect("headO", "top", 0, 0, 1, 8, hr.dark, 0.2);
      p.rect("headO", "top", 7, 0, 1, 8, hr.dark, 0.2);
      // Front dome (y=0..1) + crisp brim band (y=2), leaving y=3..7 face completely unobstructed.
      p.rect("headO", "front", 0, 0, 8, 2, shell, 0.5);
      p.px("headO", "front", 0, 0, hr.dark, 0);
      p.px("headO", "front", 7, 0, hr.dark, 0);
      p.rect("headO", "front", 3, 0, 2, 2, hr.hi, 0.2);
      p.rect("headO", "front", 0, 2, 8, 1, brim, 0);
      (["right", "left", "back"] as const).forEach((f) => {
        p.rect("headO", f, 0, 0, 8, 2, shell, 0.5);
        p.rect("headO", f, 0, 2, 8, 1, brim, 0);
      });
    } else {
      // Full-face armored helmet: crown/shell = color; faceplate = color2.
      const luminous = !S.armor || S.armor.luminousEyes;
      const eyeCol = helmetEyeColor(S.eyes.color, plate, luminous);
      p.fill("headO", "top", shell, 1);
      p.rect("headO", "top", 1, 1, 6, 6, mul(shell, 0.92), 0.4);
      p.rect("headO", "top", 3, 1, 2, 6, mul(shell, 1.08), 0.25);
      // Upper rim / brow in shell + sculpted faceplate + closed chin guard down to y=7 (no floating gap!).
      p.rect("headO", "front", 0, 0, 8, 2, shell, 0.8);
      p.rect("headO", "front", 3, 0, 2, 2, mul(shell, 1.1), 0.25);
      p.rect("headO", "front", 0, 2, 8, 6, plate, 0.3);
      p.rect("headO", "front", 0, 2, 1, 6, mul(shell, 0.85), 0);
      p.rect("headO", "front", 7, 2, 1, 6, mul(shell, 0.85), 0);
      p.rect("headO", "front", 0, 7, 1, 1, mul(shell, 0.76), 0);
      p.rect("headO", "front", 7, 7, 1, 1, mul(shell, 0.76), 0);
      p.rect("headO", "front", 1, 7, 6, 1, mul(plate, 0.84), 0.2);
      const prevLock = p.lockOn;
      p.lockOn = true;
      paintHelmetEyes(p, "headO", plate, eyeCol, S.eyes.style === "visor", luminous);
      p.lockOn = prevLock;
      (["right", "left", "back"] as const).forEach((f) => {
        p.rect("headO", f, 0, 0, 8, 3, shell, 0.8);
        p.rect("headO", f, 0, 3, 8, 4, mul(shell, 0.9), 0.8);
        p.rect("headO", f, 0, 7, 8, 1, mul(shell, 0.78), 0.4);
      });
      // Cheek / jaw trim hint in plate color on sides.
      p.rect("headO", "right", 4, 3, 4, 2, plate, 0.4);
      p.rect("headO", "left", 0, 3, 4, 2, plate, 0.4);
    }
  } else if (H.style === "hood") {
    p.fill("headO", "top", c, 1);
    (["right", "left", "back"] as const).forEach((f) => p.fill("headO", f, c, 1));
    p.rect("headO", "front", 0, 0, 8, 2, c, 1);
    p.rect("headO", "front", 0, 2, 1, 6, c, 1);
    p.rect("headO", "front", 7, 2, 1, 6, c, 1);
    p.rect("headO", "front", 1, 1, 6, 1, trim, 0.4);
    p.rect("headO", "front", 1, 2, 1, 5, mul(c, 0.8), 0.3);
    p.rect("headO", "front", 6, 2, 1, 5, mul(c, 0.8), 0.3);
  } else if (H.style === "minihat") {
    // Asymmetric side-perched mini top-hat / beret / fascinator on ONE side of the crown,
    // leaving forehead bangs and hair silhouette fluffy and visible (never a full-forehead cap).
    const hr = makeRamp(c);
    const tr = makeRamp(trim);
    const rightSide = S.hairAcc?.side === "right";
    const prevLock = p.lockOn;
    p.lockOn = true;
    if (!rightSide) {
      // Wearer's left / viewer's right (front x=4..7, y=0..1 + crown corner + left side wrap).
      p.rect("headO", "top", 4, 2, 4, 5, c, 0.3);
      p.rect("headO", "top", 5, 3, 2, 3, hr.light, 0.2);
      p.rect("headO", "top", 4, 6, 4, 1, trim, 0);
      p.px("headO", "top", 5, 4, tr.hi, 0);
      p.px("headO", "top", 7, 3, trim, 0);
      // Front corner (2px tall only, leaves x=0..3 and y=2..7 bangs completely unobstructed!)
      p.px("headO", "front", 4, 0, hr.light, 0);
      p.px("headO", "front", 5, 0, tr.hi, 0);
      p.px("headO", "front", 6, 0, c, 0);
      p.px("headO", "front", 7, 0, trim, 0);
      p.px("headO", "front", 4, 1, hr.dark, 0);
      p.px("headO", "front", 5, 1, trim, 0);
      p.px("headO", "front", 6, 1, tr.hi, 0);
      p.px("headO", "front", 7, 1, hr.dark, 0);
      // Side wrap on headO.left (front-facing columns x=0..4, y=0..1)
      p.rect("headO", "left", 0, 0, 5, 1, c, 0.2);
      p.px("headO", "left", 1, 0, tr.hi, 0);
      p.px("headO", "left", 3, 0, trim, 0);
      p.rect("headO", "left", 0, 1, 5, 1, trim, 0);
      p.px("headO", "left", 4, 1, hr.dark, 0);
    } else {
      // Wearer's right / viewer's left (front x=0..3, y=0..1 + crown corner + right side wrap).
      p.rect("headO", "top", 0, 2, 4, 5, c, 0.3);
      p.rect("headO", "top", 1, 3, 2, 3, hr.light, 0.2);
      p.rect("headO", "top", 0, 6, 4, 1, trim, 0);
      p.px("headO", "top", 2, 4, tr.hi, 0);
      p.px("headO", "top", 0, 3, trim, 0);
      p.px("headO", "front", 3, 0, hr.light, 0);
      p.px("headO", "front", 2, 0, tr.hi, 0);
      p.px("headO", "front", 1, 0, c, 0);
      p.px("headO", "front", 0, 0, trim, 0);
      p.px("headO", "front", 3, 1, hr.dark, 0);
      p.px("headO", "front", 2, 1, trim, 0);
      p.px("headO", "front", 1, 1, tr.hi, 0);
      p.px("headO", "front", 0, 1, hr.dark, 0);
      p.rect("headO", "right", 3, 0, 5, 1, c, 0.2);
      p.px("headO", "right", 6, 0, tr.hi, 0);
      p.px("headO", "right", 4, 0, trim, 0);
      p.rect("headO", "right", 3, 1, 5, 1, trim, 0);
      p.px("headO", "right", 3, 1, hr.dark, 0);
    }
    p.lockOn = prevLock;
  } else if (H.style === "roundhat") {
    // Centered high-perched round / mandarin / beret / witch / sailor hat on headO:
    // Full contoured 3D crown on top + strictly y=0..1 brim around all 4 sides, leaving y=2..3
    // forehead bangs and x=0,7 side hair locks completely unobstructed (never a heavy y=0..2 bucket).
    const hr = makeRamp(c);
    const tr = makeRamp(trim);
    const hasDistinctTrim = trim.toLowerCase() !== c.toLowerCase();
    const prevLock = p.lockOn;
    p.lockOn = true;
    // Full rounded top crown (8x8): darker brim ring + mid crown + lifted center highlight.
    p.fill("headO", "top", hr.dark, 0.25);
    p.rect("headO", "top", 1, 1, 6, 6, c, 0.3);
    p.rect("headO", "top", 2, 2, 4, 4, hr.light, 0.25);
    // Subtle corner rounding on top brim.
    [[0, 0], [7, 0], [0, 7], [7, 7]].forEach(([x, y]) => p.px("headO", "top", x, y, hr.deep, 0));
    // All 4 sides: y=0 rounded crown band, y=1 sculpted brim edge (NEVER touches y=2 bangs!).
    SIDES.forEach((f) => {
      p.rect("headO", f, 0, 0, 8, 1, c, 0.25);
      p.px("headO", f, 0, 0, hr.dark, 0);
      p.px("headO", f, 7, 0, hr.dark, 0);
      p.rect("headO", f, 0, 1, 8, 1, hr.dark, 0.2);
      p.rect("headO", f, 1, 1, 6, 1, hr.mid, 0.15);
      p.px("headO", f, 0, 1, hr.deep, 0);
      p.px("headO", f, 7, 1, hr.deep, 0);
    });
    // Centered 2x2 front hat crest / talisman / emblem (x=3..4, y=0..1) when color2 differs from hat body.
    if (hasDistinctTrim) {
      p.px("headO", "front", 3, 0, tr.hi, 0);
      p.px("headO", "front", 4, 0, trim, 0);
      p.px("headO", "front", 3, 1, trim, 0);
      p.px("headO", "front", 4, 1, tr.dark, 0);
      // Subtle thin ribbon/band hint on back & sides at y=1 center
      p.px("headO", "back", 3, 1, trim, 0);
      p.px("headO", "back", 4, 1, trim, 0);
    }
    p.lockOn = prevLock;
  } else if (H.style === "crown") {
    // Open golden crown band around the brow on headO (no solid top lid).
    const gem = trim;
    SIDES.forEach((f) => {
      p.rect("headO", f, 0, 1, 8, 1, c, 0.4);
      [0, 2, 4, 6, 7].forEach((x) => p.px("headO", f, x, 0, mul(c, 1.1), 0));
    });
    p.px("headO", "front", 3, 1, gem, 0);
    p.px("headO", "front", 4, 1, gem, 0);
  } else if (H.style === "mask") {
    // Fabric/spandex mask overlay: ONLY crisp dark outer eye rims on headO front (NO floating headO.top lid!).
    const rim = pixelLum(trim) < 95 ? trim : pixelLum(S.top.extra) < 95 ? S.top.extra : "#161620";
    if (S.eyes.style !== "visor") {
      p.pat(
        "headO",
        "front",
        [
          "........",
          "........",
          "rr....rr",
          "r......r",
          "r......r",
          ".rr..rr.",
          "........",
          "........",
        ],
        { r: rim },
        0,
      );
    }
  } else {
    p.fill("headO", "top", c, 1);
    SIDES.forEach((f) => {
      p.rect("headO", f, 0, 0, 8, 3, c, 1);
      for (let x = 0; x < 8; x++) p.px("headO", f, x, 2, x % 2 ? mul(c, 0.78) : mul(c, 1.12), 0);
    });
  }
}

/** Guarantee readable eye/visor contrast on full-face armored helmets so eyes never vanish into the faceplate. */
function helmetEyeColor(eyeHex: string, plateHex: string, luminous: boolean): string {
  if (colorDist(eyeHex, plateHex) >= 68) return eyeHex;
  const lum = pixelLum(plateHex);
  if (luminous) {
    return lum >= 165 ? "#1e2a3a" : mix(eyeHex, "#e6f6ff", 0.78);
  }
  return lum >= 85 ? mix(mul(plateHex, 0.24), "#1a202c", 0.72) : "#dce8f8";
}

function paintHelmetEyes(
  p: Painter,
  part: "head" | "headO",
  plate: string,
  eyeCol: string,
  isVisor: boolean,
  luminous: boolean,
) {
  if (isVisor) {
    p.rect(part, "front", 1, 2, 6, 1, mul(plate, 0.86), 0);
    p.rect(part, "front", 1, 3, 6, 1, eyeCol, 0);
    p.px(part, "front", 2, 3, mix(eyeCol, "#ffffff", 0.36), 0);
    p.rect(part, "front", 1, 4, 6, 1, luminous ? mix(eyeCol, "#ffffff", 0.45) : mul(eyeCol, 0.76), 0);
  } else {
    [[1, 3], [2, 3], [5, 3], [6, 3]].forEach(([x, y]) => p.px(part, "front", x, y, eyeCol, 0));
    const lowerEye = luminous ? mix(eyeCol, "#ffffff", 0.48) : mix(eyeCol, mul(plate, 0.52), 0.32);
    [[1, 4], [2, 4], [5, 4], [6, 4]].forEach(([x, y]) => p.px(part, "front", x, y, lowerEye, 0));
    // Subtle nose bridge between mechanical eyes so the faceplate feels sculpted.
    p.px(part, "front", 3, 4, mul(plate, 0.9), 0);
    p.px(part, "front", 4, 4, mul(plate, 0.9), 0);
  }
  // Crisp mouthplate vent line.
  p.rect(part, "front", 2, 6, 4, 1, mul(plate, 0.68), 0);
  p.rect(part, "front", 3, 6, 2, 1, mul(plate, 0.56), 0);
}

export function paintHead(p: Painter, S: SkinSpec) {
  if (S.hat.style === "mask") {
    // Full fabric mask / cowl (superhero, ninja, etc.) — no bare skin or metal faceplate.
    const base = S.hat.color;
    // Always pick a dark tone for mask outline/webbing even if model put white in hat.color2.
    const darkLine =
      pixelLum(S.hat.color2) < 95
        ? S.hat.color2
        : pixelLum(S.top.extra) < 95
          ? S.top.extra
          : "#161620";
    const lens = S.eyes.color;
    const lensShade = mix(lens, "#9aa8c7", 0.25);
    FACES.forEach((f) => p.fill("head", f, base, 0.45));
    if (S.top.detail === "web") {
      const web = mix(base, darkLine, 0.52);
      // Clean symmetrical dark webbing on every face of the mask.
      p.pat(
        "head",
        "front",
        [
          ".w.ww.w.",
          "ww....ww",
          "........",
          "........",
          "........",
          "...ww...",
          "w..ww..w",
          ".w.ww.w.",
        ],
        { w: web },
        0,
      );
      p.pat(
        "head",
        "top",
        [
          ".w.ww.w.",
          "w......w",
          "..w..w..",
          "ww.ww.ww",
          "ww.ww.ww",
          "..w..w..",
          "w......w",
          ".w.ww.w.",
        ],
        { w: web },
        0,
      );
      (["back", "right", "left"] as const).forEach((f) => {
        p.pat(
          "head",
          f,
          [
            ".w.ww.w.",
            "w......w",
            "ww.ww.ww",
            ".w....w.",
            "ww.ww.ww",
            ".w....w.",
            "w..ww..w",
            ".w.ww.w.",
          ],
          { w: web },
          0,
        );
      });
    }
    p.lockOn = true;
    if (S.eyes.style === "visor") {
      p.rect("head", "front", 1, 3, 6, 2, lens, 0);
      p.rect("head", "front", 1, 2, 6, 1, darkLine, 0);
      p.rect("head", "front", 1, 5, 6, 1, darkLine, 0);
    } else if (S.eyes.style === "slit") {
      p.pat(
        "head",
        "front",
        [
          "........",
          "........",
          ".rr..rr.",
          "rll..llr",
          ".rr..rr.",
          "........",
          "........",
          "........",
        ],
        { r: darkLine, l: lens },
        0,
      );
    } else {
      // Iconic superhero angled white lenses with crisp black rims & separate center bridge.
      p.pat(
        "head",
        "front",
        [
          "........",
          "........",
          "rr....rr",
          "rllrrllr",
          "rlgrrglr",
          ".rr..rr.",
          "........",
          "........",
        ],
        { r: darkLine, l: lens, g: lensShade },
        0,
      );
    }
    p.lockOn = false;
    hat(p, S);
    return;
  }
  if (isFullFaceHelmet(S)) {
    // Base: shell crown + sides/back/bottom; faceplate on front only.
    const shell = S.hat.color;
    const plate = S.hat.color2;
    const luminous = !S.armor || S.armor.luminousEyes;
    const eyeCol = helmetEyeColor(S.eyes.color, plate, luminous);
    p.fill("head", "top", shell, 0.5);
    p.fill("head", "bottom", mul(shell, 0.85), 0.5);
    (["back", "right", "left"] as const).forEach((f) => p.fill("head", f, shell, 0.5));
    p.fill("head", "front", plate, 0.4);
    p.rect("head", "front", 0, 0, 8, 2, shell, 0.4); // brow / crown lip
    p.lockOn = true;
    paintHelmetEyes(p, "head", plate, eyeCol, S.eyes.style === "visor", luminous);
    p.lockOn = false;
    hat(p, S);
    return;
  }
  FACES.forEach((f) => p.fill("head", f, S.skin, 0.6));
  /* Facial features keep their own pixels; the lighting pass skips them. */
  p.lockOn = true;
  eyes(p, S);
  mouth(p, S);
  p.lockOn = false;
  hair(p, S);
  p.lockOn = true;
  glasses(p, S);
  p.lockOn = false;
  hat(p, S);
  p.lockOn = true;
  hairAccessory(p, S);
  p.lockOn = false;
}

/**
 * Decorative hair/head accessories on headO (locked crisp so lighting never muddies them).
 * Perspective: side="left" means wearer's left temple (viewer's RIGHT on head front, x=5..7).
 */
function hairAccessory(p: Painter, S: SkinSpec) {
  const A = S.hairAcc;
  if (!A || A.style === "none") return;
  if (S.hat.style === "helmet" || S.hat.style === "mask" || S.hat.style === "hood") return;

  const c = A.color;
  const hi = mix(c, "#ffffff", 0.30);
  const dk = mul(c, 0.72);
  const side = A.side ?? "left";
  const sides: ("left" | "right")[] = side === "both" ? ["right", "left"] : [side];

  if (A.style === "clip") {
    // Sleek 3x1 Minecraft barrette / hairpin on bangs (no dangling T-stem), wrapping 1px around the corner.
    for (const s of sides) {
      if (s === "left") {
        // Viewer's right (x=5..7 on front, wrapping 1px to headO.left x=0).
        p.px("headO", "front", 5, 1, hi, 0);
        p.px("headO", "front", 6, 1, c, 0);
        p.px("headO", "front", 7, 1, dk, 0);
        p.px("headO", "left", 0, 1, c, 0);
      } else {
        // Viewer's left (x=0..2 on front, wrapping 1px to headO.right x=7).
        p.px("headO", "front", 2, 1, hi, 0);
        p.px("headO", "front", 1, 1, c, 0);
        p.px("headO", "front", 0, 1, dk, 0);
        p.px("headO", "right", 7, 1, c, 0);
      }
    }
    return;
  }

  if (A.style === "star") {
    // Crisp 3x3 sparkle/star hairpin perched at the temple corner.
    for (const s of sides) {
      if (s === "left") {
        p.px("headO", "front", 6, 0, hi, 0);
        p.px("headO", "front", 5, 1, c, 0);
        p.px("headO", "front", 6, 1, hi, 0);
        p.px("headO", "front", 7, 1, c, 0);
        p.px("headO", "front", 6, 2, dk, 0);
        p.px("headO", "left", 0, 1, c, 0);
        p.px("headO", "left", 1, 0, hi, 0);
      } else {
        p.px("headO", "front", 1, 0, hi, 0);
        p.px("headO", "front", 0, 1, c, 0);
        p.px("headO", "front", 1, 1, hi, 0);
        p.px("headO", "front", 2, 1, c, 0);
        p.px("headO", "front", 1, 2, dk, 0);
        p.px("headO", "right", 7, 1, c, 0);
        p.px("headO", "right", 6, 0, hi, 0);
      }
    }
    return;
  }

  if (A.style === "flower") {
    // 3x3 blossom with contrasting warm center (cream if petals are already bright yellow).
    const center = pixelLum(c) > 190 ? "#e87838" : "#f7dc64";
    for (const s of sides) {
      if (s === "left") {
        p.px("headO", "front", 6, 0, hi, 0);
        p.px("headO", "front", 5, 1, c, 0);
        p.px("headO", "front", 6, 1, center, 0);
        p.px("headO", "front", 7, 1, c, 0);
        p.px("headO", "front", 6, 2, dk, 0);
        p.px("headO", "left", 0, 1, c, 0);
        p.px("headO", "left", 1, 1, hi, 0);
        p.px("headO", "left", 0, 0, hi, 0);
      } else {
        p.px("headO", "front", 1, 0, hi, 0);
        p.px("headO", "front", 0, 1, c, 0);
        p.px("headO", "front", 1, 1, center, 0);
        p.px("headO", "front", 2, 1, c, 0);
        p.px("headO", "front", 1, 2, dk, 0);
        p.px("headO", "right", 7, 1, c, 0);
        p.px("headO", "right", 6, 1, hi, 0);
        p.px("headO", "right", 7, 0, hi, 0);
      }
    }
    return;
  }

  if (A.style === "bow") {
    // Ribbon bow: side bow wraps temple corner; "both" places a cute centered bow on top forehead.
    if (side === "both") {
      p.rect("headO", "front", 1, 0, 2, 2, c, 0);
      p.rect("headO", "front", 5, 0, 2, 2, c, 0);
      p.px("headO", "front", 1, 0, hi, 0);
      p.px("headO", "front", 6, 0, hi, 0);
      p.rect("headO", "front", 3, 0, 2, 1, dk, 0);
      p.px("headO", "front", 3, 1, hi, 0);
      p.px("headO", "front", 4, 1, dk, 0);
      p.rect("headO", "top", 1, 6, 6, 2, c, 0);
      p.rect("headO", "top", 3, 6, 2, 2, dk, 0);
      return;
    }
    for (const s of sides) {
      if (s === "left") {
        // Clean horizontal 3x2 butterfly bow (wings at x=5 and x=7, dark knot at x=6).
        p.px("headO", "front", 5, 1, hi, 0);
        p.px("headO", "front", 5, 2, c, 0);
        p.px("headO", "front", 6, 1, dk, 0);
        p.px("headO", "front", 7, 1, c, 0);
        p.px("headO", "front", 7, 2, dk, 0);
        p.px("headO", "front", 6, 0, c, 0);
        p.px("headO", "left", 0, 1, c, 0);
        p.px("headO", "left", 0, 2, dk, 0);
        p.px("headO", "left", 1, 1, hi, 0);
      } else {
        p.px("headO", "front", 2, 1, hi, 0);
        p.px("headO", "front", 2, 2, c, 0);
        p.px("headO", "front", 1, 1, dk, 0);
        p.px("headO", "front", 0, 1, c, 0);
        p.px("headO", "front", 0, 2, dk, 0);
        p.px("headO", "front", 1, 0, c, 0);
        p.px("headO", "right", 7, 1, c, 0);
        p.px("headO", "right", 7, 2, dk, 0);
        p.px("headO", "right", 6, 1, hi, 0);
      }
    }
    return;
  }

  if (A.style === "headband") {
    // Clean continuous headband across top of head and down both temples.
    p.rect("headO", "top", 0, 3, 8, 2, c, 0);
    p.rect("headO", "top", 1, 3, 6, 1, hi, 0);
    p.rect("headO", "right", 3, 0, 2, 4, c, 0);
    p.px("headO", "right", 3, 0, hi, 0);
    p.rect("headO", "left", 3, 0, 2, 4, c, 0);
    p.px("headO", "left", 4, 0, hi, 0);
    // Subtle front corner anchor.
    p.px("headO", "front", 0, 0, dk, 0);
    p.px("headO", "front", 7, 0, dk, 0);
    return;
  }

  if (A.style === "ears") {
    // Cat/fox headband ears resting at the top-front corners of headO.
    const inner = mix(c, "#ffd4dc", 0.52);
    p.rect("headO", "top", 0, 2, 2, 4, c, 0);
    p.rect("headO", "top", 6, 2, 2, 4, c, 0);
    p.px("headO", "top", 1, 3, inner, 0);
    p.px("headO", "top", 6, 3, inner, 0);
    p.rect("headO", "front", 0, 0, 2, 1, c, 0);
    p.rect("headO", "front", 6, 0, 2, 1, c, 0);
    p.px("headO", "front", 1, 0, inner, 0);
    p.px("headO", "front", 6, 0, inner, 0);
    p.px("headO", "right", 5, 0, dk, 0);
    p.px("headO", "right", 6, 0, c, 0);
    p.px("headO", "left", 2, 0, dk, 0);
    p.px("headO", "left", 1, 0, c, 0);
  }
}

const AF = ["front", "back", "outer", "inner", "top"] as const;

const arms = (fn: (k: string, F: (r: string) => string) => void) =>
  ([["rArm", 0], ["lArm", 1]] as const).forEach(([k, l]) =>
    fn(k, (r) => (r === "outer" ? (l ? "left" : "right") : r === "inner" ? (l ? "right" : "left") : r)),
  );

const sleeve = (p: Painter, rows: number, m: string, cuff?: string, raised = false, shaded = true) => {
  const sr = makeRamp(m);
  arms((k, F) =>
    AF.forEach((r) => {
      p.rect(k, F(r), 0, 0, 9, rows, m, 0.6);
      if (shaded && r !== "top" && rows >= 4) {
        // Subtle fabric drapery: brighter upper cap, soft elbow crease, crisp highlight above cuff.
        const [aw] = p.dims(k, F(r));
        p.rect(k, F(r), 0, 0, aw, 1, sr.light, 0.35);
        if (rows >= 6) p.rect(k, F(r), 0, Math.min(rows - 2, 4), aw, 1, sr.mid, 0.3);
        if (rows >= 4) p.rect(k, F(r), 0, rows - 2, aw, 1, sr.light, 0.25);
        if (r === "front" || r === "back") {
          const innerX = (k === "rArm") === (r === "front") ? aw - 1 : 0;
          p.rect(k, F(r), innerX, 1, 1, Math.max(1, rows - 2), sr.mid, 0.3);
        }
      }
      if (cuff) p.rect(k, F(r), 0, rows - 1, 9, 1, cuff, 0.45);
      if (raised && rows >= 2) {
        // Lift sleeve onto armO for real 3D silhouette depth in Minecraft & 3D preview.
        p.rect(k + "O", F(r), 0, 0, 9, rows, m, 0.55);
        if (shaded && r !== "top" && rows >= 4) {
          const [aw] = p.dims(k + "O", F(r));
          p.rect(k + "O", F(r), 0, 0, aw, 1, sr.light, 0.25);
          p.rect(k + "O", F(r), 0, rows - 2, aw, 1, sr.light, 0.2);
        }
        if (cuff) p.rect(k + "O", F(r), 0, rows - 1, 9, 1, cuff, 0.35);
      }
    }),
  );
};

/** Paint subtle structured cloth folds & highlight clusters across a torso panel. */
function torsoFolds(p: Painter, rows: number, m: string, shaded: boolean) {
  SIDES.forEach((f) => p.rect("body", f, 0, 0, 8, rows, m, 0.55));
  if (!shaded || rows < 6) return;
  const tr = makeRamp(m);
  // Front: cylindrical side ribs + soft chest highlight + waist fold.
  p.rect("body", "front", 0, 1, 1, rows - 2, tr.mid, 0.25);
  p.rect("body", "front", 7, 1, 1, rows - 2, tr.mid, 0.25);
  p.rect("body", "front", 1, 2, 2, 2, tr.light, 0.2);
  p.rect("body", "front", 5, 2, 2, 2, tr.light, 0.2);
  // Back: smooth shoulder-blade sheen + vertical drape.
  p.rect("body", "back", 0, 1, 1, rows - 2, tr.mid, 0.25);
  p.rect("body", "back", 7, 1, 1, rows - 2, tr.mid, 0.25);
  p.rect("body", "back", 1, 1, 6, 1, tr.light, 0.2);
  p.rect("body", "back", 2, 2, 4, 2, tr.light, 0.15);
  if (rows >= 8) {
    (["front", "back"] as const).forEach((f) => {
      p.rect("body", f, 2, 6, 4, 1, tr.mid, 0.2);
      p.px("body", f, 1, 7, tr.light, 0.15);
      p.px("body", f, 6, 7, tr.light, 0.15);
      p.rect("body", f, 0, rows - 1, 8, 1, tr.dark, 0.25);
    });
  }
  (["right", "left"] as const).forEach((f) => {
    p.rect("body", f, 1, 1, 2, rows - 2, tr.mid, 0.25);
    p.rect("body", f, 0, rows - 1, 4, 1, tr.dark, 0.25);
  });
}

const torso = (p: Painter, rows: number, m: string, shaded = false) => torsoFolds(p, rows, m, shaded);

function paintEmblemOnBody(
  p: Painter,
  emblem: string | undefined,
  col: string,
  accent: string,
  badgeColors?: [string, string, string, string],
  targetPart: "body" | "bodyO" = "body",
) {
  if (!emblem || emblem === "none") return;
  p.lockOn = true;
  if (emblem === "badge") {
    // Compact 2x2 school crest / chest patch on wearer's left chest (viewer's right, x=5..6, y=3..4).
    // Paint on BOTH body and bodyO so the badge physically pops out in 3D!
    const [tl, tr, bl, br] = badgeColors ?? [
      col,
      mix(col, "#d65a70", 0.65),
      mix(accent, "#5cb874", 0.65),
      mix(accent, "#8e62b5", 0.65),
    ];
    for (const part of ["body", "bodyO"] as const) {
      p.px(part, "front", 5, 3, tl, 0);
      p.px(part, "front", 6, 3, tr, 0);
      p.px(part, "front", 5, 4, bl, 0);
      p.px(part, "front", 6, 4, br, 0);
    }
    p.lockOn = false;
    return;
  }
  p.lockOn = true;
  if (emblem === "spider") {
    p.pat(
      targetPart,
      "front",
      [
        "..k..k..",
        "...kk...",
        "..kkkk..",
        "...kk...",
        "..k..k..",
      ],
      { k: col },
      0,
      0,
      2,
    );
    p.pat(
      targetPart,
      "back",
      [
        "..k..k..",
        "..kkkk..",
        "..k..k..",
      ],
      { k: col },
      0,
      0,
      4,
    );
  } else if (emblem === "star") {
    p.pat(targetPart, "front", ["...aa...", ".aaaaaa.", "..aaaa..", "..a..a.."], { a: col }, 0, 0, 2);
  } else if (emblem === "heart") {
    p.pat(targetPart, "front", [".aa..aa.", "aaaaaaaa", ".aaaaaa.", "..aaaa..", "...aa..."], { a: col }, 0, 0, 2);
  } else if (emblem === "lightning") {
    p.pat(targetPart, "front", ["....aa..", "...aa...", "..aaaa..", "...aa...", "..aa...."], { a: col }, 0, 0, 2);
  } else if (emblem === "shield" || emblem === "crest") {
    // Bold superhero pentagon/diamond shield preserving actual emblem colors (e.g. yellow + red).
    const border = accent;
    const fill = col;
    const hi = mix(col, "#fff0a8", 0.35);
    const dk = mul(border, 0.78);
    p.pat(
      targetPart,
      "front",
      [
        ".BBBBBB.",
        "BHBBBBFB",
        "BFFFFBBR",
        ".RBBFFR.",
        "..RFFR..",
        "...RR...",
      ],
      { B: border, R: dk, F: fill, H: hi },
      0,
      0,
      2,
    );
  } else if (emblem === "reactor") {
    const core = mix(col, "#ffffff", 0.45);
    p.pat(targetPart, "front", ["..aaaa..", ".aaccaa.", ".aaccaa.", "..aaaa.."], { a: col, c: core }, 0, 0, 2);
  }
  p.lockOn = false;
}

/**
 * True when an untucked top (tshirt/hoodie/jacket/suit over jeans/shorts without a belt or overtop)
 * should cover the full 12px Minecraft torso (y=0..11) so shirts/hoodies never look like crop tops
 * with 3 rows of high-waisted pants cutting into the belly.
 */
function isFullLengthTop(S: SkinSpec): boolean {
  if (S.top.hem === "thigh" || S.top.hem === "knee" || S.top.hem === "long") {
    if (!isSkirtStyle(S.bottom.style) && S.bottom.style !== "hotpants") return true;
  }
  if (isSkirtStyle(S.bottom.style) || S.bottom.style === "hotpants") return false;
  if (S.top.style === "armor" || S.top.style === "bodysuit" || S.top.style === "sailor") return false;
  if (S.top.overtop) return false;
  if (S.photo?.waist === "belt") return false;
  if (S.photo) return true;
  return S.top.style === "hoodie" || S.top.style === "jacket" || S.top.style === "suit";
}

function closedCoatSeamColor(coatHex: string, extraHex: string, accentHex: string, darkFallback: string): string {
  const lc = extraHex.toLowerCase();
  if (lc === coatHex.toLowerCase() || lc === accentHex.toLowerCase()) return darkFallback;
  const [r, g, b] = rgb(extraHex);
  const spread = Math.max(r, g, b) - Math.min(r, g, b);
  // Only blend neutral silver/grey/white zippers into a continuous front seam;
  // never smear colorful gold/yellow/red button or emblem accents into a vertical spine down the chest & legs.
  return spread <= 28 ? mix(coatHex, extraHex, 0.4) : darkFallback;
}

function top(p: Painter, S: SkinSpec) {
  const T = S.top;
  const m = T.color;
  const a = T.accent;
  const e = T.extra;
  const shaded = S.shade !== "none";
  const mr = makeRamp(m);
  const shortBottom = S.bottom.style === "skirt" || S.bottom.style === "hotpants";
  const fullTop = isFullLengthTop(S);
  const topRows = fullTop ? 12 : shortBottom ? 10 : 9;
  torso(p, topRows, m, shaded && !["armor", "bodysuit", "sailor"].includes(T.style));
  if (fullTop) p.fill("body", "bottom", mr.dark, 0.4);
  if (T.style === "tshirt") {
    const sRows = S.photo?.sleeves === "long" ? 10 : S.photo?.sleeves === "elbow" ? 6 : 4;
    if (S.photo?.sleeves !== "sleeveless") sleeve(p, sRows, m, mr.dark, true, shaded);
    if (T.detail !== "vneck") {
      (["front", "back"] as const).forEach((f) => p.rect("body", f, 2, 0, 4, 1, a, 0));
    }
    if (T.detail === "stripes") SIDES.forEach((f) => [3, 5].forEach((y) => p.rect("body", f, 0, y, 8, 1, a, 0)));
    if (T.emblem && T.emblem !== "none") paintEmblemOnBody(p, T.emblem, e, a, T.badgeColors);
    else if (T.detail === "emblem") p.pat("body", "front", ["...aa...", "..aaaa..", "...aa..."], { a }, 0, 0, 3);
    if (T.detail === "vneck") p.pat("body", "front", ["..ssss..", "...ss..."], { s: S.skin }, 0, 0, 0);
    if (T.detail === "zipper") p.rect("body", "front", 3, 1, 2, topRows - 1, a, 0);
    if (T.detail === "plaid") {
      SIDES.forEach((f) => {
        for (let y = 1; y < topRows; y++) {
          for (let x = 0; x < 8; x++) {
            if (y % 3 === 0 || x % 3 === 0) p.px("body", f, x, y, mix(m, a, 0.45), 0);
          }
        }
      });
    }
  } else if (T.style === "bodysuit") {
    // Full-body superhero / spandex / jumpsuit.
    const isWebSuit = T.detail === "web" || T.emblem === "spider";
    const sec = a;
    const darkLine = pixelLum(e) < 95 ? e : "#161620";
    const web = mix(m, darkLine, 0.55);
    const emblemCol = isWebSuit ? darkLine : e;
    torso(p, 12, m);

    if (isWebSuit) {
      // Classic webbed suit (Spider-Man style): secondary side panels + tapered V waist.
      (["right", "left"] as const).forEach((f) => {
        p.rect("body", f, 0, 0, 4, 2, m, 0.5);
        p.rect("body", f, 0, 2, 4, 10, sec, 0.6);
      });
      (["front", "back"] as const).forEach((f) => {
        p.rect("body", f, 0, 2, 1, 5, sec, 0.5);
        p.rect("body", f, 7, 2, 1, 5, sec, 0.5);
        p.rect("body", f, 0, 7, 2, 2, sec, 0.5);
        p.rect("body", f, 6, 7, 2, 2, sec, 0.5);
        p.rect("body", f, 0, 9, 8, 3, sec, 0.5);
        // Center V-belt tab in primary color.
        p.rect("body", f, 3, 9, 2, 2, m, 0.5);
      });
      if (T.detail === "web") {
        (["front", "back"] as const).forEach((f) => {
          p.pat(
            "body",
            f,
            [
              "..w..w..",
              "w......w",
              ".w....w.",
              "........",
              "........",
              ".w....w.",
              "........",
              "...w....",
            ],
            { w: web },
            0,
            0,
            0,
          );
        });
      }
      if (T.emblem && T.emblem !== "none") {
        paintEmblemOnBody(p, T.emblem, emblemCol, sec);
      } else {
        paintEmblemOnBody(p, "spider", darkLine, sec);
      }
      // Full sleeves + webbed gloves.
      sleeve(p, 12, m);
      arms((k, F) => {
        const [aw] = p.dims(k, "front");
        p.rect(k, F("inner"), 0, 2, 4, 6, sec, 0.6);
        const isLeft = k === "lArm";
        p.rect(k, F("front"), isLeft ? 0 : 1, 2, Math.max(1, aw - 1), 6, sec, 0.5);
        p.rect(k, F("back"), isLeft ? 1 : 0, 2, Math.max(1, aw - 1), 6, sec, 0.5);
        p.rect(k, F("outer"), 0, 0, 4, 12, m, 0.5);
        (["front", "back", "outer", "inner"] as const).forEach((r) => {
          p.rect(k, F(r), 0, 8, 4, 4, m, 0.5);
          if (T.detail === "web") {
            p.px(k, F(r), 1, 8, web, 0);
            p.px(k, F(r), 2, 10, web, 0);
            p.px(k, F(r), 1, 0, web, 0);
          }
        });
        p.fill(k, F("top"), m, 0.4);
        p.fill(k, F("bottom"), mul(m, 0.82), 0.4);
      });
    } else {
      // Classic hero bodysuit (Superman, Wonder Woman, Flash, etc.):
      // Clean full suit torso without Spider-Man red side patches.
      const suitDk = mul(m, 0.82);
      const suitLt = mix(m, "#ffffff", 0.14);
      // Subtle sculpted chest/abs shading so solid suits read muscular instead of flat.
      p.rect("body", "front", 1, 2, 2, 2, suitLt, 0.3);
      p.rect("body", "front", 5, 2, 2, 2, suitLt, 0.3);
      p.rect("body", "front", 0, 4, 1, 4, suitDk, 0.4);
      p.rect("body", "front", 7, 4, 1, 4, suitDk, 0.4);
      p.rect("body", "front", 2, 7, 4, 1, suitDk, 0.3);
      // Open neckline for unmasked heroes.
      if (S.hat.style === "none") {
        p.rect("body", "front", 3, 0, 2, 1, S.skin, 0.2);
        p.px("body", "front", 2, 0, mix(S.skin, m, 0.45), 0);
        p.px("body", "front", 5, 0, mix(S.skin, m, 0.45), 0);
        p.rect("body", "top", 2, 2, 4, 2, S.skin, 0.2);
      }
      if (T.emblem && T.emblem !== "none") {
        paintEmblemOnBody(p, T.emblem, emblemCol, sec);
      } else if (T.detail === "emblem") {
        paintEmblemOnBody(p, "shield", emblemCol, sec);
      } else if (T.detail === "stripes") {
        SIDES.forEach((f) => [2, 5, 8].forEach((y) => p.rect("body", f, 0, y, 8, 1, sec, 0)));
      }
      // Clean solid sleeves in main suit color (never polluted by cape/accent!).
      const bareHands = T.gloves === false || (T.gloves !== true && S.hat.style === "none");
      sleeve(p, 12, m);
      arms((k, F) => {
        p.fill(k, F("top"), suitLt, 0.4);
        if (bareHands) {
          // Expose bare skin hands at wrist/hand rows with crisp cuff seam.
          (["front", "back", "outer", "inner"] as const).forEach((r) => {
            p.rect(k, F(r), 0, 9, 4, 1, suitDk, 0.2);
            p.rect(k, F(r), 0, 10, 4, 2, S.skin, 0.4);
          });
          p.fill(k, F("bottom"), mul(S.skin, 0.9), 0.3);
        } else {
          const gloveCol = S.shoes.style === "boot" && S.shoes.color !== m ? S.shoes.color : sec;
          (["front", "back", "outer", "inner"] as const).forEach((r) => {
            p.rect(k, F(r), 0, 8, 4, 1, mix(gloveCol, "#ffffff", 0.14), 0.2);
            p.rect(k, F(r), 0, 9, 4, 3, gloveCol, 0.4);
          });
          p.fill(k, F("bottom"), mul(gloveCol, 0.8), 0.3);
        }
      });
    }
  } else if (T.style === "suit") {
    // Formal suit / blazer + crisp shirt V + tie + cohesive 3D blazer shell & cuffs.
    sleeve(p, 10, m, a, false, shaded);
    arms((k, F) =>
      AF.forEach((r) => {
        if (r === "top") return;
        p.rect(k + "O", F(r), 0, 7, 9, 2, r === "outer" ? m : mr.mid, 0.45);
        p.rect(k + "O", F(r), 0, 8, 9, 1, mr.dark, 0.35);
      }),
    );
    const suitH = fullTop ? 12 : topRows;
    p.rect("body", "front", 2, 0, 4, 6, a, 0.2);
    p.rect("body", "front", 3, 1, 2, 5, e, 0);
    p.rect("body", "front", 2, 6, 4, suitH - 6, m, 0.5);
    // Continuous 3D blazer panels (full outer columns x=0..2, x=5..7 — never skinny 1px rails!).
    p.rect("bodyO", "front", 0, 0, 2, suitH, m, 0.45);
    p.rect("bodyO", "front", 6, 0, 2, suitH, m, 0.45);
    p.rect("bodyO", "front", 2, 0, 1, 4, mr.dark, 0.35);
    p.rect("bodyO", "front", 5, 0, 1, 4, mr.dark, 0.35);
    p.rect("bodyO", "front", 2, 6, 4, suitH - 6, m, 0.45);
    p.rect("bodyO", "front", 0, suitH - 1, 8, 1, mr.dark, 0.35);
    p.rect("bodyO", "back", 0, 0, 8, suitH, m, 0.45);
    p.rect("bodyO", "back", 0, suitH - 1, 8, 1, mr.dark, 0.35);
    (["right", "left"] as const).forEach((f) => {
      p.rect("bodyO", f, 0, 0, 4, suitH, m, 0.45);
      p.rect("bodyO", f, 0, suitH - 1, 4, 1, mr.dark, 0.35);
    });
    if (T.emblem && T.emblem !== "none") paintEmblemOnBody(p, T.emblem, e, a, T.badgeColors);
  } else if (T.style === "hoodie") {
    const sRows = S.photo?.sleeves === "short" ? 4 : S.photo?.sleeves === "elbow" ? 6 : 10;
    const isZip = T.detail === "zipper";
    const cuffCol = isZip ? mr.dark : a;
    const hoodCol = isZip ? mr.dark : a;
    const cuffEnd = S.photo ? sRows : 10;
    sleeve(p, cuffEnd, m, cuffCol, false, shaded);
    // Raise hoodie lower cuffs for real 3D relief.
    if (cuffEnd >= 6) {
      arms((k, F) =>
        AF.forEach((r) => {
          if (r === "top") return;
          p.rect(k + "O", F(r), 0, cuffEnd - 2, 9, 2, r === "outer" ? m : mr.mid, 0.5);
          p.rect(k + "O", F(r), 0, cuffEnd - 1, 9, 1, cuffCol, 0.4);
        }),
      );
    }
    const hemY = fullTop ? 11 : topRows - 1;
    if (isZip) {
      // Closed zip-up hoodie: inner shirt V-neck collar (accent), center zipper seam, cohesive 3D front panels & ribbed hem.
      p.rect("body", "front", 2, 0, 4, 1, a, 0.2);
      p.rect("body", "front", 3, 1, 2, 1, a, 0.2);
      p.rect("body", "front", 3, 2, 2, hemY - 1, mr.dark, 0.2);
      p.px("body", "front", 3, 2, "#cfd5de", 0); // metallic zipper pull
      // Continuous raised 3D front hoodie panels (shoulders y=0 + chest y=1..hemY) + split pocket seams & ribbed waist hem.
      p.rect("bodyO", "front", 0, 0, 2, 1, m, 0.4);
      p.rect("bodyO", "front", 6, 0, 2, 1, m, 0.4);
      p.rect("bodyO", "front", 0, 1, 3, hemY, m, 0.45);
      p.rect("bodyO", "front", 5, 1, 3, hemY, m, 0.45);
      p.rect("bodyO", "front", 2, 1, 1, hemY, mr.mid, 0.35);
      p.rect("bodyO", "front", 5, 1, 1, hemY, mr.mid, 0.35);
      const pocketY = Math.min(hemY - 3, 7);
      p.rect("bodyO", "front", 1, pocketY, 2, 1, mr.dark, 0.25);
      p.rect("bodyO", "front", 5, pocketY, 2, 1, mr.dark, 0.25);
      p.rect("bodyO", "front", 0, hemY, 8, 1, mr.dark, 0.35);
      p.rect("bodyO", "back", 0, 0, 8, 3, hoodCol, 0.55);
      p.rect("bodyO", "back", 0, hemY, 8, 1, mr.dark, 0.35);
      (["right", "left"] as const).forEach((f) => {
        p.rect("bodyO", f, 0, 0, 4, 2, hoodCol, 0.5);
        p.rect("bodyO", f, 0, hemY, 4, 1, mr.dark, 0.35);
      });
    } else {
      const pocketY = fullTop ? 7 : 6;
      p.rect("body", "front", 2, 0, 4, 1, a, 0);
      p.rect("body", "front", 1, pocketY, 6, 3, mr.mid, 0.5);
      p.rect("body", "front", 1, pocketY, 6, 1, mr.dark, 0);
      p.rect("bodyO", "front", 1, pocketY, 6, 3, mr.mid, 0.45);
      p.rect("bodyO", "front", 2, pocketY, 4, 1, mr.dark, 0.35);
      if (fullTop) {
        SIDES.forEach((f) => p.rect("bodyO", f, 0, 11, p.dims("body", f)[0], 1, mr.dark, 0.35));
      }
      if (T.emblem === "badge") {
        // Keep drawstrings subtle and clear of the 2x2 chest badge at (5..6, 3..4).
        [2, 5].forEach((x) => p.rect("body", "front", x, 1, 1, 1, mix(m, a, 0.45), 0));
      } else {
        [2, 5].forEach((x) => p.rect("body", "front", x, 1, 1, 3, "#e9ecef", 0));
      }
      p.rect("bodyO", "back", 0, 0, 8, 3, a, 0.6);
      p.rect("bodyO", "front", 2, 0, 4, 1, a, 0.6);
      (["right", "left"] as const).forEach((f) => p.rect("bodyO", f, 0, 0, 4, 2, a, 0.6));
    }
    if (T.emblem && T.emblem !== "none") paintEmblemOnBody(p, T.emblem, e, a, T.badgeColors);
  } else if (T.style === "sailor") {
    sleeve(p, 4, m, undefined, true, shaded);
    arms((k, F) => AF.forEach((r) => p.rect(k, F(r), 0, 2, 9, 1, a, 0)));
    const map: Record<string, string | undefined> = { a, r: e, s: S.skin };
    p.pat("body", "front", ["aaassaaa", "aaarraaa", "aarrrraa", ".aarraa.", "...rr..."], map, 0);
    p.pat("body", "back", ["aaaaaaaa", "aaaaaaaa", "aaaaaaaa", ".aaaaaa."], { a }, 0);
    (["right", "left"] as const).forEach((f) => p.rect("body", f, 0, 0, 4, 2, a, 0));
  } else if (T.style === "jacket") {
    // Cohesive 3D open/zipped jacket: full continuous bodyO outer panels (no skinny 1px suspenders or floating y=10 hip blocks).
    const length = S.photo?.sleeves === "short" ? 4 : S.photo?.sleeves === "elbow" ? 6 : 10;
    const ar = makeRamp(a);
    const isZip = T.detail === "zipper";
    const sLen = S.photo ? length : 10;
    sleeve(p, sLen, m, mr.dark, false, shaded);
    if (sLen >= 6) {
      arms((k, F) =>
        AF.forEach((r) => {
          if (r === "top") return;
          p.rect(k + "O", F(r), 0, sLen - 2, 9, 2, r === "outer" ? m : mr.mid, 0.45);
          p.rect(k + "O", F(r), 0, sLen - 1, 9, 1, mr.dark, 0.35);
        }),
      );
    }
    const jacketH = fullTop ? 12 : topRows; // full y=0..11 untucked, or y=0..9 above skirts/hotpants/belted waist
    if (isZip) {
      // Closed / zipped / buttoned coat or jacket: unified 3D front panel with crisp collar + sleek 1px vertical front zipper/seam.
      const hasDistinctCollar = a.toLowerCase() !== m.toLowerCase();
      const isLongCoat = T.hem === "thigh" || T.hem === "knee" || T.hem === "long";
      const seamCol = closedCoatSeamColor(m, e, a, mr.dark);
      if (hasDistinctCollar) {
        p.rect("body", "front", 2, 0, 4, 1, a, 0.2);
        p.rect("body", "front", 3, 1, 2, 1, a, 0.2);
      } else {
        p.rect("body", "front", 2, 0, 4, 2, mr.dark, 0.2);
      }
      p.rect("body", "front", 3, 2, 2, jacketH - 2, mr.dark, 0.15);
      // Unified closed 3D bodyO.front panel (continuous across x=0..7 so long coats read as one cohesive garment!).
      p.rect("bodyO", "front", 0, 0, 8, jacketH, m, 0.32);
      if (hasDistinctCollar) {
        // Leave narrow collar V-notch at y=0..1 open so inner collar accent peeks cleanly.
        p.clearRect("bodyO", "front", 3, 0, 2, 1);
        p.px("bodyO", "front", 2, 0, mr.dark, 0);
        p.px("bodyO", "front", 5, 0, mr.dark, 0);
      } else {
        p.rect("bodyO", "front", 0, 0, 8, 1, mr.dark, 0.2);
      }
      // Subtle side rib depth along outer edges (x=0, x=7) + sleek 1px continuous vertical front zipper/seam at x=3.
      p.rect("bodyO", "front", 0, 1, 1, jacketH - 1, mr.mid, 0.2);
      p.rect("bodyO", "front", 7, 1, 1, jacketH - 1, mr.mid, 0.2);
      p.rect("bodyO", "front", 3, hasDistinctCollar ? 1 : 0, 1, jacketH - (hasDistinctCollar ? 1 : 0), seamCol, 0.15);
      if (!isLongCoat) {
        p.rect("bodyO", "front", 0, jacketH - 1, 8, 1, mr.dark, 0.25);
      }
    } else {
      // Open jacket: crisp recessed inner shirt at center x=3..4 + continuous raised 3D left/right jacket fronts (x=0..2, x=5..7).
      p.rect("body", "front", 2, 0, 4, jacketH, a, 0.35);
      p.rect("body", "front", 2, 0, 1, jacketH, ar.mid, 0.25);
      p.rect("body", "front", 5, 0, 1, jacketH, ar.mid, 0.25);
      p.rect("bodyO", "front", 0, 0, 3, jacketH, m, 0.45);
      p.rect("bodyO", "front", 5, 0, 3, jacketH, m, 0.45);
      // Tailored lapel edge & collar fold along inner opening.
      p.rect("bodyO", "front", 2, 0, 1, jacketH, mr.mid, 0.35);
      p.rect("bodyO", "front", 5, 0, 1, jacketH, mr.mid, 0.35);
      p.px("bodyO", "front", 1, 0, mr.dark, 0);
      p.px("bodyO", "front", 6, 0, mr.dark, 0);
      p.rect("bodyO", "front", 0, jacketH - 1, 3, 1, mr.dark, 0.35);
      p.rect("bodyO", "front", 5, jacketH - 1, 3, 1, mr.dark, 0.35);
    }
    // Continuous 3D sides & back panel matching front hem height (never inner-shirt color on outer shoulders!).
    p.rect("bodyO", "back", 0, 0, 8, jacketH, m, 0.45);
    p.rect("bodyO", "back", 0, 0, 8, 1, mr.dark, 0.35);
    p.rect("bodyO", "back", 0, jacketH - 1, 8, 1, mr.dark, 0.35);
    (["right", "left"] as const).forEach((f) => {
      p.rect("bodyO", f, 0, 0, 4, jacketH, m, 0.45);
      p.rect("bodyO", f, 0, jacketH - 1, 4, 1, mr.dark, 0.35);
    });
    if (T.emblem && T.emblem !== "none") {
      paintEmblemOnBody(p, T.emblem, e, a, T.badgeColors, isZip ? "bodyO" : "body");
    }
  } else {
    // Armor: metallic plates + accent trim + optional chest glow (detail=emblem uses extra).
    const dk = mul(m, 0.72);
    const lt = mul(m, 1.14);
    const trim = a;
    const glow = e;
    SIDES.forEach((f) => {
      p.rect("body", f, 0, 0, 8, 1, lt, 0);
      p.rect("body", f, 0, 8, 8, 1, dk, 0);
      p.rect("body", f, 0, 0, 1, 9, dk, 0);
      p.rect("body", f, 7, 0, 1, 9, dk, 0);
    });
    // Gold/accent shoulder + side rails.
    p.rect("body", "front", 0, 0, 2, 2, trim, 0);
    p.rect("body", "front", 6, 0, 2, 2, trim, 0);
    p.rect("body", "back", 0, 0, 2, 2, mul(trim, 0.9), 0);
    p.rect("body", "back", 6, 0, 2, 2, mul(trim, 0.9), 0);
    (["right", "left"] as const).forEach((f) => p.rect("body", f, 0, 0, 4, 2, trim, 0.4));
    // Center sternum highlight.
    p.rect("body", "front", 3, 1, 2, 7, lt, 0);
    // Chest emblem / arc-reactor style glow when detail asks for it.
    if (T.emblem === "reactor" && !S.armor?.panel) {
      // Ring reactor: rim + bright core (keep (3,3)/(4,3) bluish for likeness checks).
      const rim = mix(glow, m, 0.4);
      const core = mix(glow, "#ffffff", 0.35);
      p.pat(
        "body",
        "front",
        ["..rrrr..", ".reeeer.", ".reeeer.", ".reeeer.", ".r....r.", "..rrrr.."],
        { r: rim, e: core },
        0,
        0,
        2,
      );
      p.px("body", "front", 3, 3, mix(glow, "#ffffff", 0.6), 0);
      p.px("body", "front", 4, 3, mix(glow, "#ffffff", 0.6), 0);
      p.px("body", "front", 3, 4, mix(glow, "#ffffff", 0.45), 0);
      p.px("body", "front", 4, 4, mix(glow, "#ffffff", 0.45), 0);
    } else if (T.detail === "stripes") {
      SIDES.forEach((f) => [3, 6].forEach((y) => p.rect("body", f, 1, y, 6, 1, trim, 0)));
    }
    // Overlay collar + armor seams / center chest console (raised armor read in 3D).
    p.rect("bodyO", "front", 0, 0, 8, 1, trim, 0.7);
    p.rect("bodyO", "back", 0, 0, 8, 1, mul(trim, 0.9), 0.55);
    (["right", "left"] as const).forEach((f) => p.rect("bodyO", f, 0, 0, 4, 1, mul(trim, 0.9), 0.55));
    if (S.armor?.panel) {
      const panelCol = S.armor.panel;
      p.rect("bodyO", "front", 2, 1, 4, 6, panelCol, 0.3);
      p.rect("bodyO", "front", 2, 6, 4, 1, mul(panelCol, 0.82), 0.2);
      if (colorDist(e, panelCol) > 25) {
        p.rect("bodyO", "front", 3, 2, 2, 2, e, 0);
        p.rect("bodyO", "front", 3, 5, 2, 1, mul(e, 0.72), 0);
      }
    } else {
      p.rect("bodyO", "front", 1, 5, 6, 1, mul(trim, 0.85), 0.4);
      p.rect("bodyO", "front", 2, 1, 1, 4, mul(m, 0.85), 0.6);
      p.rect("bodyO", "front", 5, 1, 1, 4, mul(m, 0.85), 0.6);
      if (T.emblem && T.emblem !== "none" && T.emblem !== "reactor") {
        paintEmblemOnBody(p, T.emblem, e, a, T.badgeColors);
      }
    }
    // Full armored arms (no bare skin forearms/hands) + sculpted pauldrons/gauntlets + optional palm glow.
    const upper = S.armor?.arms ?? m;
    const lower = S.armor?.forearms ?? m;
    const ur = makeRamp(upper);
    const lr = makeRamp(lower);
    const useRamp = S.shade !== "none";
    sleeve(p, 12, upper, mul(upper, 0.72), false, false);
    arms((k, F) => {
      AF.forEach((r) => {
        p.rect(k + "O", F(r), 0, 0, 9, 4, useRamp ? ur.base : upper, 0.7);
        if (r === "outer") p.rect(k + "O", F(r), 0, 1, 9, 1, useRamp ? ur.light : mul(upper, 1.08), 0.3);
        p.rect(k + "O", F(r), 0, 0, 9, 1, S.armor ? (useRamp ? ur.dark : mul(upper, 0.8)) : trim, 0.45);
        p.rect(k + "O", F(r), 0, 3, 9, 1, useRamp ? ur.dark : mul(upper, 0.82), 0.4);
        p.rect(k, F(r), 0, 5, 9, 1, mul(upper, 0.55), 0);
        p.rect(k, F(r), 0, 6, 9, 6, lower, 0.55);
        p.rect(k + "O", F(r), 0, 7, 9, 3, useRamp ? lr.base : mul(lower, 0.92), 0.65);
        p.rect(k + "O", F(r), 0, 7, 9, 1, S.armor ? (useRamp ? lr.light : mul(lower, 1.12)) : trim, 0.4);
        p.rect(k + "O", F(r), 0, 9, 9, 1, useRamp ? lr.dark : mul(lower, 0.78), 0.35);
      });
      p.rect(k, F("bottom"), 0, 0, 9, 9, mul(lower, 0.85), 0.4);
      if (S.armor?.palms) {
        const glow = S.armor.palms;
        p.rect(k, F("front"), 1, 10, 2, 2, glow, 0);
        p.px(k, F("front"), 1, 10, mix(glow, "#ffffff", 0.45), 0);
        p.px(k, F("front"), 2, 10, mix(glow, "#ffffff", 0.35), 0);
      }
    });
  }
}

function isSkirtStyle(style: SkinSpec["bottom"]["style"]): boolean {
  return style === "skirt" || style === "longskirt";
}

function colorDist(a: string, b: string): number {
  const [ar, ag, ab] = rgb(a);
  const [br, bg, bb] = rgb(b);
  return Math.hypot(ar - br, ag - bg, ab - bb);
}

/**
 * Pleat shading factor across an 8px front/back (or 4px side) skirt panel.
 * Aligns seamlessly across torso (0..7) and right/left legs (0..3 each).
 */
function pleatFactor(gx: number, w: number, yFromWaist: number): number {
  const isSide = w === 4;
  // Soft cylindrical rounding at outer torso edges + crisp alternating pleat ridges/valleys.
  const base = isSide
    ? gx === 0 || gx === 3
      ? 0.80
      : gx === 1
        ? 1.04
        : 0.86
    : gx === 0 || gx === 7
      ? 0.78
      : gx === 2 || gx === 6
        ? 0.82
        : gx === 4
          ? 0.88
          : gx === 3 || gx === 5
            ? 1.06
            : 0.98;
  // Subtle flare gradient: tucked slightly darker at waist, brighter mid-pleat, grounded at hem.
  const vert = yFromWaist === 0 ? 0.88 : yFromWaist === 1 ? 0.96 : yFromWaist <= 3 ? 1.02 : 0.94;
  return base * vert;
}

function shadeCol(hexColor: string, factor: number): string {
  // Hue-shifted drapery shading: cool-indigo fold valleys and luminous pastel/cream ridges.
  if (factor >= 1) return hueCol(hexColor, Math.min(2.2, (factor - 1) * 14));
  return hueCol(hexColor, Math.max(-2.6, (factor - 1) * 6.5));
}

function paintOvertop(p: Painter, S: SkinSpec) {
  const O = S.top.overtop;
  if (!O) return;
  const c = O.color;
  const t = O.trim ?? mix(c, "#ffffff", 0.25);
  const dk = mul(c, 0.86);

  if (O.style === "camisole") {
    // Layered camisole / crop tank worn OVER a tee (e.g. sky-blue yellow-trimmed cami over pink tee).
    // Leave y=0..1 inner shirt neckline & y=8 midriff clearly visible!
    // Thin raised shoulder straps at x=1 and x=6 (top edge + y=0..1 front/back).
    ([1, 6] as const).forEach((x) => {
      p.rect("body", "top", x, 0, 1, 4, t, 0.4);
      p.rect("bodyO", "top", x, 0, 1, 4, t, 0.4);
      p.rect("body", "front", x, 0, 1, 2, t, 0.3);
      p.rect("bodyO", "front", x, 0, 1, 2, t, 0.3);
      p.rect("body", "back", x, 0, 1, 2, t, 0.3);
      p.rect("bodyO", "back", x, 0, 1, 2, t, 0.3);
    });
    // Raised camisole chest & back panel (y=2..7) with crisp trim bottom hem & clean top rim.
    SIDES.forEach((f) => {
      const w = p.dims("body", f)[0];
      p.rect("body", f, 0, 2, w, 6, c, 0.65);
      p.rect("bodyO", f, 0, 2, w, 6, c, 0.65);
      p.rect("body", f, 0, 7, w, 1, t, 0.4);
      p.rect("bodyO", f, 0, 7, w, 1, t, 0.4);
      if (f !== "front") {
        p.rect("body", f, 0, 2, w, 1, t, 0.4);
        p.rect("bodyO", f, 0, 2, w, 1, t, 0.4);
      } else {
        // Keep front neckline center (x=2..5) pure sky-blue so heart top lobes never fuse into a U-cup!
        p.rect("bodyO", "front", 0, 2, 2, 1, t, 0.4);
        p.rect("bodyO", "front", 6, 2, 2, 1, t, 0.4);
        p.rect("body", "front", 0, 2, 2, 1, t, 0.4);
        p.rect("body", "front", 6, 2, 2, 1, t, 0.4);
      }
    });
    // Re-paint emblem cleanly ON TOP of the raised camisole overlay (e.g. big yellow heart)!
    if (S.top.emblem && S.top.emblem !== "none") {
      p.lockOn = true;
      const e = S.top.extra;
      if (S.top.emblem === "heart") {
        // Crisp filled 4-row heart cleanly surrounded by sky-blue on top & sides.
        p.pat(
          "bodyO",
          "front",
          [".aa..aa.", ".aaaaaa.", "..aaaa..", "...aa..."],
          { a: e },
          0,
          0,
          3,
        );
      } else {
        paintEmblemOnBody(p, S.top.emblem, e, t, S.top.badgeColors);
      }
      p.lockOn = false;
    }
    return;
  }

  if (O.style === "vest") {
    // Open sleeveless vest / waistcoat showing inner shirt in the center.
    const vestRows = S.bottom.style === "skirt" || S.bottom.style === "hotpants" ? 10 : 9;
    SIDES.forEach((f) => {
      const w = p.dims("body", f)[0];
      if (f === "front") {
        p.rect("body", f, 0, 0, 2, vestRows, c, 0.6);
        p.rect("body", f, 6, 0, 2, vestRows, c, 0.6);
        p.rect("bodyO", f, 0, 0, 2, vestRows, c, 0.6);
        p.rect("bodyO", f, 6, 0, 2, vestRows, c, 0.6);
        p.rect("bodyO", f, 2, 0, 1, vestRows, t, 0.3);
        p.rect("bodyO", f, 5, 0, 1, vestRows, t, 0.3);
      } else {
        p.rect("body", f, 0, 0, w, vestRows, dk, 0.6);
        p.rect("bodyO", f, 0, 0, w, vestRows, c, 0.6);
        p.rect("bodyO", f, 0, vestRows - 1, w, 1, t, 0.4);
      }
    });
    return;
  }

  if (O.style === "apron") {
    // Cute waist/bib apron over shirt with neck loop + front pocket.
    p.rect("bodyO", "front", 2, 1, 4, 1, t, 0.3);
    p.rect("bodyO", "front", 1, 2, 6, 9, c, 0.65);
    p.rect("bodyO", "front", 2, 6, 4, 3, t, 0.45);
    p.rect("bodyO", "front", 0, 8, 8, 1, t, 0.4);
    p.rect("bodyO", "back", 0, 8, 8, 1, t, 0.4);
    p.rect("bodyO", "right", 0, 8, 4, 1, t, 0.4);
    p.rect("bodyO", "left", 0, 8, 4, 1, t, 0.4);
  }
}

function paintGloves(p: Painter, S: SkinSpec) {
  const G = S.gloves;
  if (!G) return;
  const c = G.color;
  const hi = mix(c, "#ffffff", 0.16);
  const dk = mul(c, 0.78);
  const cuff = G.cuff ?? hi;
  const fingerless = G.style === "fingerless";
  // Full covers y=8..11 + bottom palm; fingerless leaves fingers bare at y=11!
  const endY = fingerless ? 11 : 12;
  const h = endY - 8;
  arms((k, F) => {
    (["front", "back", "outer", "inner"] as const).forEach((r) => {
      // Base layer glove
      p.rect(k, F(r), 0, 8, 9, h, c, 0.65);
      p.rect(k, F(r), 0, 8, 9, 1, cuff, 0.4);
      // Raised 3D armO glove cuff & body — instant hand-sculpted depth!
      p.rect(k + "O", F(r), 0, 8, 9, h, c, 0.65);
      p.rect(k + "O", F(r), 0, 8, 9, 1, cuff, 0.4);
      if (fingerless) p.rect(k + "O", F(r), 0, 10, 9, 1, dk, 0.4);
    });
    if (!fingerless) {
      p.fill(k, F("bottom"), dk, 0.35);
    }
  });
}

function paintSkirt(p: Painter, S: SkinSpec) {
  const B = S.bottom;
  const m = B.color;
  const a = B.accent;
  const deep = mul(m, 0.50);
  const hasTrim = colorDist(a, m) > 38;

  // 1. Crisp short miniskirt: fitted waistband at body y=10 + flared upper skirt at y=11 (2px on torso).
  SIDES.forEach((f) => {
    const w = p.dims("body", f)[0];
    p.clearRect("bodyO", f, 0, 10, w, 2);
    for (let x = 0; x < w; x++) {
      // Fitted waistband at y=10 bridges cleanly from tops without a chunky waist block.
      p.px("body", f, x, 10, shadeCol(m, pleatFactor(x, w, 0)), 0.7);
      // Flared upper pleats at y=11 on both base and overlay so no seam gap peeks through.
      const col = shadeCol(m, pleatFactor(x, w, 1));
      p.px("body", f, x, 11, col, 0.75);
      p.px("bodyO", f, x, 11, col, 0.75);
    }
  });
  p.fill("body", "bottom", deep, 0.4);

  // 2. Legs: crisp 2px upper-thigh pleated miniskirt (y=0..1, total 4px skirt!) so bare legs stay long.
  // Fill base layer under skirt (y=0..1 + top cap) with shaded fabric so walking never reveals a skin hole.
  const thighShadow = mix(S.skin, "#7d4530", 0.12);
  (["rLeg", "lLeg"] as const).forEach((k) => {
    const outerFace = k === "rLeg" ? "right" : "left";
    const innerFace = k === "rLeg" ? "left" : "right";
    p.fill(k, "top", deep, 0.4);

    SIDES.forEach((f) => {
      const isSideFace = f === outerFace || f === innerFace;
      const w = isSideFace ? 4 : 8;
      for (let x = 0; x < 4; x++) {
        const gx = f === "front" ? (k === "rLeg" ? x : x + 4) : f === "back" ? (k === "lLeg" ? x : x + 4) : x;
        for (let y = 0; y < 2; y++) {
          const factor = pleatFactor(gx, w, y + 2);
          const isHem = y === 1;
          const trimFactor = f === innerFace ? factor * 0.78 : factor;
          const col = isHem && hasTrim ? shadeCol(a, trimFactor) : shadeCol(m, f === innerFace ? factor * 0.68 : factor);
          // Base layer is always darkened interior skirt cloth (ZERO bare skin under skirt!).
          p.px(k, f, x, y, f === innerFace ? deep : mul(col, 0.86), 0.5);
          // Outer overlay forms the raised pleated miniskirt silhouette.
          if (f !== innerFace) {
            p.px(k + "O", f, x, y, col, 0.75);
          } else if (y === 0) {
            // Soft upper inner-edge wrap so wide walking angles stay solid in 3D.
            p.px(k + "O", f, x, y, mul(m, 0.68), 0.5);
          }
        }
        // Subtle 1px cast shadow on bare upper thigh directly beneath the miniskirt hem (y=2).
        p.px(k, f, x, 2, f === innerFace ? mul(S.skin, 0.78) : thighShadow, 0.35);
      }
    });
  });
}

function paintLongSkirt(p: Painter, S: SkinSpec) {
  const B = S.bottom;
  const m = B.color;
  const a = B.accent;
  const deep = mul(m, 0.48);
  const hasTrim = colorDist(a, m) > 38;

  // Soft drapery fold function (wider, smoother vertical waves than mini pleats).
  const drapeFactor = (gx: number, w: number, yFromWaist: number, maxLen: number): number => {
    const t = yFromWaist / Math.max(1, maxLen);
    const wave =
      w === 4
        ? gx === 0 || gx === 3
          ? 0.80
          : gx === 1
            ? 1.04
            : 0.90
        : gx === 0 || gx === 7
          ? 0.78
          : gx === 1 || gx === 6
            ? 0.94
            : gx === 2 || gx === 5
              ? 0.84
              : 1.06;
    // Slight darkening toward waist tuck and near the bottom hem for natural fabric weight.
    const vert = t < 0.12 ? 0.88 : t > 0.86 ? 0.86 : 1.0 - Math.abs(t - 0.42) * 0.14;
    return wave * vert;
  };

  // 1. Torso waist (y=9 tucked) + flowing upper skirt flare (y=10..11 on base + bodyO).
  SIDES.forEach((f) => {
    const w = p.dims("body", f)[0];
    p.clearRect("bodyO", f, 0, 9, w, 3);
    for (let x = 0; x < w; x++) {
      // Smooth continuous sash/waistband (avoid dotted/checkered pixels) matching drapery folds.
      const df = drapeFactor(x, w, 0, 12);
      const waistCol = hasTrim ? shadeCol(mix(m, a, 0.80), df) : shadeCol(m, df * 0.96);
      p.px("body", f, x, 9, waistCol, 0.45);
      for (let y = 10; y < 12; y++) {
        const col = shadeCol(m, drapeFactor(x, w, y - 9, 12));
        p.px("body", f, x, y, col, 0.75);
        p.px("bodyO", f, x, y, col, 0.75);
      }
    }
  });
  p.fill("body", "bottom", deep, 0.4);

  // 2. Legs: full waist-to-ankle draped skirt (y=0..9 on base, y=0..8 on outer overlay + hem row at y=9).
  (["rLeg", "lLeg"] as const).forEach((k) => {
    const outerFace = k === "rLeg" ? "right" : "left";
    const innerFace = k === "rLeg" ? "left" : "right";
    p.fill(k, "top", deep, 0.4);

    SIDES.forEach((f) => {
      const isSideFace = f === outerFace || f === innerFace;
      const w = isSideFace ? 4 : 8;
      for (let x = 0; x < 4; x++) {
        const gx = f === "front" ? (k === "rLeg" ? x : x + 4) : f === "back" ? (k === "lLeg" ? x : x + 4) : x;
        const open = S.photo?.slitDress === outerFace;
        const inward = k === "rLeg" ? x : 3 - x;
        const length = open && f === "front" ? [0, 1, 3, 6][inward] : open && f === outerFace ? 0 : 10;
        for (let y = 0; y < length; y++) {
          const factor = drapeFactor(gx, w, y + 3, 12);
          const isHem = y === length - 1;
          const isInner = f === innerFace;
          const col =
            isHem && hasTrim
              ? shadeCol(a, isInner ? factor * 0.75 : factor)
              : shadeCol(m, isInner ? factor * 0.66 : factor);
          // Base layer carries full shaded skirt fabric so walking splits stay draped & natural.
          p.px(k, f, x, y, isInner ? mul(col, 0.85) : mul(col, 0.90), 0.7);
          // Outer drapery overlay lifts the skirt off the ankle/shoe for real 3D depth.
          if (!isInner && y < 9) {
            p.px(k + "O", f, x, y, col, 0.75);
          } else if (!isInner && isHem && hasTrim) {
            p.px(k + "O", f, x, y, col, 0.6);
          } else if (isInner && y < 3) {
            p.px(k + "O", f, x, y, mul(m, 0.68), 0.5);
          }
        }
      }
    });
  });
}

function bottom(p: Painter, S: SkinSpec) {
  const B = S.bottom;
  const m = B.color;
  const a = B.accent;
  const legs = (fn: (k: string) => void) => ["rLeg", "lLeg"].forEach(fn);
  if (B.style === "skirt") {
    paintSkirt(p, S);
    return;
  }
  if (B.style === "longskirt") {
    paintLongSkirt(p, S);
    return;
  }
  if (B.style === "hotpants") {
    // Ultra-short micro shorts / hot pants (body y=10..11 + leg y=0 = 3px total) keeping legs long & sleek.
    const hr = makeRamp(m);
    const thighShadow = mix(S.skin, "#a86b72", 0.10);
    SIDES.forEach((f) => {
      const w = p.dims("body", f)[0];
      p.rect("body", f, 0, 10, w, 2, m, 0.55);
      p.rect("body", f, 0, 11, w, 1, hr.dark, 0.35);
    });
    p.fill("body", "bottom", hr.dark, 0.45);
    legs((k) => {
      p.fill(k, "top", hr.dark, 0.4);
      SIDES.forEach((f) => {
        p.rect(k, f, 0, 0, 4, 1, hr.dark, 0.4);
        p.rect(k, f, 0, 1, 4, 1, thighShadow, 0.2);
      });
    });
    const coatCoversWaist = S.top.hem === "thigh" || S.top.hem === "knee" || S.top.hem === "long";
    if (coatCoversWaist || (S.photo && S.photo.waist !== "belt")) return;
    if (colorDist(a, m) > 35) {
      SIDES.forEach((f) => p.rect("bodyO", f, 0, 9, p.dims("body", f)[0], 1, a, 0.4));
    }
    return;
  }
  const fullTop = isFullLengthTop(S);
  if (!fullTop) {
    SIDES.forEach((f) => {
      p.rect("body", f, 0, 9, 8, 3, m, 1);
      p.rect("body", f, 0, 9, 8, 1, a, 0);
    });
    p.fill("body", "bottom", m, 1);
  }
  // Full-body bodysuit: proper thigh/trunks/boot color assignment (never invert top & bottom!).
  if (S.top.style === "bodysuit" && !isSkirtStyle(B.style)) {
    const isWebSuit = S.top.detail === "web" || S.top.emblem === "spider";
    const hasTrunks = !isWebSuit && B.style === "shorts" && m !== S.top.color;
    // Trunks-over-tights (Superman/Batman): thighs stay suit primary (top.color), hip shows trunks trim!
    const legCol = hasTrunks ? S.top.color : m || S.top.accent;
    const bootCol = S.shoes.style === "barefoot" ? S.skin : S.shoes.color || S.top.color;
    const darkLine = pixelLum(S.top.extra) < 95 ? S.top.extra : "#161620";
    const web = mix(bootCol, darkLine, 0.55);

    // Belt buckle on torso front (row 9) for classic non-web suits when belt contrasts with trunks/suit.
    if (!isWebSuit && a !== m && a !== S.top.color) {
      const buckleHi = mix(a, "#fff6c2", 0.45);
      const buckleRim = mul(a, 0.72);
      p.lockOn = true;
      p.rect("body", "front", 2, 9, 4, 1, buckleRim, 0);
      p.rect("body", "front", 3, 9, 2, 1, buckleHi, 0);
      // Subtle belt loop accents.
      p.px("body", "front", 1, 9, buckleRim, 0);
      p.px("body", "front", 6, 9, buckleRim, 0);
      p.lockOn = false;
    }

    legs((k) => {
      p.fill(k, "top", hasTrunks ? m : legCol, 0.4);
      const bootTop = isWebSuit ? 6 : 8;
      const bootHi = mix(bootCol, "#ffffff", 0.16);
      const bootDk = mul(bootCol, 0.78);
      SIDES.forEach((f) => {
        p.rect(k, f, 0, 0, 4, bootTop, legCol, 0.55);
        // Trunks rim at upper thigh for classic superhero trunks-over-tights.
        if (hasTrunks) {
          p.rect(k, f, 0, 0, 4, 1, m, 0.3);
          if (f === "front" || f === "back") {
            const innerX = k === "rLeg" ? (f === "front" ? 3 : 0) : (f === "front" ? 0 : 3);
            p.px(k, f, innerX, 1, mul(m, 0.92), 0);
          }
        }
        p.rect(k, f, 0, bootTop, 4, 12 - bootTop, bootCol, 0.45);
        // Classic hero V-cuff / boot top rim highlight.
        if (!isWebSuit) {
          p.rect(k, f, 0, bootTop, 4, 1, bootHi, 0);
          if (f === "front") {
            p.px(k, f, 1, bootTop + 1, bootHi, 0);
            p.px(k, f, 2, bootTop + 1, bootHi, 0);
            p.px(k, f, 0, bootTop, bootCol, 0);
            p.px(k, f, 3, bootTop, bootCol, 0);
          }
          p.rect(k, f, 0, 11, 4, 1, bootDk, 0);
        } else if (S.top.detail === "web") {
          p.px(k, f, 1, bootTop, web, 0);
          p.px(k, f, 2, bootTop + 2, web, 0);
          p.px(k, f, 1, bootTop + 4, web, 0);
          p.px(k, f, 3, bootTop + 4, web, 0);
        }
      });
      p.fill(k, "bottom", bootDk, 0.4);
    });
    return;
  }
  // Full-body armor: sculpted knee caps + 3D outer shin greaves + top cap (no floating knee-garter ring).
  if (S.top.style === "armor" && !isSkirtStyle(B.style)) {
    const plate = S.armor ? B.color : S.top.color;
    const trim = S.armor ? B.accent : S.top.accent;
    const thigh = S.armor?.thighs ?? plate;
    const pr = makeRamp(plate);
    const tr = makeRamp(trim);
    const thr = makeRamp(thigh);
    const useRamp = S.shade !== "none";
    legs((k) => {
      const outerFace = k === "rLeg" ? "right" : "left";
      const outerColFront = k === "rLeg" ? 0 : 3;
      const outerColBack = k === "rLeg" ? 3 : 0;
      p.fill(k, "top", thigh, 0.5);
      SIDES.forEach((f) => {
        p.rect(k, f, 0, 0, 4, 12, plate, 0.6);
        p.rect(k, f, 0, 0, 4, 5, thigh, 0.5);
        p.rect(k, f, 0, 0, 4, 1, useRamp ? thr.light : mul(thigh, 1.12), 0);
        p.rect(k, f, 0, 5, 4, 1, trim, 0);
        if (useRamp && (f === "front" || f === "back")) {
          const ox = f === "front" ? outerColFront : outerColBack;
          p.rect(k, f, ox, 6, 1, 4, pr.dark, 0.3);
        }
        if (f === "front") {
          p.rect(k + "O", f, 1, 4, 2, 2, trim, 0.4);
          p.rect(k + "O", f, 1, 4, 2, 1, useRamp ? tr.light : trim, 0.2);
          p.rect(k + "O", f, outerColFront, 6, 1, 4, trim, 0.4);
          p.px(k + "O", f, outerColFront, 6, useRamp ? tr.light : trim, 0);
        } else if (f === outerFace) {
          p.rect(k + "O", f, 0, 5, 4, 1, trim, 0.35);
          p.rect(k + "O", f, 0, 6, 4, 4, trim, 0.45);
          p.rect(k + "O", f, 0, 6, 4, 1, useRamp ? tr.light : trim, 0.2);
          p.rect(k + "O", f, 0, 9, 4, 1, useRamp ? tr.dark : mul(trim, 0.8), 0.2);
        } else if (f === "back") {
          p.rect(k + "O", f, outerColBack, 6, 1, 4, trim, 0.4);
          p.rect(k + "O", f, 1, 5, 2, 1, useRamp ? tr.dark : mul(trim, 0.8), 0.3);
        }
      });
    });
    p.rect("body", "front", 0, 9, 8, 1, trim, 0);
    if (S.armor) return;
    p.px("body", "front", 3, 10, mix(S.top.extra, "#ffffff", 0.25), 0);
    p.px("body", "front", 4, 10, mix(S.top.extra, "#ffffff", 0.25), 0);
    return;
  }
  if (B.style === "jeans") {
    const jr = makeRamp(m);
    const shaded = S.shade !== "none";
    legs((k) => {
      p.fill(k, "top", jr.dark, 0.45);
      SIDES.forEach((f) => {
        p.rect(k, f, 0, 0, 4, 12, m, 0.6);
        if (shaded && (f === "front" || f === "back")) {
          // Subtle cylindrical thigh ridge, knee crease, and inner seam shading.
          const innerX = (k === "rLeg") === (f === "front") ? 3 : 0;
          const ridgeX = innerX === 3 ? 1 : 2;
          p.rect(k, f, ridgeX, 1, 1, 7, jr.light, 0.25);
          p.rect(k, f, innerX, 0, 1, 11, jr.mid, 0.25);
          p.rect(k, f, 0, 5, 4, 1, jr.mid, 0.2);
          p.px(k, f, ridgeX, 4, jr.hi, 0.15);
          p.rect(k, f, 0, 9, 4, 1, jr.dark, 0.25);
        }
      });
    });
    if (fullTop || (S.photo && S.photo.waist !== "belt")) return;
    SIDES.forEach((f) => p.rect("bodyO", f, 0, 9, p.dims("body", f)[0], 1, a, 0.5));
    p.lockOn = true;
    p.px("body", "front", 3, 9, "#d9c46c", 0);
    p.px("body", "front", 4, 9, "#d9c46c", 0);
    p.px("bodyO", "front", 3, 9, "#d9c46c", 0);
    p.px("bodyO", "front", 4, 9, "#d9c46c", 0);
    p.lockOn = false;
  } else if (B.style === "shorts") {
    legs((k) => {
      p.fill(k, "top", m, 0.6);
      SIDES.forEach((f) => {
        p.rect(k, f, 0, 0, 4, 6, m, 1);
        p.rect(k, f, 0, 5, 4, 1, mul(m, 0.8), 0);
      });
    });
    if (fullTop || (S.photo && S.photo.waist !== "belt")) return;
    SIDES.forEach((f) => p.rect("bodyO", f, 0, 9, p.dims("body", f)[0], 1, a, 0.5));
    p.lockOn = true;
    p.px("body", "front", 3, 9, "#d9c46c", 0);
    p.px("body", "front", 4, 9, "#d9c46c", 0);
    p.px("bodyO", "front", 3, 9, "#d9c46c", 0);
    p.px("bodyO", "front", 4, 9, "#d9c46c", 0);
    p.lockOn = false;
  }
}

function socks(p: Painter, S: SkinSpec) {
  const K = S.socks;
  const B = S.bottom.style;
  if (K.style === "none" || B === "jeans" || B === "longskirt") return;
  const knee = K.style === "knee";
  // Keep ankle socks 2px tall above low shoes (y=8..9) so the sock body stays cleanly visible under the 1px top trim,
  // and paint only a single crisp 1px top cuff/trim on knee socks (y=6) instead of thick candy-cane stripes.
  const y0 = knee ? 6 : 8;
  ["rLeg", "lLeg"].forEach((k) =>
    SIDES.forEach((f) => {
      p.rect(k, f, 0, y0, 4, 12 - y0, K.color, 0.6);
      p.rect(k, f, 0, y0, 4, 1, K.stripe, 0);
    }),
  );
}

function shoes(p: Painter, S: SkinSpec) {
  if (S.top.style === "bodysuit" && !isSkirtStyle(S.bottom.style)) return;
  const H = S.shoes;
  const B_style = S.bottom.style;
  const c = H.color;
  ["rLeg", "lLeg"].forEach((k) => {
    if (H.style === "barefoot") {
      p.fill(k, "bottom", S.skin, 0.6);
      return;
    }
    const y0 = H.style === "boot" && !S.armor?.lowFeet ? 8 : 10;
    const sole = H.style === "sneaker" ? "#ecedf2" : mul(c, 0.5);
    SIDES.forEach((f) => {
      p.rect(k, f, 0, y0, 4, 12 - y0, c, 1);
      p.rect(k, f, 0, 11, 4, 1, sole, 0);
      if (H.style === "boot") p.rect(k, f, 0, y0, 4, 1, mul(c, 1.3), 0);
      // Lift shoe upper / boot cuff onto legO for grounded 3D footwear silhouette.
      if (B_style !== "longskirt") {
        p.rect(k + "O", f, 0, y0, 4, 12 - y0, c, 0.65);
        p.rect(k + "O", f, 0, 11, 4, 1, sole, 0.35);
        if (H.style === "boot") p.rect(k + "O", f, 0, y0, 4, 1, mul(c, 1.25), 0.35);
      }
    });
    p.fill(k, "bottom", sole, 0);

  });
}

function pixelLum(hexColor: string): number {
  const [r, g, b] = rgb(hexColor);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function mapSourceX(x: number, targetW: number, srcW: number, mirrorX: boolean): number {
  const tx = mirrorX ? targetW - 1 - x : x;
  if (srcW === targetW) return tx;
  // Classic 4px ↔ Slim 3px arm remap preserving outer edge, center, and inner edge.
  if (srcW === 4 && targetW === 3) return tx === 0 ? 0 : tx === 1 ? 1 : 3;
  if (srcW === 3 && targetW === 4) return tx === 0 ? 0 : tx === 3 ? 2 : 1;
  return Math.min(srcW - 1, Math.floor((tx * srcW) / Math.max(1, targetW)));
}

function countPaintedCells(rows: string[], palette: Record<string, string>): number {
  let n = 0;
  for (const row of rows) {
    for (const ch of row) if (ch !== "." && ch !== " " && palette[ch]) n++;
  }
  return n;
}

function paintGridFace(
  p: Painter,
  part: string,
  face: string,
  rows: string[],
  palette: Record<string, string>,
  opts: { mirrorX?: boolean; nz?: number; lockAll?: boolean; lockHighContrast?: boolean } = {},
) {
  const [tw, th] = p.dims(part, face);
  const srcH = rows.length;
  if (!srcH || !tw || !th) return;
  const srcW = rows[0]!.length;
  if (!srcW) return;
  const mirrorX = Boolean(opts.mirrorX);
  const nz = opts.nz ?? 0.2;
  const [rx, ry] = rect(p.P[part as keyof Parts], face);
  for (let y = 0; y < th; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y * srcH) / th));
    const row = rows[sy]!;
    for (let x = 0; x < tw; x++) {
      const sx = mapSourceX(x, tw, srcW, mirrorX);
      const ch = row[sx];
      if (!ch || ch === "." || ch === " ") continue;
      const col = palette[ch];
      if (!col) continue;
      const idx = (ry + y) * 64 + rx + x;
      // Allow direct pixel art to replace base features (eyes/mouth), then lock selectively.
      const prevLock = p.lockOn;
      p.lockOn = true;
      p.px(part, face, x, y, col, nz);
      p.lockOn = prevLock;
      const lum = pixelLum(col);
      const keepLock = Boolean(opts.lockAll || (opts.lockHighContrast && (lum >= 225 || lum <= 38)));
      p.lock[idx] = keepLock ? 1 : 0;
    }
  }
}

function paintWrappedColumnFace(
  p: Painter,
  part: string,
  face: string,
  frontRows: string[],
  backRows: string[] | undefined,
  palette: Record<string, string>,
  frontEdgeIndex: (w: number) => number,
  backEdgeIndex: (w: number) => number,
  frontOnLeft: boolean,
) {
  const [tw, th] = p.dims(part, face);
  const srcH = frontRows.length;
  if (!srcH || !tw || !th) return;
  const fW = frontRows[0]!.length;
  const bW = backRows?.[0]?.length ?? fW;
  const [rx, ry] = rect(p.P[part as keyof Parts], face);
  for (let y = 0; y < th; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y * srcH) / th));
    const fRow = frontRows[sy]!;
    const bRow = backRows?.[Math.min(backRows.length - 1, sy)];
    const fCh = fRow[frontEdgeIndex(fW)];
    const bCh = bRow ? bRow[backEdgeIndex(bW)] : fCh;
    for (let x = 0; x < tw; x++) {
      const useFront = frontOnLeft ? x < tw / 2 : x >= tw / 2;
      const ch = useFront ? fCh : bCh;
      if (!ch || ch === "." || ch === " ") continue;
      const col = palette[ch];
      if (!col) continue;
      const idx = (ry + y) * 64 + rx + x;
      const prevLock = p.lockOn;
      p.lockOn = true;
      p.px(part, face, x, y, col, 0.25);
      p.lockOn = prevLock;
      const lum = pixelLum(col);
      p.lock[idx] = lum >= 225 || lum <= 38 ? 1 : 0;
    }
  }
}

function paintCapFromRow(
  p: Painter,
  part: string,
  face: string,
  row: string,
  palette: Record<string, string>,
  mirrorX = false,
) {
  const [tw, th] = p.dims(part, face);
  if (!row.length || !tw || !th) return;
  const [rx, ry] = rect(p.P[part as keyof Parts], face);
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const sx = mapSourceX(x, tw, row.length, mirrorX);
      const ch = row[sx];
      if (!ch || ch === "." || ch === " ") continue;
      const col = palette[ch];
      if (!col) continue;
      const idx = (ry + y) * 64 + rx + x;
      const prevLock = p.lockOn;
      p.lockOn = true;
      p.px(part, face, x, y, col, 0.2);
      p.lockOn = prevLock;
      p.lock[idx] = 0;
    }
  }
}

/** Paint direct palette-indexed pixel-art grids on top of the base skin, with 360° limb/side wrapping. */
function paintPixelArt(p: Painter, S: SkinSpec) {
  const A = S.art;
  if (!A || !A.palette) return;
  const pal = A.palette;

  // Head
  if (A.headFront) {
    if (countPaintedCells(A.headFront, pal) >= 32) {
      // Prevent base bangs/helmet overlay from obscuring custom face/mask pixel art.
      p.clear("headO", "front");
    }
    paintGridFace(p, "head", "front", A.headFront, pal, { nz: 0.15, lockHighContrast: true });
  }
  if (A.headBack) {
    if (countPaintedCells(A.headBack, pal) >= 32) p.clear("headO", "back");
    paintGridFace(p, "head", "back", A.headBack, pal, { nz: 0.2, lockHighContrast: true });
  }
  if (A.headSide) {
    if (countPaintedCells(A.headSide, pal) >= 32) {
      p.clear("headO", "right");
      p.clear("headO", "left");
    }
    paintGridFace(p, "head", "right", A.headSide, pal, { nz: 0.2, lockHighContrast: true });
    paintGridFace(p, "head", "left", A.headSide, pal, { mirrorX: true, nz: 0.2, lockHighContrast: true });
  }
  if (A.headTop) {
    if (countPaintedCells(A.headTop, pal) >= 32) p.clear("headO", "top");
    paintGridFace(p, "head", "top", A.headTop, pal, { nz: 0.2, lockHighContrast: true });
  }
  if (A.headOverlay) {
    paintGridFace(p, "headO", "front", A.headOverlay, pal, { nz: 0, lockAll: true });
  }

  // Torso
  if (A.bodyFront) {
    if (countPaintedCells(A.bodyFront, pal) >= 48) p.clear("bodyO", "front");
    paintGridFace(p, "body", "front", A.bodyFront, pal, { nz: 0.2, lockHighContrast: true });
  }
  if (A.bodyBack) {
    if (countPaintedCells(A.bodyBack, pal) >= 48) p.clear("bodyO", "back");
    paintGridFace(p, "body", "back", A.bodyBack, pal, { nz: 0.2, lockHighContrast: true });
  }
  if (A.bodySide) {
    if (countPaintedCells(A.bodySide, pal) >= 24) {
      p.clear("bodyO", "right");
      p.clear("bodyO", "left");
    }
    paintGridFace(p, "body", "right", A.bodySide, pal, { nz: 0.2, lockHighContrast: true });
    paintGridFace(p, "body", "left", A.bodySide, pal, { mirrorX: true, nz: 0.2, lockHighContrast: true });
  } else if (A.bodyFront) {
    // Wrap torso front/back edge columns onto right/left sides to avoid abrupt seams in 3D.
    paintWrappedColumnFace(p, "body", "right", A.bodyFront, A.bodyBack, pal, () => 0, (w) => w - 1, false);
    paintWrappedColumnFace(p, "body", "left", A.bodyFront, A.bodyBack, pal, (w) => w - 1, () => 0, true);
  }
  if (A.bodyOverlay) {
    paintGridFace(p, "bodyO", "front", A.bodyOverlay, pal, { nz: 0, lockAll: true });
  }

  // Arms (right arm direct, left arm mirrored, 360° wrap around sides/back/caps)
  if (A.armFront) {
    const clearArmO = countPaintedCells(A.armFront, pal) >= 20;
    if (clearArmO) {
      (["rArmO", "lArmO"] as const).forEach((k) => FACES.forEach((f) => p.clear(k, f)));
    }
    paintGridFace(p, "rArm", "front", A.armFront, pal, { nz: 0.2, lockHighContrast: true });
    paintGridFace(p, "lArm", "front", A.armFront, pal, { mirrorX: true, nz: 0.2, lockHighContrast: true });
    const backRows = A.armBack ?? A.armFront;
    paintGridFace(p, "rArm", "back", backRows, pal, { mirrorX: !A.armBack, nz: 0.2, lockHighContrast: true });
    paintGridFace(p, "lArm", "back", backRows, pal, { mirrorX: Boolean(A.armBack), nz: 0.2, lockHighContrast: true });
    // Right arm: right face is outer (x=0 of armFront), left face is inner (x=last of armFront).
    paintWrappedColumnFace(p, "rArm", "right", A.armFront, backRows, pal, () => 0, (w) => w - 1, false);
    paintWrappedColumnFace(p, "rArm", "left", A.armFront, backRows, pal, (w) => w - 1, () => 0, true);
    // Left arm mirrored: left face is outer (x=0 of armFront), right face is inner (x=last of armFront).
    paintWrappedColumnFace(p, "lArm", "left", A.armFront, backRows, pal, () => 0, (w) => w - 1, true);
    paintWrappedColumnFace(p, "lArm", "right", A.armFront, backRows, pal, (w) => w - 1, () => 0, false);
    paintCapFromRow(p, "rArm", "top", A.armFront[0]!, pal, false);
    paintCapFromRow(p, "lArm", "top", A.armFront[0]!, pal, true);
    paintCapFromRow(p, "rArm", "bottom", A.armFront[A.armFront.length - 1]!, pal, false);
    paintCapFromRow(p, "lArm", "bottom", A.armFront[A.armFront.length - 1]!, pal, true);
  }

  // Legs (right leg direct, left leg mirrored, 360° wrap around sides/back/sole)
  if (A.legFront) {
    const clearLegO = countPaintedCells(A.legFront, pal) >= 20;
    if (clearLegO) {
      (["rLegO", "lLegO"] as const).forEach((k) => FACES.forEach((f) => p.clear(k, f)));
    }
    paintGridFace(p, "rLeg", "front", A.legFront, pal, { nz: 0.2, lockHighContrast: true });
    paintGridFace(p, "lLeg", "front", A.legFront, pal, { mirrorX: true, nz: 0.2, lockHighContrast: true });
    const backRows = A.legBack ?? A.legFront;
    paintGridFace(p, "rLeg", "back", backRows, pal, { mirrorX: !A.legBack, nz: 0.2, lockHighContrast: true });
    paintGridFace(p, "lLeg", "back", backRows, pal, { mirrorX: Boolean(A.legBack), nz: 0.2, lockHighContrast: true });
    paintWrappedColumnFace(p, "rLeg", "right", A.legFront, backRows, pal, () => 0, (w) => w - 1, false);
    paintWrappedColumnFace(p, "rLeg", "left", A.legFront, backRows, pal, (w) => w - 1, () => 0, true);
    paintWrappedColumnFace(p, "lLeg", "left", A.legFront, backRows, pal, () => 0, (w) => w - 1, true);
    paintWrappedColumnFace(p, "lLeg", "right", A.legFront, backRows, pal, (w) => w - 1, () => 0, false);
    paintCapFromRow(p, "rLeg", "bottom", A.legFront[A.legFront.length - 1]!, pal, false);
    paintCapFromRow(p, "lLeg", "bottom", A.legFront[A.legFront.length - 1]!, pal, true);
  }
}

// Three columns per digit leave both edge columns free for straps.
const NUMERALS = [
  ["111","101","101","111"], ["010","110","010","010"],
  ["110","001","010","111"], ["111","011","001","111"],
  ["101","101","111","001"], ["111","100","011","110"],
  ["100","111","101","111"], ["111","001","010","010"],
  ["111","111","101","111"], ["111","101","111","001"],
];

function paintCheckedShirt(p: Painter, S: SkinSpec) {
  const { color, extra, accent } = S.top;
  const cross = mix(extra, "#ffffff", 0.14);
  const thread = mix(color, extra, 0.62);
  const closed = color === accent;
  for (const part of ["body", "rArm", "lArm"]) {
    const torso = part === "body";
    const sleeveHeight = S.photo?.sleeves === "short" ? 4 : S.photo?.sleeves === "elbow" ? 6 : 10;
    const height = torso ? (S.photo?.waist === "belt" ? 9 : 12) : sleeveHeight;
    p.fill(part, "top", color, 0.5);
    for (const face of SIDES) {
      const width = p.dims(part, face)[0];
      if (torso) p.clear("bodyO", face);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const vertical = width === 8 ? x === 1 || x === 6 : x === 1;
          const horizontal = y % 4 === 2;
          let dye = horizontal ? (vertical ? cross : extra) : vertical ? thread : color;
          if (torso && face === "front" && !closed && (x === 3 || x === 4)) dye = accent;
          p.px(part, face, x, y, dye, 0.5);
        }
      }
      if (!torso) p.rect(part, face, 0, height - 1, width, 1, mul(color, 0.76), 0);
    }
    if (torso && height === 12) p.fill(part, "bottom", mul(color, 0.8), 0);
  }
  for (const x of [2, 5]) {
    p.rect("bodyO", "front", x, 0, 1, 2, mul(color, 0.78), 0);
    p.px("bodyO", "front", x, 1, thread, 0);
  }
  if (!closed) p.rect("body", "front", 2, 0, 4, 1, accent, 0);
}

function paintPhotoDetails(p: Painter, S: SkinSpec, d: NonNullable<SkinSpec["photo"]>) {
  const shirt = S.top.color;
  const white = "#f7f7fa";
  if (!isSkirtStyle(S.bottom.style) && S.bottom.style !== "hotpants" && !["armor", "bodysuit"].includes(S.top.style)) {
    const fullTop = isFullLengthTop(S);
    if (!fullTop && d.waist !== "belt") {
      for (const f of SIDES) p.rect("body", f, 0, 9, p.dims("body", f)[0], 1, S.bottom.color, 1);
    }
    if (d.waist === "loose" && S.top.style === "tshirt" && !S.top.overtop) {
      for (const f of SIDES) {
        const w = p.dims("body", f)[0];
        p.rect("body", f, 0, 9, w, 3, shirt, 1);
        p.rect("bodyO", f, 0, 11, w, 1, mul(shirt, 0.88), 0.5);
        p.px("bodyO", f, 0, 10, mul(shirt, 0.83), 0);
        p.px("bodyO", f, w - 2, 10, mul(shirt, 0.94), 0);
      }
      p.fill("body", "bottom", mul(shirt, 0.8), 0);
    }
  }
  if (d.digits && S.top.style === "tshirt") {
    // A four-digit print cannot fit between straps with legible spacing.
    // Keep its color and silhouette, with unprinted fabric above and below.
    if (d.digits.length >= 3) {
      p.pat("body", "front", [".x.xx.", ".xx.x.", "......", "..ss.."],
        { x: d.ink, s: mix(shirt, d.ink, 0.55) }, 0, 1, 4);
    } else {
      for (let i = 0; i < d.digits.length; i++) {
        const x = d.digits.length === 1 ? 2 : i * 4 + (d.backpack && i === 0 ? 1 : 0);
        p.pat("body", "front", NUMERALS[Number(d.digits[i])], { "1": d.ink }, 0, x, 4);
      }
    }
  }
  if (S.bottom.style === "shorts" && !["armor", "bodysuit"].includes(S.top.style)) {
    const cloth = S.bottom.color;
    const seam = mix(cloth, white, 0.16);
    const shadow = mul(cloth, 0.76);
    for (const leg of ["rLeg", "lLeg"]) {
      const outer = leg === "rLeg" ? 0 : 3;
      const inner = leg === "rLeg" ? 1 : 2;
      p.px(leg, "front", inner, 0, shadow, 0);
      p.px(leg, "front", outer, 1, shadow, 0);
      p.px(leg, "front", inner, 1, seam, 0);
      p.rect(leg, "back", 1, 1, 2, 2, mul(cloth, 0.88), 0.5);
      p.rect(leg, "back", 1, 1, 2, 1, seam, 0);
      p.rect(leg, leg === "rLeg" ? "right" : "left", 1, 0, 1, 5, mul(cloth, 0.86), 0);
      for (const f of SIDES) p.rect(leg, f, 0, 5, 4, 1, seam, 0.5);
    }
  }
  if (S.top.style === "jacket" && S.top.detail === "plaid") paintCheckedShirt(p, S);
  if (d.backpack) {
    const c = d.backpack;
    const rim = mul(c, 0.68);
    const edge = mix(c, white, 0.22);
    const straps = d.strap === "right" ? [0] : d.strap === "left" ? [7] : [0, 7];
    for (const x of straps) {
      p.rect("bodyO", "top", x, 0, 1, 4, c, 0.5);
      p.rect("bodyO", "front", x, 0, 1, 9, c, 0.5);
      p.px("bodyO", "front", x, 5, edge, 0);
      p.px("bodyO", "front", x, 6, rim, 0);
      p.rect("bodyO", "back", 7 - x, 0, 1, 4, c, 0);
    }
    p.rect("bodyO", "back", 0, 2, 8, 8, rim, 0.5);
    p.rect("bodyO", "back", 1, 1, 6, 10, c, 1);
    p.rect("bodyO", "back", 1, 2, 6, 1, edge, 0);
    p.rect("bodyO", "back", 1, 6, 6, 4, rim, 0);
    p.rect("bodyO", "back", 2, 7, 4, 2, c, 0.5);
    p.px("bodyO", "back", 5, 6, edge, 0);
  }
  if (d.necklace && !d.headphones) {
    p.pat("bodyO", "front", ["..c..c..","..c..c..","...cc..."], { c: d.necklace }, 0);
  }
  if (d.headphones) {
    const c = d.headphones;
    // Keep the neck visible between the ear cups. Route the band behind it.
    p.rect("bodyO", "top", 1, 0, 6, 1, mul(c, 0.8), 0);
    for (const x of [1, 6]) p.rect("bodyO", "top", x, 1, 1, 3, c, 0);
    if (d.necklace) p.rect("body", "front", 3, 2, 2, 1, d.necklace, 0);
    p.pat("bodyO", "front", [".d....d.",".hc..ch.",".Dd..dD."],
      { c, d: mul(c, 0.65), D: mul(c, 0.83), h: mix(c, white, 0.5) }, 0);
  }
  if (d.watch) {
    const k = d.wrist === "left" ? "lArmO" : "rArmO";
    for (const f of SIDES) p.rect(k, f, 0, 9, p.dims(k, f)[0], 1, d.watch, 0);
    p.rect(k, d.wrist, 1, 8, 2, 2, "#24323e", 0);
    p.px(k, d.wrist, 1, 8, mix(d.watch, white, 0.55), 0);
  }
  if (S.shoes.style === "sneaker" && S.bottom.style !== "longskirt") {
    const preserveAnkleRow = S.socks.style === "ankle" || S.top.hem === "long";
    for (const leg of ["lLeg", "rLeg"]) {
      if (!preserveAnkleRow) {
        for (const f of SIDES) p.rect(leg, f, 0, 9, 4, 1, mul(S.shoes.color, 0.78), 0);
        p.rect(leg + "O", "front", 1, 9, 2, 1, mix(S.shoes.color, white, 0.75), 0);
      }
      p.px(leg + "O", "front", 1, 10, mix(S.shoes.color, white, 0.54), 0);
    }
  }
}

/** Draped hero cape rendered cleanly on the torso back & shoulder collar (never bleeds onto arms/legs). */
function paintCape(p: Painter, S: SkinSpec) {
  const c = S.top.cape;
  if (!c) return;
  const dk = mul(c, 0.74);
  const deep = mul(c, 0.58);
  const lt = mix(c, "#ffcfc4", 0.12);
  // Draped shoulder clasp edges on base front & top (keeps neckline & emblem unobstructed).
  p.px("body", "front", 0, 0, c, 0.3);
  p.px("body", "front", 1, 0, dk, 0.2);
  p.px("body", "front", 6, 0, dk, 0.2);
  p.px("body", "front", 7, 0, c, 0.3);
  p.rect("body", "top", 0, 0, 8, 1, dk, 0.3);
  p.px("body", "top", 0, 1, c, 0.2);
  p.px("body", "top", 7, 1, c, 0.2);
  // Full draped back cape on base torso so even without overlay the cape is unmistakable.
  for (let y = 0; y < 12; y++) {
    for (let x = 0; x < 8; x++) {
      const fold = x === 0 || x === 7 ? dk : x === 2 || x === 5 ? deep : x === 3 || x === 4 ? lt : c;
      const hem = y === 11 ? deep : y === 10 ? dk : fold;
      p.px("body", "back", x, y, hem, 0.5);
    }
  }
  // 3D raised cape overlay on bodyO back + slim shoulder wrap & side thickness.
  p.rect("bodyO", "top", 0, 0, 8, 1, c, 0.4);
  p.px("bodyO", "front", 0, 0, c, 0.3);
  p.px("bodyO", "front", 7, 0, c, 0.3);
  for (let y = 0; y < 12; y++) {
    for (let x = 0; x < 8; x++) {
      if (y === 11 && (x === 0 || x === 7)) continue; // subtle tapered cape hem corner
      const fold = x === 1 || x === 6 ? dk : x === 2 || x === 5 ? deep : x === 3 || x === 4 ? lt : c;
      const col = y === 0 ? dk : y === 11 ? deep : fold;
      p.px("bodyO", "back", x, y, col, 0.5);
    }
  }
  // Thin rear edge of the cape on torso sides for 3D depth when rotating.
  for (let y = 0; y < 11; y++) {
    p.px("bodyO", "right", 0, y, y === 10 ? deep : dk, 0.4);
    p.px("bodyO", "left", 3, y, y === 10 ? deep : dk, 0.4);
  }
}

/**
 * Universal lower coat / trenchcoat / robe / tunic / swallowtail hem rendered on rLegO & lLegO
 * so long upper garments drape cleanly below the waist while trousers/shorts/boots remain intact
 * on the base legs underneath.
 * - "thigh" (y=0..3): military tunic, short trench, haori
 * - "knee"  (y=0..6): knee-length trench coat, detective coat, lab coat
 * - "long"  (y=0..8): calf/ankle long coat, wizard/Jedi robe, duster (leaves y=9 cuff + y=10..11 shoes visible)
 * - "backtail" (y=0..6 back + rear outer side ONLY): swallowtail coat behind shorts/bare thighs (never covers front)
 */
function paintCoatHem(p: Painter, S: SkinSpec) {
  const hem = S.top.hem;
  if (!hem || hem === "waist") return;
  const m = S.top.color;
  const mr = makeRamp(m);
  const shaded = S.shade !== "none";
  const coatCol = (x: number, y: number, h: number, edgeX: boolean) => {
    if (y === h - 1) return mr.deep;
    if (y === h - 2) return mr.dark;
    if (!shaded) return m;
    if (edgeX) return mr.dark;
    return x === 1 || x === 2 ? m : mr.mid;
  };

  if (hem === "backtail") {
    const h = 7;
    // Seamlessly connect bodyO.back + rear torso sides down to waist y=11 before dropping onto legs.
    p.rect("bodyO", "back", 0, 9, 8, 3, m, 0.4);
    p.rect("bodyO", "back", 0, 9, 1, 3, mr.dark, 0.25);
    p.rect("bodyO", "back", 7, 9, 1, 3, mr.dark, 0.25);
    p.rect("bodyO", "right", 0, 9, 2, 3, mr.dark, 0.3);
    p.rect("bodyO", "left", 2, 9, 2, 3, mr.dark, 0.3);

    // Back tails on rLegO.back & lLegO.back (tapered swallowtail hem at y=h-1) + rear outer side wrap ONLY.
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < 4; x++) {
        // Taper the inner bottom corner slightly so split tails read crisply in 3D.
        if (y === h - 1 && x === 3) continue;
        p.px("rLegO", "back", x, y, coatCol(x, y, h, x === 0 || x === 3), 0.35);
      }
      for (let x = 0; x < 4; x++) {
        if (y === h - 1 && x === 0) continue;
        p.px("lLegO", "back", x, y, coatCol(x, y, h, x === 0 || x === 3), 0.35);
      }
      // Rear outer side wrap (leaves front bare thighs 100% untouched!).
      if (y < h - 1) {
        p.px("rLegO", "right", 0, y, y === h - 2 ? mr.deep : mr.dark, 0.3);
        p.px("rLegO", "right", 1, y, y === h - 2 ? mr.dark : m, 0.3);
        p.px("lLegO", "left", 3, y, y === h - 2 ? mr.deep : mr.dark, 0.3);
        p.px("lLegO", "left", 2, y, y === h - 2 ? mr.dark : m, 0.3);
      }
    }
    return;
  }

  const h = hem === "thigh" ? 4 : hem === "knee" ? 7 : 9;
  const openFront =
    S.top.style === "jacket" &&
    S.top.detail !== "zipper" &&
    S.top.accent.toLowerCase() !== S.top.color.toLowerCase();
  const seamCol =
    S.top.detail === "zipper" ? closedCoatSeamColor(m, S.top.extra, S.top.accent, mr.dark) : mr.dark;

  // Ensure bodyO sides/back flow uninterrupted into leg overlays with NO waist band cut.
  p.rect("bodyO", "back", 0, 10, 8, 2, m, 0.28);
  p.rect("bodyO", "right", 0, 10, 4, 2, m, 0.28);
  p.rect("bodyO", "left", 0, 10, 4, 2, m, 0.28);
  if (!openFront) {
    p.rect("bodyO", "front", 0, 10, 8, 2, m, 0.28);
    p.rect("bodyO", "front", 0, 10, 1, 2, mr.mid, 0.18);
    p.rect("bodyO", "front", 7, 10, 1, 2, mr.mid, 0.18);
    p.rect("bodyO", "front", 3, 10, 1, 2, seamCol, 0.15);
  }

  // Smooth velvety fabric fill: subtle edge shadow & weighted hem, zero harsh alternating vertical stripes!
  const smoothCoat = (x: number, y: number, outerEdge: boolean) => {
    if (y === h - 1) return mr.dark;
    if (!shaded) return m;
    if (outerEdge) return mr.mid;
    return m;
  };

  // Paint coat skirt on rLegO and lLegO across back, outer sides, inner shadowed lining, and front.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < 4; x++) {
      // Back & outer sides: cohesive smooth coat panels with subtle outer-edge depth & bottom hem.
      p.px("rLegO", "back", x, y, smoothCoat(x, y, x === 0), 0.28);
      p.px("lLegO", "back", x, y, smoothCoat(x, y, x === 3), 0.28);
      p.px("rLegO", "right", x, y, smoothCoat(x, y, x === 0 || x === 3), 0.28);
      p.px("lLegO", "left", x, y, smoothCoat(x, y, x === 0 || x === 3), 0.28);

      // Inner leg sides: shadowed coat interior so walking strides never flash gaps.
      if (!openFront || x <= 1) {
        p.px("rLegO", "left", x, y, y === h - 1 ? mr.deep : mr.dark, 0.2);
      }
      if (!openFront || x >= 2) {
        p.px("lLegO", "right", x, y, y === h - 1 ? mr.deep : mr.dark, 0.2);
      }

      // Front panels: open coats show outer flaps revealing pants in center;
      // closed coats continue smoothly from bodyO.front with the SAME unbroken 1px vertical seam at rLegO x=3!
      if (openFront) {
        if (x <= 1) p.px("rLegO", "front", x, y, smoothCoat(x, y, x === 0), 0.28);
        if (x >= 2) p.px("lLegO", "front", x, y, smoothCoat(x, y, x === 3), 0.28);
      } else {
        p.px("rLegO", "front", x, y, x === 3 ? seamCol : smoothCoat(x, y, x === 0), x === 3 ? 0.15 : 0.28);
        p.px("lLegO", "front", x, y, smoothCoat(x, y, x === 3), 0.28);
      }
    }
  }
}

export function paintSkin(p: Painter, S: SkinSpec) {
  paintHead(p, S);
  (SIDES as readonly string[]).concat("top").forEach((f) => p.fill("body", f, S.top.color, 1));
  ["rArm", "lArm", "rLeg", "lLeg"].forEach((k) => FACES.forEach((f) => p.fill(k, f, S.skin, 0.6)));
  top(p, S.photo?.digits && S.top.style === "tshirt"
    ? { ...S, top: { ...S.top, detail: "plain", emblem: "none" } } : S);
  paintOvertop(p, S);
  bottom(p, S);
  socks(p, S);
  shoes(p, S);
  paintGloves(p, S);
  if (S.photo) paintPhotoDetails(p, S, S.photo);
  if (S.photo?.sleeves === "sleeveless" && S.photo.armBand) {
    for (const arm of ["rArm", "lArm"]) for (const face of SIDES) {
      p.rect(arm, face, 0, 2, p.dims(arm, face)[0], 1, S.photo.armBand, 0);
    }
  }
  paintCoatHem(p, S);
  if (S.top.cape) paintCape(p, S);
  // After clothes so hanging strands read over bodyO back / neck in 3D.
  longHairHang(p, S);
  // Direct pixel-art grids paint over the base template with full 360° wrapping.
  paintPixelArt(p, S);
  paintDesign(p, S);
}

/**
 * Every face gets its own colour, a brightness ramp left to right, a magenta first pixel
 * and a cyan last pixel; overlay parts are drawn as a checkerboard.
 */
export function paintDebug(p: Painter, P: Parts) {
  const base: Record<string, string> = {
    top: "#f2f2f2",
    bottom: "#2a2a2a",
    front: "#3fae5a",
    back: "#d24a43",
    right: "#3f78d8",
    left: "#e0b92f",
  };
  for (const k in P) {
    const ov = !!P[k as keyof Parts].inf;
    for (const f of FACES) {
      const [w, h] = p.dims(k, f);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (ov && (x + y) % 2) continue;
          p.px(k, f, x, y, mul(base[f], ov ? 1 : 0.62 + 0.38 * (w > 1 ? x / (w - 1) : 1)), 0);
        }
      }
      p.px(k, f, 0, 0, "#ff00ff", 0);
      p.px(k, f, w - 1, h - 1, "#00e5ff", 0);
    }
  }
}
