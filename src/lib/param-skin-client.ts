import {
  PRESETS,
  randomSpec,
  render,
  sanitize,
  type SkinSpec,
} from "../../shared/param-skin/index.ts";

export { PRESETS, randomSpec, sanitize };
export type { SkinSpec };

export function pixelsToPngBlob(pixels: Uint8ClampedArray, width = 64, height = 64): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.reject(new Error("Could not paint the skin sheet."));
  ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not encode the skin PNG."));
    }, "image/png");
  });
}

export async function assembleSpecBlobs(input: unknown): Promise<{
  spec: SkinSpec;
  worn: Blob;
  debug: Blob;
}> {
  const spec = sanitize(input);
  const worn = await pixelsToPngBlob(render(spec, false).pixels);
  const debug = await pixelsToPngBlob(render(spec, true).pixels);
  return { spec, worn, debug };
}

export function formatSpecJson(spec: SkinSpec): string {
  return JSON.stringify(spec, null, 2);
}
