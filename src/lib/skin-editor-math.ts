import { FACES, parts, rect, type Face, type PartKey, type Parts } from "../../shared/param-skin/uv";

export type TexelHit = {
  partKey: PartKey;
  face: Face;
  tx: number;
  ty: number;
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  rw: number;
  rh: number;
};

export const PART_LABELS: Record<PartKey, string> = {
  head: "Head",
  headO: "Head Overlay",
  body: "Torso",
  bodyO: "Torso Overlay",
  rArm: "Right Arm",
  rArmO: "Right Arm Overlay",
  lArm: "Left Arm",
  lArmO: "Left Arm Overlay",
  rLeg: "Right Leg",
  rLegO: "Right Leg Overlay",
  lLeg: "Left Leg",
  lLegO: "Left Leg Overlay",
};

export const FACE_LABELS: Record<Face, string> = {
  front: "Front",
  back: "Back",
  left: "Left",
  right: "Right",
  top: "Top",
  bottom: "Bottom",
};

/**
 * Convert a Three.js BoxGeometry UV coordinate (u, v in [0,1], v=1 at top)
 * on a known Minecraft PartKey into the exact face and clamped sheet texel (tx, ty).
 */
export function uvToTexelHit(partKey: PartKey, u: number, v: number, slim: boolean): TexelHit {
  const P = parts(slim);
  const part = P[partKey];
  const sx = u * 64;
  const sy = (1 - v) * 64;

  let chosenFace: Face = "front";
  let chosenRect: [number, number, number, number] = rect(part, "front");
  let bestDist = Infinity;

  for (const f of FACES) {
    const r = rect(part, f);
    const [rx, ry, rw, rh] = r;
    const dx = sx < rx ? rx - sx : sx > rx + rw ? sx - (rx + rw) : 0;
    const dy = sy < ry ? ry - sy : sy > ry + rh ? sy - (ry + rh) : 0;
    const d = dx * dx + dy * dy;
    if (d < bestDist) {
      bestDist = d;
      chosenFace = f;
      chosenRect = r;
      if (d === 0) break;
    }
  }

  const [rx, ry, rw, rh] = chosenRect;
  const lx = Math.min(rw - 1, Math.max(0, Math.floor(sx - rx)));
  const ly = Math.min(rh - 1, Math.max(0, Math.floor(sy - ry)));
  return {
    partKey,
    face: chosenFace,
    tx: rx + lx,
    ty: ry + ly,
    lx,
    ly,
    rx,
    ry,
    rw,
    rh,
  };
}

const MIRROR_PART: Record<PartKey, PartKey> = {
  head: "head",
  headO: "headO",
  body: "body",
  bodyO: "bodyO",
  rArm: "lArm",
  lArm: "rArm",
  rArmO: "lArmO",
  lArmO: "rArmO",
  rLeg: "lLeg",
  lLeg: "rLeg",
  rLegO: "lLegO",
  lLegO: "rLegO",
};

/**
 * Compute the anatomically mirrored texel on the 3D character:
 * - Head / Torso: mirrors horizontally across front/back/top/bottom, or left <-> right side.
 * - Arms / Legs: mirrors across left <-> right limb with matching outer/inner faces.
 */
export function mirrorTexelHit(hit: TexelHit, slim: boolean): TexelHit {
  const P: Parts = parts(slim);
  const mirrorPart = MIRROR_PART[hit.partKey];
  const mirrorFace: Face =
    hit.face === "left" ? "right" : hit.face === "right" ? "left" : hit.face;
  const [rx, ry, rw, rh] = rect(P[mirrorPart], mirrorFace);
  const lx = Math.min(rw - 1, Math.max(0, rw - 1 - hit.lx));
  const ly = Math.min(rh - 1, Math.max(0, hit.ly));
  return {
    partKey: mirrorPart,
    face: mirrorFace,
    tx: rx + lx,
    ty: ry + ly,
    lx,
    ly,
    rx,
    ry,
    rw,
    rh,
  };
}

/**
 * Flood-fill strictly inside a single face rectangle [rx, ry, rw, rh] so bucket
 * fill never bleeds into neighboring UV islands on the 64×64 sheet.
 */
export function floodFillFace(
  buf: Uint8ClampedArray,
  hit: TexelHit,
  nextRgba: [number, number, number, number],
): boolean {
  const { rx, ry, rw, rh, tx, ty } = hit;
  const idx0 = (ty * 64 + tx) * 4;
  const sr = buf[idx0];
  const sg = buf[idx0 + 1];
  const sb = buf[idx0 + 2];
  const sa = buf[idx0 + 3];
  if (sr === nextRgba[0] && sg === nextRgba[1] && sb === nextRgba[2] && sa === nextRgba[3]) {
    return false;
  }

  const stack: Array<[number, number]> = [[tx, ty]];
  const seen = new Uint8Array(rw * rh);
  let changed = false;

  while (stack.length) {
    const [cx, cy] = stack.pop()!;
    if (cx < rx || cy < ry || cx >= rx + rw || cy >= ry + rh) continue;
    const key = (cy - ry) * rw + (cx - rx);
    if (seen[key]) continue;
    seen[key] = 1;
    const i = (cy * 64 + cx) * 4;
    if (sa === 0) {
      if (buf[i + 3] !== 0) continue;
    } else if (buf[i] !== sr || buf[i + 1] !== sg || buf[i + 2] !== sb || buf[i + 3] !== sa) {
      continue;
    }
    buf[i] = nextRgba[0];
    buf[i + 1] = nextRgba[1];
    buf[i + 2] = nextRgba[2];
    buf[i + 3] = nextRgba[3];
    changed = true;
    stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
  }
  return changed;
}

/** Clear all 6 faces of an overlay PartKey (e.g. headO, rLegO) to transparent without touching Base. */
export function clearPartOverlay(buf: Uint8ClampedArray, partKey: PartKey, slim: boolean): boolean {
  if (!partKey.endsWith("O")) return false;
  const P = parts(slim);
  const part = P[partKey];
  if (!part) return false;
  let changed = false;
  for (const f of FACES) {
    const [rx, ry, rw, rh] = rect(part, f);
    for (let y = ry; y < ry + rh; y++) {
      for (let x = rx; x < rx + rw; x++) {
        const i = (y * 64 + x) * 4;
        if (buf[i] !== 0 || buf[i + 1] !== 0 || buf[i + 2] !== 0 || buf[i + 3] !== 0) {
          buf[i] = 0;
          buf[i + 1] = 0;
          buf[i + 2] = 0;
          buf[i + 3] = 0;
          changed = true;
        }
      }
    }
  }
  return changed;
}

/** Map a sheet-level (x, y) texel back to its base/overlay PartKey (for base-layer fallthrough). */
export function overlayToBaseTexel(hit: TexelHit, slim: boolean): { tx: number; ty: number } {
  if (!hit.partKey.endsWith("O")) return { tx: hit.tx, ty: hit.ty };
  const baseKey = hit.partKey.slice(0, -1) as PartKey;
  const P = parts(slim);
  const [rx, ry, rw, rh] = rect(P[baseKey], hit.face);
  return {
    tx: rx + Math.min(rw - 1, hit.lx),
    ty: ry + Math.min(rh - 1, hit.ly),
  };
}
