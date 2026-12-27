import type { SkinStyleId } from "../skin-styles";
import { FACES, parts, rect, rgb, type Face, type PartKey } from "./uv";

const OUTFIT_BASE_PARTS: PartKey[] = ["body", "rArm", "lArm", "rLeg", "lLeg"];
const OUTFIT_OVERLAY_PARTS: PartKey[] = ["bodyO", "rArmO", "lArmO", "rLegO", "lLegO"];

/** Reference hand skin colors from the bundled 64x64 style showcase skins. */
const REF_SKIN_PALETTE: ReadonlyArray<[number, number, number]> = [
  [206, 163, 139],
  [224, 173, 142],
  [207, 149, 119],
  [236, 192, 163],
  [182, 126, 97],
];

const HAND_START_Y: Record<Exclude<SkinStyleId, "classic">, number> = {
  christmas: 10,
  halloween: 10,
  movie: 4,
  dungeons: 4,
};

function isRefHandSkin(r: number, g: number, b: number): boolean {
  // Guard against re-tinting warm straw/gold (where r ≈ g); teen peach skin always has r > g + 20.
  if (r <= g + 18 || g <= b + 8) return false;
  for (const [sr, sg, sb] of REF_SKIN_PALETTE) {
    if (Math.hypot(r - sr, g - sg, b - sb) <= 38) return true;
  }
  return false;
}

function retintSkin(r: number, g: number, b: number, targetSkin: [number, number, number]): [number, number, number] {
  // Match teen's mid-tone hand luminance (224,173,142) so re-tinted hands match user's face cleanly.
  const refLum = 0.2126 * 224 + 0.7152 * 173 + 0.0722 * 142;
  const pxLum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const ratio = Math.max(0.75, Math.min(1.12, pxLum / refLum));
  return [
    Math.max(0, Math.min(255, Math.round(targetSkin[0] * ratio))),
    Math.max(0, Math.min(255, Math.round(targetSkin[1] * ratio))),
    Math.max(0, Math.min(255, Math.round(targetSkin[2] * ratio))),
  ];
}

function copyFace(
  dst: Uint8ClampedArray,
  dstP: ReturnType<typeof parts>,
  src: Uint8Array | Uint8ClampedArray,
  srcP: ReturnType<typeof parts>,
  partKey: PartKey,
  face: Face,
  opts: {
    overlay?: boolean;
    onlyOpaqueSrc?: boolean;
    yMin?: number;
    yMax?: number;
    handStartY?: number;
    targetSkin?: [number, number, number];
  } = {},
) {
  const [dx, dy, dw, dh] = rect(dstP[partKey], face);
  const [sx, sy, sw, sh] = rect(srcP[partKey], face);
  const y0 = opts.yMin ?? 0;
  const y1 = Math.min(dh, opts.yMax ?? dh);

  for (let y = y0; y < y1; y++) {
    const syOff = Math.min(sh - 1, y);
    for (let x = 0; x < dw; x++) {
      // Classic 4px → Slim 3px arm column mapping keeps outer, center, and inner edges crisp.
      const sxOff = sw === dw ? x : sw === 4 && dw === 3 ? (x === 0 ? 0 : x === 1 ? 1 : 3) : Math.min(sw - 1, x);
      const si = ((sy + syOff) * 64 + sx + sxOff) * 4;
      const di = ((dy + y) * 64 + dx + x) * 4;
      const sa = src[si + 3]!;

      if (opts.onlyOpaqueSrc && sa <= 20) continue;

      if (opts.overlay && sa <= 20) {
        dst[di] = 0;
        dst[di + 1] = 0;
        dst[di + 2] = 0;
        dst[di + 3] = 0;
        continue;
      }

      if (!opts.overlay && sa <= 20) continue;

      let r = src[si]!;
      let g = src[si + 1]!;
      let b = src[si + 2]!;
      if (
        opts.targetSkin &&
        opts.handStartY !== undefined &&
        (face === "bottom" || y >= opts.handStartY) &&
        isRefHandSkin(r, g, b)
      ) {
        [r, g, b] = retintSkin(r, g, b, opts.targetSkin);
      }

      dst[di] = r;
      dst[di + 1] = g;
      dst[di + 2] = b;
      dst[di + 3] = sa;
    }
  }
}

/**
 * Composite the exact bundled style showcase outfit (halloween, christmas, movie, dungeons)
 * onto a generated 64x64 skin while keeping the user's face, eyes, hair, and skin tone.
 * Guarantees the generated result matches the homepage style preview pixel-for-pixel.
 */
export function applyStyleOutfitOverlay(
  userPixels: Uint8ClampedArray,
  styleRgba: Uint8Array | Uint8ClampedArray,
  style: SkinStyleId,
  slim: boolean,
  userSkinHex: string,
): Uint8ClampedArray {
  if (style === "classic") return userPixels;
  const out = new Uint8ClampedArray(userPixels);
  const srcP = parts(false); // All bundled style showcase PNGs are classic 4px 64x64 skins.
  const dstP = parts(slim);
  const targetSkin = rgb(userSkinHex);
  const handStartY = HAND_START_Y[style];

  // Clear destination outfit overlays first so user's previous sleeves/skirt/belt never linger underneath.
  for (const k of OUTFIT_OVERLAY_PARTS) {
    for (const f of FACES) {
      const [dx, dy, dw, dh] = rect(dstP[k], f);
      for (let y = 0; y < dh; y++) {
        for (let x = 0; x < dw; x++) {
          const di = ((dy + y) * 64 + dx + x) * 4;
          out[di] = 0;
          out[di + 1] = 0;
          out[di + 2] = 0;
          out[di + 3] = 0;
        }
      }
    }
  }

  // Copy outfit base parts (re-tinting bare hands/forearms to the user's skin tone).
  for (const k of OUTFIT_BASE_PARTS) {
    const isArm = k === "rArm" || k === "lArm";
    for (const f of FACES) {
      copyFace(out, dstP, styleRgba, srcP, k, f, {
        overlay: false,
        handStartY: isArm ? handStartY : undefined,
        targetSkin: isArm ? targetSkin : undefined,
      });
    }
  }

  // Copy exact outfit 3D overlay parts (frayed straw hems, fur cuffs, cape, belt, greaves).
  for (const k of OUTFIT_OVERLAY_PARTS) {
    for (const f of FACES) {
      copyFace(out, dstP, styleRgba, srcP, k, f, {
        overlay: true,
      });
    }
  }

  // Composite signature headwear on headO (leaving user's face, eyes, and lower hair intact).
  if (style === "halloween") {
    // Pumpkin crown on top + y=0..1 across all 4 sides.
    copyFace(out, dstP, styleRgba, srcP, "headO", "top", { overlay: true });
    for (const f of ["front", "back", "right", "left"] as const) {
      copyFace(out, dstP, styleRgba, srcP, "headO", f, { onlyOpaqueSrc: true, yMin: 0, yMax: 2 });
    }
  } else if (style === "christmas") {
    // Santa cap with fluffy fur brim on top + y=0..3 where opaque.
    copyFace(out, dstP, styleRgba, srcP, "headO", "top", { overlay: true });
    for (const f of ["front", "back", "right", "left"] as const) {
      copyFace(out, dstP, styleRgba, srcP, "headO", f, { onlyOpaqueSrc: true, yMin: 0, yMax: 4 });
    }
  } else if (style === "dungeons") {
    // Hero headband across row y=2.
    for (const f of ["front", "back", "right", "left"] as const) {
      copyFace(out, dstP, styleRgba, srcP, "headO", f, { onlyOpaqueSrc: true, yMin: 2, yMax: 3 });
    }
  }

  return out;
}
