/**
 * Client-side image preparation for uploads up to 20 MB, including iPhone HEIC/HEIF,
 * AVIF, GIF (first frame), BMP, JFIF, TIFF, and extensionless gallery photos.
 * Converts non-native or oversized images to clean JPEG <= 8 MB (and <= 768px max
 * side) so the Worker always receives a fast, supported PNG, JPEG, or WebP payload.
 */

export const MAX_CLIENT_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB user-facing limit
export const WORKER_UPLOAD_CAP_BYTES = 8 * 1024 * 1024; // 8 MB Worker cap
// Minecraft skins are 64×64 (8×8 face). Capping photos at 768px cuts upload,
// base64, and vision-model latency while preserving outfit and hair detail.
const MAX_UPLOAD_DIMENSION = 768;
const PASSTHROUGH_BYTES = 512 * 1024;

const NATIVE_IMAGE_TYPES = new Set(["image/png", "image/x-png", "image/jpeg", "image/jpg", "image/pjpeg", "image/webp"]);
const NATIVE_IMAGE_EXTS = [".png", ".jpg", ".jpeg", ".webp"];
const EXTRA_IMAGE_TYPES = new Set(["image/avif", "image/gif", "image/bmp", "image/x-ms-bmp", "image/tiff"]);
const EXTRA_IMAGE_EXTS = [".jpe", ".jfif", ".avif", ".gif", ".bmp", ".tif", ".tiff"];
const REJECTED_EXTS = [
  ".svg", ".pdf", ".mp4", ".mov", ".webm", ".mkv", ".avi", ".mp3", ".wav",
  ".txt", ".md", ".csv", ".json", ".xml", ".html", ".zip", ".rar", ".7z",
  ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".exe", ".apk", ".dmg",
];

function lowerExt(name: string): string {
  const n = (name || "").toLowerCase().trim();
  const dot = n.lastIndexOf(".");
  if (dot <= 0 || dot === n.length - 1) return "";
  const ext = n.slice(dot);
  return /^\.[a-z0-9]{1,8}$/.test(ext) ? ext : "";
}

export function describeUnsupportedFile(file: File): string {
  const ext = lowerExt(file.name);
  if (ext) return `${ext.toUpperCase().slice(1)} files`;
  const type = (file.type || "").toLowerCase().trim();
  if (type && type !== "application/octet-stream") return `${type} files`;
  return "This file";
}

export function isHeicFile(file: File): boolean {
  const type = (file.type || "").toLowerCase();
  if (type === "image/heic" || type === "image/heif" || type === "image/heic-sequence" || type === "image/heif-sequence") {
    return true;
  }
  const name = (file.name || "").toLowerCase();
  return name.endsWith(".heic") || name.endsWith(".heif");
}

function isNativeWorkerFormat(file: File): boolean {
  const type = (file.type || "").toLowerCase().trim();
  if (type === "image/png" || type === "image/jpeg" || type === "image/jpg" || type === "image/webp") {
    return true;
  }
  const ext = lowerExt(file.name);
  return !type && NATIVE_IMAGE_EXTS.includes(ext);
}

export function isSupportedUploadFile(file: File): boolean {
  const type = (file.type || "").toLowerCase().trim();
  const ext = lowerExt(file.name);
  if (ext && REJECTED_EXTS.includes(ext)) return false;
  if (type === "image/svg+xml") return false;
  if (type && (type.startsWith("video/") || type.startsWith("audio/") || type.startsWith("text/"))) return false;
  if (type === "application/pdf" || type === "application/zip") return false;
  if (NATIVE_IMAGE_TYPES.has(type) || EXTRA_IMAGE_TYPES.has(type)) return true;
  if (type.startsWith("image/")) return true;
  if (isHeicFile(file)) return true;
  if (NATIVE_IMAGE_EXTS.includes(ext) || EXTRA_IMAGE_EXTS.includes(ext)) return true;
  // Some Android galleries / chat apps return extensionless files with empty or
  // octet-stream MIME types — let the browser attempt to decode them as images.
  if (!ext && (!type || type === "application/octet-stream")) return true;
  return false;
}

function replaceExt(name: string, ext: string): string {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name || "photo";
  return `${base}.${ext}`;
}

async function decodeToCanvas(source: Blob): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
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
    const origW = bmp.width;
    const origH = bmp.height;
    bmp.close();
    return { canvas, width: origW, height: origH };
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
    return { canvas, width: img.naturalWidth, height: img.naturalHeight };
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
      const { canvas } = await decodeToCanvas(file);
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
          const { canvas } = await decodeToCanvas(converted);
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

  // Decode to normalize non-native formats (AVIF, GIF first frame, BMP, JFIF,
  // TIFF, extensionless blobs) and always cap dimensions at MAX_UPLOAD_DIMENSION
  // (768px) even when file size is under 512 KB to keep vision calls fast.
  const targetBytes = Math.min(serverCapBytes, PASSTHROUGH_BYTES);
  const native = isNativeWorkerFormat(file);
  let decoded: { canvas: HTMLCanvasElement; width: number; height: number };
  try {
    decoded = await decodeToCanvas(file);
  } catch {
    const label = describeUnsupportedFile(file);
    throw new Error(
      `${label} could not be read as an image. Choose a PNG, JPEG, WebP, HEIC, AVIF, or GIF image (up to 20 MB).`,
    );
  }

  if (native && file.size <= targetBytes && Math.max(decoded.width, decoded.height) <= MAX_UPLOAD_DIMENSION) {
    return file;
  }

  let out = await canvasToJpegFile(decoded.canvas, file.name, 0.86);
  if (out.size > serverCapBytes) {
    out = await canvasToJpegFile(decoded.canvas, file.name, 0.72);
  }
  if (out.size > serverCapBytes) {
    throw new Error("This photo could not be compressed under 8 MB. Try a smaller image.");
  }
  return out;
}
