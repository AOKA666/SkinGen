/**
 * Client-side image preparation for uploads up to 20 MB, including iPhone HEIC/HEIF.
 * Converts HEIC/HEIF and oversized images to clean JPEG/PNG <= 8 MB so the Worker
 * always receives a supported PNG, JPEG, or WebP payload.
 */

export const MAX_CLIENT_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB user-facing limit
export const WORKER_UPLOAD_CAP_BYTES = 8 * 1024 * 1024; // 8 MB Worker cap
// Minecraft skins are 64×64 (8×8 face). Capping photos at 1024px cuts upload,
// base64, and vision-model latency while preserving every outfit detail.
const MAX_UPLOAD_DIMENSION = 1024;
const PASSTHROUGH_BYTES = 512 * 1024;

export function isHeicFile(file: File): boolean {
  const type = (file.type || "").toLowerCase();
  if (type === "image/heic" || type === "image/heif" || type === "image/heic-sequence" || type === "image/heif-sequence") {
    return true;
  }
  const name = (file.name || "").toLowerCase();
  return name.endsWith(".heic") || name.endsWith(".heif");
}

export function isSupportedUploadFile(file: File): boolean {
  const type = (file.type || "").toLowerCase();
  if (type === "image/png" || type === "image/jpeg" || type === "image/jpg" || type === "image/webp") {
    return true;
  }
  if (isHeicFile(file)) return true;
  const name = (file.name || "").toLowerCase();
  return (
    name.endsWith(".png") ||
    name.endsWith(".jpg") ||
    name.endsWith(".jpeg") ||
    name.endsWith(".webp")
  );
}

function replaceExt(name: string, ext: string): string {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name || "photo";
  return `${base}.${ext}`;
}

async function decodeToCanvas(source: Blob): Promise<HTMLCanvasElement> {
  if (typeof createImageBitmap === "function") {
    const bmp = await createImageBitmap(source);
    const scale = Math.min(1, MAX_UPLOAD_DIMENSION / Math.max(bmp.width, bmp.height, 1));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bmp.close();
      throw new Error("Canvas unavailable.");
    }
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    return canvas;
  }
  const url = URL.createObjectURL(source);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image."));
      el.src = url;
    });
    const scale = Math.min(1, MAX_UPLOAD_DIMENSION / Math.max(img.naturalWidth, img.naturalHeight, 1));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable.");
    ctx.drawImage(img, 0, 0, w, h);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function canvasToJpegFile(canvas: HTMLCanvasElement, originalName: string, quality = 0.88): Promise<File> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not encode image."))),
      "image/jpeg",
      quality,
    );
  });
  return new File([blob], replaceExt(originalName, "jpg"), { type: "image/jpeg" });
}

export async function prepareImageForUpload(file: File, serverCapBytes = WORKER_UPLOAD_CAP_BYTES): Promise<File> {
  if (file.size > MAX_CLIENT_UPLOAD_BYTES) {
    throw new Error("This file is larger than 20 MB. Choose a smaller PNG, JPEG, WebP, or HEIC photo.");
  }

  if (isHeicFile(file)) {
    // 1. Try native browser decode (Safari / macOS / iOS WebKit).
    try {
      const canvas = await decodeToCanvas(file);
      return await canvasToJpegFile(canvas, file.name, 0.88);
    } catch {
      // 2. Lazy-load heic2any decoder only when native decoding is unavailable.
      try {
        const mod = (await import("heic2any")) as {
          default: (opts: { blob: Blob; toType: string; quality: number }) => Promise<Blob | Blob[]>;
        };
        const out = await mod.default({ blob: file, toType: "image/jpeg", quality: 0.88 });
        const blob = Array.isArray(out) ? out[0] : out;
        if (!blob) throw new Error("HEIC conversion returned empty data.");
        const converted = new File([blob], replaceExt(file.name, "jpg"), { type: "image/jpeg" });
        if (converted.size > serverCapBytes) {
          const canvas = await decodeToCanvas(converted);
          return await canvasToJpegFile(canvas, file.name, 0.82);
        }
        return converted;
      } catch {
        throw new Error(
          "Could not read this HEIC photo in your browser. Try exporting it as JPEG or PNG and uploading again.",
        );
      }
    }
  }

  // Standard PNG/JPEG/WebP: skip re-encoding only when already compact;
  // otherwise resize down to MAX_UPLOAD_DIMENSION (1024px) to speed up
  // upload and vision-model inference without losing Minecraft skin detail.
  const targetBytes = Math.min(serverCapBytes, PASSTHROUGH_BYTES);
  if (file.size <= targetBytes) return file;

  const canvas = await decodeToCanvas(file);
  let out = await canvasToJpegFile(canvas, file.name, 0.86);
  if (out.size > serverCapBytes) {
    out = await canvasToJpegFile(canvas, file.name, 0.72);
  }
  if (out.size > serverCapBytes) {
    throw new Error("This photo could not be compressed under 8 MB. Try a smaller image.");
  }
  return out;
}
