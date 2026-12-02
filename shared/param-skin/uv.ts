/** Official Minecraft 64×64 UV islands. Single source of truth for painting and 3D UVs. */
export const FACES = ["top", "bottom", "right", "front", "left", "back"] as const;
export type Face = (typeof FACES)[number];

export type PartKey =
  | "head"
  | "headO"
  | "body"
  | "bodyO"
  | "rArm"
  | "rArmO"
  | "lArm"
  | "lArmO"
  | "rLeg"
  | "rLegO"
  | "lLeg"
  | "lLegO";

export type Part = {
  o: [number, number];
  s: [number, number, number];
  inf?: number;
};

export type Parts = Record<PartKey, Part>;

export function parts(slim: boolean): Parts {
  const aw = slim ? 3 : 4;
  return {
    head: { o: [0, 0], s: [8, 8, 8] },
    headO: { o: [32, 0], s: [8, 8, 8], inf: 0.5 },
    body: { o: [16, 16], s: [8, 12, 4] },
    bodyO: { o: [16, 32], s: [8, 12, 4], inf: 0.25 },
    rArm: { o: [40, 16], s: [aw, 12, 4] },
    rArmO: { o: [40, 32], s: [aw, 12, 4], inf: 0.25 },
    lArm: { o: [32, 48], s: [aw, 12, 4] },
    lArmO: { o: [48, 48], s: [aw, 12, 4], inf: 0.25 },
    rLeg: { o: [0, 16], s: [4, 12, 4] },
    rLegO: { o: [0, 32], s: [4, 12, 4], inf: 0.25 },
    lLeg: { o: [16, 48], s: [4, 12, 4] },
    lLegO: { o: [0, 48], s: [4, 12, 4], inf: 0.25 },
  };
}

/** Box w × h × d with origin (u,v): returns [x, y, w, h] of a face on the sheet. */
export function rect(p: Part, face: string): [number, number, number, number] {
  const [u, v] = p.o;
  const [w, h, d] = p.s;
  switch (face) {
    case "top":
      return [u + d, v, w, d];
    case "bottom":
      return [u + d + w, v, w, d];
    case "right":
      return [u, v + d, d, h];
    case "front":
      return [u + d, v + d, w, h];
    case "left":
      return [u + d + w, v + d, d, h];
    default:
      return [u + 2 * d + w, v + d, w, h];
  }
}

/** 0 = must be transparent, 1 = base layer, 2 = overlay layer */
export function mask(P: Parts): Uint8Array {
  const m = new Uint8Array(4096);
  for (const k in P) {
    const part = P[k as PartKey];
    for (const f of FACES) {
      const [x, y, w, h] = rect(part, f);
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) m[(y + j) * 64 + x + i] = part.inf ? 2 : 1;
      }
    }
  }
  return m;
}

export function rgb(h: string): [number, number, number] {
  const hex = h.replace("#", "");
  return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
}

export function hex(c: number[]): string {
  return (
    "#" +
    c
      .map((v) =>
        Math.max(0, Math.min(255, Math.round(v)))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

export function mul(h: string, f: number): string {
  return hex(rgb(h).map((v) => v * f));
}

export function mix(a: string, b: string, t: number): string {
  const A = rgb(a);
  const B = rgb(b);
  return hex(A.map((v, i) => v + (B[i] - v) * t));
}

export function hash(x: number, y: number, s: number): number {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1013904223)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n ^= n >>> 16;
  return (n >>> 0) / 4294967296;
}

export const CLASSIC_USED_TEXELS = 3264;
export const CLASSIC_UNUSED_TEXELS = 832;

export function usedTexelCount(P: Parts): { used: number; unused: number } {
  const m = mask(P);
  let used = 0;
  for (let i = 0; i < m.length; i++) if (m[i]) used++;
  return { used, unused: 4096 - used };
}
