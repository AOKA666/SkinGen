import { FACES, parts, rect, type PartKey } from "./uv";

export type ArmModel = "classic" | "slim";

const ARM_PARTS: readonly PartKey[] = ["rArm", "lArm", "rArmO", "lArmO"];

/** Classic 16x16 bounding boxes for the 4 arm UV regions on a 64x64 Minecraft skin. */
const ARM_CLEAR_BOXES: ReadonlyArray<readonly [number, number, number, number]> = [
  [40, 16, 16, 16], // rArm
  [40, 32, 16, 16], // rArmO
  [32, 48, 16, 16], // lArm
  [48, 48, 16, 16], // lArmO
];

/**
 * Detect whether a 64x64 Minecraft skin RGBA buffer uses Classic (4px) or Slim (3px) arm UVs.
 * Slim skins leave the two rightmost classic arm columns transparent:
 * rArm (x=54..55, y=20..31) and lArm (x=46..47, y=52..63).
 */
export function detectSkinArmModel(rgba: Uint8ClampedArray | Uint8Array): ArmModel {
  if (rgba.length < 64 * 64 * 4) return "classic";
  let transparent = 0;
  const check = (x0: number, y0: number) => {
    for (let y = y0; y < y0 + 12; y++) {
      for (let x = x0; x < x0 + 2; x++) {
        if ((rgba[(y * 64 + x) * 4 + 3] ?? 0) < 16) transparent++;
      }
    }
  };
  check(54, 20); // classic-only rArm columns
  check(46, 52); // classic-only lArm columns
  return transparent >= 40 ? "slim" : "classic";
}

/**
 * Convert arm UV regions (rArm, lArm, rArmO, lArmO) of a 64x64 skin between Classic (4px) and Slim (3px).
 * Clears the full classic arm bounding boxes first so stray 4px texels (e.g. classic rArmO.top column x=47)
 * can NEVER leak into slim rArmO.bottom (hand palm) or leave stray artifacts.
 */
export function convertSkinArmModelRgba(
  src: Uint8ClampedArray | Uint8Array,
  fromModel: ArmModel,
  toModel: ArmModel,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  out.set(src);
  if (fromModel === toModel || src.length < 64 * 64 * 4) return out;

  // Wipe all 4 arm UV regions completely before remapping.
  for (const [bx, by, bw, bh] of ARM_CLEAR_BOXES) {
    for (let y = by; y < by + bh; y++) {
      for (let x = bx; x < bx + bw; x++) {
        const o = (y * 64 + x) * 4;
        out[o] = 0;
        out[o + 1] = 0;
        out[o + 2] = 0;
        out[o + 3] = 0;
      }
    }
  }

  const srcP = parts(fromModel === "slim");
  const dstP = parts(toModel === "slim");

  for (const partKey of ARM_PARTS) {
    for (const face of FACES) {
      const [sx, sy, sw, sh] = rect(srcP[partKey], face);
      const [dx, dy, dw, dh] = rect(dstP[partKey], face);
      const h = Math.min(sh, dh);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < dw; x++) {
          let srcX = x;
          if (sw === 4 && dw === 3) {
            // Classic 4px -> Slim 3px: preserve outer edge (0), center (1), and inner edge (3).
            srcX = x === 0 ? 0 : x === 1 ? 1 : 3;
          } else if (sw === 3 && dw === 4) {
            // Slim 3px -> Classic 4px: preserve outer edge (0), duplicate center (1), preserve inner edge (2).
            srcX = x === 0 ? 0 : x <= 2 ? 1 : 2;
          } else if (sw !== dw) {
            srcX = Math.min(sw - 1, Math.floor((x * sw) / Math.max(1, dw)));
          }
          const so = ((sy + y) * 64 + (sx + srcX)) * 4;
          const doff = ((dy + y) * 64 + (dx + x)) * 4;
          out[doff] = src[so]!;
          out[doff + 1] = src[so + 1]!;
          out[doff + 2] = src[so + 2]!;
          out[doff + 3] = src[so + 3]!;
        }
      }
    }
  }

  return out;
}

/** Auto-detect the skin's current arm UV layout and convert only if it differs from `targetModel`. */
export function ensureSkinArmModelRgba(
  src: Uint8ClampedArray | Uint8Array,
  targetModel: ArmModel,
): { data: Uint8ClampedArray; converted: boolean } {
  if (src.length < 64 * 64 * 4) {
    return { data: new Uint8ClampedArray(src), converted: false };
  }
  const detected = detectSkinArmModel(src);
  if (detected === targetModel) {
    return { data: new Uint8ClampedArray(src), converted: false };
  }
  return {
    data: convertSkinArmModelRgba(src, detected, targetModel),
    converted: true,
  };
}
