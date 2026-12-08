import { FACES, hash, mix, mul, rgb, rect, type Parts } from "./uv";
import type { SkinSpec } from "./types";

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
  api.pat = pat;
  api.dims = dims;
  return api;
}

/** Hair coverage in rows from the top: f = front, b = back, s = side (index 0 = back edge, 7 = front edge). */
const HAIR: Record<string, { f: number[]; b: number[]; s: number[] }> = {
  short: { f: [4, 3, 3, 2, 2, 3, 3, 4], b: [5, 5, 5, 5, 5, 5, 5, 5], s: [5, 5, 5, 4, 4, 4, 4, 4] },
  // Long: full back/sides on the head box; front keeps a clear face window (eye/mouth rows).
  // Edge columns frame the face without a solid hair helmet over eyes/mouth.
  long: { f: [6, 3, 2, 2, 2, 2, 3, 6], b: [8, 8, 8, 8, 8, 8, 8, 8], s: [8, 8, 8, 8, 7, 6, 5, 4] },
  bob: { f: [6, 3, 3, 2, 2, 3, 3, 6], b: [6, 6, 6, 6, 6, 6, 6, 6], s: [6, 6, 6, 6, 6, 6, 6, 6] },
  spiky: { f: [4, 2, 3, 2, 2, 3, 2, 4], b: [5, 4, 5, 4, 4, 5, 4, 5], s: [5, 4, 3, 3, 3, 3, 3, 4] },
};

function eyes(p: Painter, S: SkinSpec) {
  const ec = S.eyes.color;
  const st = S.eyes.style;
  const W = "#f4f6fb";
  const K = "#1c1b26";
  const brow = S.hair.style === "none" ? mix(S.skin, "#2a1c14", 0.55) : mul(S.hair.color, 0.75);
  [1, 2, 5, 6].forEach((x) => p.px("head", "front", x, 3, brow, 0));
  if (st === "normal") {
    ([[1, W], [2, ec], [5, ec], [6, W]] as const).forEach(([x, c]) => p.px("head", "front", x, 4, c, 0));
  } else if (st === "anime") {
    [1, 2, 5, 6].forEach((x) => p.px("head", "front", x, 4, K, 0));
    const lt = mix(ec, "#ffffff", 0.55);
    ([[1, ec], [2, lt], [5, lt], [6, ec]] as const).forEach(([x, c]) => p.px("head", "front", x, 5, c, 0));
  } else {
    [2, 5].forEach((x) => {
      p.px("head", "front", x, 4, K, 0);
      p.px("head", "front", x, 5, K, 0);
    });
  }
}

function mouth(p: Painter, S: SkinSpec) {
  const m = ({ smile: mix(S.skin, "#b0403a", 0.8), flat: mix(S.skin, "#6a3a30", 0.7), open: "#5a1d22" } as Record<
    string,
    string
  >)[S.mouth];
  if (m) {
    [3, 4].forEach((x) => p.px("head", "front", x, 6, m, 0));
    if (S.mouth === "open") [3, 4].forEach((x) => p.px("head", "front", x, 7, mix("#5a1d22", S.skin, 0.25), 0));
  }
  if (S.blush) [1, 6].forEach((x) => p.px("head", "front", x, 6, mix(S.skin, "#ff7a8a", 0.5), 0));
}

function hair(p: Painter, S: SkinSpec) {
  const H = HAIR[S.hair.style];
  if (!H) return;
  const c = S.hair.color;
  const dark = mul(c, 0.8);
  const light = mix(c, "#ffffff", 0.2);
  p.fill("head", "top", dark, 1.5);
  p.fill("headO", "top", c, 1.5);
  p.rect("headO", "top", 1, 3, 6, 1, light, 1);
  const prof: Record<string, number[]> = { front: H.f, back: H.b, right: H.s, left: H.s.slice().reverse() };
  SIDES.forEach((f) =>
    prof[f].forEach((d, x) => {
      for (let y = 0; y < d && y < 8; y++) {
        p.px("head", f, x, y, dark, 1.5);
        p.px("headO", f, x, y, y === 0 && f === "front" ? light : c, 1.5);
      }
    }),
  );
  // Long: extra headO fringe on back + rear side columns only (keep front face window open).
  if (S.hair.style === "long") {
    for (let x = 0; x < 8; x++) {
      p.px("headO", "back", x, 7, dark, 1.2);
      if (x === 0 || x === 7) p.px("headO", "back", x, 6, mul(c, 0.9), 1.2);
    }
    // Side rear edge (local x near back): deepen without covering front eye columns.
    for (let y = 4; y < 8; y++) {
      p.px("headO", "right", 0, y, c, 1.2);
      p.px("headO", "right", 1, y, dark, 1.2);
      p.px("headO", "left", 7, y, c, 1.2);
      p.px("headO", "left", 6, y, dark, 1.2);
    }
  }
}

/** Long hair past the neck: hang opaque strands on bodyO back (and light side columns). */
function longHairHang(p: Painter, S: SkinSpec) {
  if (S.hair.style !== "long") return;
  const c = S.hair.color;
  const dark = mul(c, 0.82);
  const mid = mul(c, 0.92);
  // bodyO back is 8×12; leave lower hem for skirts (y>=9 often skirt overlay).
  for (let x = 0; x < 8; x++) {
    const len = x === 0 || x === 7 ? 9 : x === 1 || x === 6 ? 8 : 7;
    for (let y = 0; y < len; y++) {
      const col = y % 3 === 0 ? dark : y % 3 === 1 ? c : mid;
      p.px("bodyO", "back", x, y, col, 1.2);
    }
  }
  // Light side columns so 3D reads hair past the neck without filling the torso front.
  for (let y = 0; y < 5; y++) {
    p.px("bodyO", "right", 0, y, dark, 1);
    p.px("bodyO", "right", 1, y, mid, 1);
    p.px("bodyO", "left", 3, y, dark, 1);
    p.px("bodyO", "left", 2, y, mid, 1);
  }
}

function glasses(p: Painter, S: SkinSpec) {
  if (!S.glasses) return;
  const c = S.glassesColor;
  const bot = S.eyes.style === "anime" ? 6 : 5;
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
  p.fill("headO", "top", c, 1);
  if (H.style === "cap") {
    p.rect("headO", "front", 0, 0, 8, 2, c, 1);
    p.rect("headO", "front", 0, 2, 8, 1, d, 0);
    p.px("headO", "front", 3, 0, trim, 0);
    p.px("headO", "front", 4, 0, trim, 0);
    (["right", "left", "back"] as const).forEach((f) => p.rect("headO", f, 0, 0, 8, 2, c, 1));
    p.rect("headO", "right", 4, 2, 4, 1, d, 0);
    p.rect("headO", "left", 0, 2, 4, 1, d, 0);
  } else if (H.style === "helmet") {
    // Crown/shell = color (red); faceplate = color2 (gold). Keep them distinct.
    const glow = S.eyes.color;
    const shell = c;
    const plate = trim;
    p.fill("headO", "top", shell, 1);
    p.rect("headO", "top", 1, 1, 6, 6, mul(shell, 0.92), 0.4);
    // Upper rim / brow in shell; face plate below.
    p.rect("headO", "front", 0, 0, 8, 2, shell, 1);
    p.rect("headO", "front", 0, 2, 8, 5, plate, 0.3);
    p.rect("headO", "front", 0, 2, 1, 5, mul(shell, 0.85), 0);
    p.rect("headO", "front", 7, 2, 1, 5, mul(shell, 0.85), 0);
    // Narrow glowing eye slits on the gold faceplate.
    [[1, 3], [2, 3], [5, 3], [6, 3]].forEach(([x, y]) => p.px("headO", "front", x, y, glow, 0));
    [[1, 4], [2, 4], [5, 4], [6, 4]].forEach(([x, y]) => p.px("headO", "front", x, y, mix(glow, "#ffffff", 0.5), 0));
    p.rect("headO", "front", 2, 6, 4, 1, mul(plate, 0.75), 0);
    (["right", "left", "back"] as const).forEach((f) => {
      p.rect("headO", f, 0, 0, 8, 3, shell, 1);
      p.rect("headO", f, 0, 3, 8, 4, mul(shell, 0.9), 1);
    });
    // Cheek / jaw trim hint in plate color on sides.
    p.rect("headO", "right", 4, 3, 4, 2, plate, 0.4);
    p.rect("headO", "left", 0, 3, 4, 2, plate, 0.4);
  } else {
    SIDES.forEach((f) => {
      p.rect("headO", f, 0, 0, 8, 3, c, 1);
      for (let x = 0; x < 8; x++) p.px("headO", f, x, 2, x % 2 ? mul(c, 0.78) : mul(c, 1.12), 0);
    });
  }
}

export function paintHead(p: Painter, S: SkinSpec) {
  if (S.hat.style === "helmet") {
    // Base: red/shell crown + sides/back/bottom; gold faceplate on front only.
    const shell = S.hat.color;
    const plate = S.hat.color2;
    const glow = S.eyes.color;
    p.fill("head", "top", shell, 0.5);
    p.fill("head", "bottom", mul(shell, 0.85), 0.5);
    (["back", "right", "left"] as const).forEach((f) => p.fill("head", f, shell, 0.5));
    p.fill("head", "front", plate, 0.4);
    p.rect("head", "front", 0, 0, 8, 2, shell, 0.4); // brow / crown lip
    p.lockOn = true;
    [[1, 3], [2, 3], [5, 3], [6, 3]].forEach(([x, y]) => p.px("head", "front", x, y, glow, 0));
    [[1, 4], [2, 4], [5, 4], [6, 4]].forEach(([x, y]) => p.px("head", "front", x, y, mix(glow, "#ffffff", 0.45), 0));
    [2, 3, 4, 5].forEach((x) => p.px("head", "front", x, 6, mul(plate, 0.7), 0));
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
}

const AF = ["front", "back", "outer", "inner", "top"] as const;

const arms = (fn: (k: string, F: (r: string) => string) => void) =>
  ([["rArm", 0], ["lArm", 1]] as const).forEach(([k, l]) =>
    fn(k, (r) => (r === "outer" ? (l ? "left" : "right") : r === "inner" ? (l ? "right" : "left") : r)),
  );

const sleeve = (p: Painter, rows: number, m: string, cuff?: string) =>
  arms((k, F) =>
    AF.forEach((r) => {
      p.rect(k, F(r), 0, 0, 9, rows, m, 1);
      if (cuff) p.rect(k, F(r), 0, rows - 1, 9, 1, cuff, 0.6);
    }),
  );

const torso = (p: Painter, rows: number, m: string) => SIDES.forEach((f) => p.rect("body", f, 0, 0, 8, rows, m, 1));

function top(p: Painter, S: SkinSpec) {
  const T = S.top;
  const m = T.color;
  const a = T.accent;
  const e = T.extra;
  torso(p, 9, m);
  if (T.style === "tshirt") {
    sleeve(p, 4, m, mul(m, 0.82));
    (["front", "back"] as const).forEach((f) => p.rect("body", f, 2, 0, 4, 1, a, 0));
    if (T.detail === "stripes") SIDES.forEach((f) => [3, 5].forEach((y) => p.rect("body", f, 0, y, 8, 1, a, 0)));
    if (T.detail === "emblem") p.pat("body", "front", ["...aa...", "..aaaa..", "...aa..."], { a }, 0, 0, 3);
  } else if (T.style === "hoodie") {
    sleeve(p, 9, m, a);
    p.rect("body", "front", 2, 0, 4, 1, a, 0);
    p.rect("body", "front", 1, 6, 6, 3, mul(m, 0.9), 1);
    p.rect("body", "front", 1, 6, 6, 1, mul(m, 0.78), 0);
    [2, 5].forEach((x) => p.rect("body", "front", x, 1, 1, 3, "#e9ecef", 0));
    p.rect("bodyO", "back", 0, 0, 8, 3, a, 1);
    p.rect("bodyO", "front", 2, 0, 4, 1, a, 1);
    (["right", "left"] as const).forEach((f) => p.rect("bodyO", f, 0, 0, 4, 2, a, 1));
  } else if (T.style === "sailor") {
    sleeve(p, 4, m);
    arms((k, F) => AF.forEach((r) => p.rect(k, F(r), 0, 2, 9, 1, a, 0)));
    const map: Record<string, string | undefined> = { a, r: e, s: S.skin };
    p.pat("body", "front", ["aaassaaa", "aaarraaa", "aarrrraa", ".aarraa.", "...rr..."], map, 0);
    p.pat("body", "back", ["aaaaaaaa", "aaaaaaaa", "aaaaaaaa", ".aaaaaa."], { a }, 0);
    (["right", "left"] as const).forEach((f) => p.rect("body", f, 0, 0, 4, 2, a, 0));
  } else if (T.style === "jacket") {
    // Robe / long coat / open jacket: base torso + bodyO volume (collar, open front, hem, back panel).
    sleeve(p, 9, m, a);
    p.rect("body", "front", 3, 0, 2, 9, a, 1);
    p.rect("body", "front", 1, 0, 2, 1, mul(m, 0.8), 0);
    p.rect("body", "front", 5, 0, 2, 1, mul(m, 0.8), 0);
    // Lapel / lining accents on base front.
    p.rect("body", "front", 2, 1, 1, 7, mul(a, 0.85), 0.4);
    p.rect("body", "front", 5, 1, 1, 7, mul(a, 0.85), 0.4);
    // Overlay volume: collar, open front edges, lower hem, back panel (reads as coat length).
    p.rect("bodyO", "front", 2, 0, 4, 1, a, 1);
    p.rect("bodyO", "front", 2, 1, 1, 8, mul(m, 0.88), 1);
    p.rect("bodyO", "front", 5, 1, 1, 8, mul(m, 0.88), 1);
    p.rect("bodyO", "front", 0, 10, 8, 2, mul(m, 0.78), 1);
    p.rect("bodyO", "back", 0, 9, 8, 3, mul(m, 0.75), 1);
    (["right", "left"] as const).forEach((f) => {
      p.rect("bodyO", f, 0, 0, 4, 2, a, 1);
      p.rect("bodyO", f, 0, 10, 4, 2, mul(m, 0.78), 1);
    });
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
    if (T.detail === "emblem") {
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
    // Overlay abs / plate seams + lower trim (raised armor read in 3D).
    p.rect("bodyO", "front", 1, 5, 6, 1, mul(trim, 0.85), 0.4);
    p.rect("bodyO", "front", 2, 1, 1, 4, mul(m, 0.85), 0.6);
    p.rect("bodyO", "front", 5, 1, 1, 4, mul(m, 0.85), 0.6);
    p.rect("bodyO", "front", 0, 0, 8, 1, trim, 0.8);
    p.rect("bodyO", "back", 0, 0, 8, 1, mul(trim, 0.9), 0.6);
    (["right", "left"] as const).forEach((f) => p.rect("bodyO", f, 0, 0, 4, 1, mul(trim, 0.9), 0.6));
    // Full armored arms (no bare skin forearms/hands) + gauntlet trim + palm glow.
    sleeve(p, 12, m, dk);
    arms((k, F) => {
      AF.forEach((r) => {
        p.rect(k + "O", F(r), 0, 0, 9, 4, lt, 1);
        p.rect(k + "O", F(r), 0, 0, 9, 1, trim, 0.5);
        p.rect(k + "O", F(r), 0, 7, 9, 3, mul(m, 0.88), 0.8);
        p.rect(k + "O", F(r), 0, 7, 9, 1, trim, 0.5);
      });
      // Hand / palm stays armor plate (sleeve already filled 12 rows).
      p.rect(k, F("front"), 0, 9, 9, 3, mul(m, 0.95), 0.5);
      p.rect(k, F("bottom"), 0, 0, 9, 9, mul(m, 0.85), 0.4);
      // Palm glow / repulsor when emblem or distinct glow color is set.
      if (T.detail === "emblem" || glow !== m) {
        p.rect(k, F("front"), 1, 10, 2, 2, glow, 0);
        p.px(k, F("front"), 1, 10, mix(glow, "#ffffff", 0.45), 0);
        p.px(k, F("front"), 2, 10, mix(glow, "#ffffff", 0.35), 0);
      }
    });
  }
}

function bottom(p: Painter, S: SkinSpec) {
  const B = S.bottom;
  const m = B.color;
  const a = B.accent;
  const legs = (fn: (k: string) => void) => ["rLeg", "lLeg"].forEach(fn);
  SIDES.forEach((f) => {
    p.rect("body", f, 0, 9, 8, 3, m, 1);
    p.rect("body", f, 0, 9, 8, 1, a, 0);
  });
  p.fill("body", "bottom", m, 1);
  // Full-body armor: plate the legs with knee/shin accent instead of denim rivets.
  if (S.top.style === "armor" && B.style !== "skirt") {
    const plate = S.top.color;
    const trim = S.top.accent;
    const dk = mul(plate, 0.75);
    legs((k) =>
      SIDES.forEach((f) => {
        p.rect(k, f, 0, 0, 4, 12, plate, 1);
        p.rect(k, f, 0, 0, 4, 1, mul(plate, 1.12), 0);
        p.rect(k, f, 0, 5, 4, 1, trim, 0);
        p.rect(k, f, 0, 6, 4, 2, dk, 0.6);
        p.rect(k + "O", f, 0, 4, 4, 2, trim, 0.8);
      }),
    );
    p.rect("body", "front", 0, 9, 8, 1, trim, 0);
    p.px("body", "front", 3, 10, mix(S.top.extra, "#ffffff", 0.25), 0);
    p.px("body", "front", 4, 10, mix(S.top.extra, "#ffffff", 0.25), 0);
    return;
  }
  if (B.style === "jeans") {
    legs((k) => SIDES.forEach((f) => p.rect(k, f, 0, 0, 4, 12, m, 1)));
    p.px("body", "front", 3, 9, "#d9c46c", 0);
    p.px("body", "front", 4, 9, "#d9c46c", 0);
  } else if (B.style === "shorts") {
    legs((k) =>
      SIDES.forEach((f) => {
        p.rect(k, f, 0, 0, 4, 6, m, 1);
        p.rect(k, f, 0, 5, 4, 1, mul(m, 0.8), 0);
      }),
    );
    p.px("body", "front", 3, 9, "#d9c46c", 0);
    p.px("body", "front", 4, 9, "#d9c46c", 0);
  } else {
    const pl = (x: number) => (x % 2 ? mul(m, 0.88) : m);
    SIDES.forEach((f) => {
      for (let x = 0; x < 8; x++) for (let y = 9; y < 12; y++) p.px("bodyO", f, x, y, pl(x), 1);
    });
    legs((k) =>
      SIDES.forEach((f) => {
        for (let x = 0; x < 4; x++) for (let y = 0; y < 3; y++) p.px(k + "O", f, x, y, pl(x), 1);
        p.rect(k + "O", f, 0, 2, 4, 1, a, 0);
      }),
    );
  }
}

function socks(p: Painter, S: SkinSpec) {
  const K = S.socks;
  const B = S.bottom.style;
  if (K.style === "none" || B === "jeans") return;
  const knee = K.style === "knee";
  const y0 = knee ? (B === "shorts" ? 6 : 5) : 8;
  const ys = knee ? [y0, y0 + 2] : [y0];
  ["rLeg", "lLeg"].forEach((k) =>
    SIDES.forEach((f) => {
      p.rect(k, f, 0, y0, 4, 12 - y0, K.color, 1);
      ys.forEach((y) => p.rect(k, f, 0, y, 4, 1, K.stripe, 0));
    }),
  );
}

function shoes(p: Painter, S: SkinSpec) {
  const H = S.shoes;
  const c = H.color;
  ["rLeg", "lLeg"].forEach((k) => {
    if (H.style === "barefoot") {
      p.fill(k, "bottom", S.skin, 0.6);
      return;
    }
    const y0 = H.style === "boot" ? 8 : 10;
    const sole = H.style === "sneaker" ? "#ecedf2" : mul(c, 0.5);
    SIDES.forEach((f) => {
      p.rect(k, f, 0, y0, 4, 12 - y0, c, 1);
      p.rect(k, f, 0, 11, 4, 1, sole, 0);
      if (H.style === "boot") p.rect(k, f, 0, 8, 4, 1, mul(c, 1.3), 0);
    });
    p.fill(k, "bottom", sole, 0);
    if (S.top.style === "armor" && H.style === "boot") {
      // Palm/boot glow accent on toe row.
      SIDES.forEach((f) => p.rect(k, f, 0, 11, 4, 1, mix(S.top.extra, sole, 0.35), 0));
    }
  });
}

export function paintSkin(p: Painter, S: SkinSpec) {
  paintHead(p, S);
  (SIDES as readonly string[]).concat("top").forEach((f) => p.fill("body", f, S.top.color, 1));
  ["rArm", "lArm", "rLeg", "lLeg"].forEach((k) => FACES.forEach((f) => p.fill(k, f, S.skin, 0.6)));
  top(p, S);
  bottom(p, S);
  socks(p, S);
  shoes(p, S);
  // After clothes so hanging strands read over bodyO back / neck in 3D.
  longHairHang(p, S);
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
