/**
 * Compose a front-facing character view from a Minecraft 64×64 UV atlas.
 * Used only as the vision-model input for output moderation — does not
 * change generation or editing logic.
 *
 * Classic UV fronts (index 3 = front in top/underside/right/front/left/back):
 * head [8,8], body [20,20], R arm [44,20], L arm [36,52], R leg [4,20], L leg [20,52].
 * Slim arms use width 3 at [44,20] / [36,52] with a 1px gap — we sample classic 4px.
 */

import { decodePng, encodePng, type RgbaImage } from "../image-codec";

function blank(w: number, h: number): RgbaImage {
  return { width: w, height: h, data: new Uint8Array(w * h * 4) };
}

function blit(
  src: RgbaImage,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dest: RgbaImage,
  dx: number,
  dy: number,
): void {
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const si = ((sy + y) * src.width + (sx + x)) * 4;
      const di = ((dy + y) * dest.width + (dx + x)) * 4;
      const a = src.data[si + 3] ?? 0;
      if (a === 0) continue;
      dest.data[di] = src.data[si]!;
      dest.data[di + 1] = src.data[si + 1]!;
      dest.data[di + 2] = src.data[si + 2]!;
      dest.data[di + 3] = a;
    }
  }
}

function scaleNearest(src: RgbaImage, factor: number): RgbaImage {
  const out = blank(src.width * factor, src.height * factor);
  for (let y = 0; y < out.height; y++) {
    for (let x = 0; x < out.width; x++) {
      const sx = Math.floor(x / factor);
      const sy = Math.floor(y / factor);
      const si = (sy * src.width + sx) * 4;
      const di = (y * out.width + x) * 4;
      out.data[di] = src.data[si]!;
      out.data[di + 1] = src.data[si + 1]!;
      out.data[di + 2] = src.data[si + 2]!;
      out.data[di + 3] = src.data[si + 3]!;
    }
  }
  return out;
}

/**
 * Build a 16×32 front sprite from a 64×64 UV, then upscale 8× → 128×256 PNG
 * so the vision model sees a readable character rather than a UV sheet.
 */
export function renderFrontViewPngFromUv(uvPng: Uint8Array): Uint8Array {
  const uv = decodePng(uvPng);
  if (uv.width !== 64 || uv.height !== 64) {
    // Not a standard UV — fall back to the original bytes for moderation.
    return uvPng;
  }
  const sprite = blank(16, 32);
  // Base layer fronts
  blit(uv, 8, 8, 8, 8, sprite, 4, 0); // head
  blit(uv, 20, 20, 8, 12, sprite, 4, 8); // body
  blit(uv, 44, 20, 4, 12, sprite, 0, 8); // right arm (viewer left)
  blit(uv, 36, 52, 4, 12, sprite, 12, 8); // left arm
  blit(uv, 4, 20, 4, 12, sprite, 4, 20); // right leg
  blit(uv, 20, 52, 4, 12, sprite, 8, 20); // left leg
  // Overlay fronts (hat / jacket) where opaque
  blit(uv, 40, 8, 8, 8, sprite, 4, 0);
  blit(uv, 20, 36, 8, 12, sprite, 4, 8);
  blit(uv, 44, 36, 4, 12, sprite, 0, 8);
  blit(uv, 52, 52, 4, 12, sprite, 12, 8);
  blit(uv, 4, 36, 4, 12, sprite, 4, 20);
  blit(uv, 4, 52, 4, 12, sprite, 8, 20);
  const big = scaleNearest(sprite, 8);
  return encodePng(big);
}
