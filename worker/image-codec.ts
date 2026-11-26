import { zlibSync, unzlibSync } from "fflate";
import { decode as decodeJpeg } from "jpeg-js";
import { fromBase64, isPng, sniffImage } from "./png";

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array; // RGBA, length = width * height * 4
}

const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function readU32(buf: Uint8Array, off: number): number {
  return ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0;
}

function writeU32(buf: Uint8Array, off: number, value: number): void {
  buf[off] = (value >>> 24) & 0xff;
  buf[off + 1] = (value >>> 16) & 0xff;
  buf[off + 2] = (value >>> 8) & 0xff;
  buf[off + 3] = value & 0xff;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilter(filter: number, cur: Uint8Array, prev: Uint8Array, bpp: number): void {
  if (filter === 0) return;
  for (let i = 0; i < cur.length; i++) {
    const left = i >= bpp ? cur[i - bpp] : 0;
    const up = prev[i];
    const upLeft = i >= bpp ? prev[i - bpp] : 0;
    if (filter === 1) cur[i] = (cur[i] + left) & 0xff;
    else if (filter === 2) cur[i] = (cur[i] + up) & 0xff;
    else if (filter === 3) cur[i] = (cur[i] + ((left + up) >> 1)) & 0xff;
    else if (filter === 4) cur[i] = (cur[i] + paeth(left, up, upLeft)) & 0xff;
    else throw new Error("unsupported PNG filter");
  }
}

export function decodePng(buf: Uint8Array): RgbaImage {
  if (!isPng(buf)) throw new Error("not a PNG");
  let off = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idat: Uint8Array[] = [];
  let plte: Uint8Array | null = null;
  let trns: Uint8Array | null = null;

  while (off + 12 <= buf.length) {
    const len = readU32(buf, off);
    const type = String.fromCharCode(buf[off + 4], buf[off + 5], buf[off + 6], buf[off + 7]);
    const data = buf.subarray(off + 8, off + 8 + len);
    off += 12 + len;
    if (off > buf.length + 0) {
      if (off - 0 > buf.length) throw new Error("truncated PNG chunk");
    }
    if (type === "IHDR") {
      width = readU32(data, 0);
      height = readU32(data, 4);
      bitDepth = data[8];
      colorType = data[9];
      if (data[10] !== 0) throw new Error("unsupported PNG compression");
      if (data[11] !== 0) throw new Error("unsupported PNG filter method");
      interlace = data[12];
      if (interlace !== 0) throw new Error("interlaced PNG is not supported");
    } else if (type === "PLTE") {
      plte = data;
    } else if (type === "tRNS") {
      trns = data;
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") {
      break;
    }
  }
  if (!width || !height) throw new Error("PNG is missing IHDR");
  if (width > 4096 || height > 4096) throw new Error("PNG is too large");

  let total = 0;
  for (const part of idat) total += part.length;
  const compressed = new Uint8Array(total);
  let woff = 0;
  for (const part of idat) {
    compressed.set(part, woff);
    woff += part.length;
  }
  const inflated = unzlibSync(compressed);

  const channels = colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 3 ? 1 : colorType === 4 ? 2 : colorType === 6 ? 4 : 0;
  if (!channels) throw new Error("unsupported PNG color type");
  if (bitDepth !== 8 && !(bitDepth === 16 && colorType !== 3) && !(colorType === 3 && (bitDepth === 1 || bitDepth === 2 || bitDepth === 4 || bitDepth === 8))) {
    throw new Error("unsupported PNG bit depth");
  }

  const rgba = new Uint8Array(width * height * 4);
  if (bitDepth === 8) {
    const bpp = channels;
    const stride = width * bpp;
    let src = 0;
    let prev = new Uint8Array(stride);
    for (let y = 0; y < height; y++) {
      const filter = inflated[src++];
      const cur = inflated.subarray(src, src + stride);
      src += stride;
      // copy because unfilter mutates
      const row = new Uint8Array(cur);
      unfilter(filter, row, prev, bpp);
      prev = row;
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const p = x * bpp;
        if (colorType === 6) {
          rgba[i] = row[p];
          rgba[i + 1] = row[p + 1];
          rgba[i + 2] = row[p + 2];
          rgba[i + 3] = row[p + 3];
        } else if (colorType === 2) {
          rgba[i] = row[p];
          rgba[i + 1] = row[p + 1];
          rgba[i + 2] = row[p + 2];
          rgba[i + 3] = 255;
          if (trns && trns.length >= 6) {
            const tr = (trns[0] << 8) | trns[1];
            const tg = (trns[2] << 8) | trns[3];
            const tb = (trns[4] << 8) | trns[5];
            if (row[p] === tr && row[p + 1] === tg && row[p + 2] === tb) rgba[i + 3] = 0;
          }
        } else if (colorType === 0) {
          const g = row[p];
          rgba[i] = g;
          rgba[i + 1] = g;
          rgba[i + 2] = g;
          rgba[i + 3] = 255;
        } else if (colorType === 4) {
          const g = row[p];
          rgba[i] = g;
          rgba[i + 1] = g;
          rgba[i + 2] = g;
          rgba[i + 3] = row[p + 1];
        } else if (colorType === 3) {
          const idx = row[p];
          if (!plte || idx * 3 + 2 >= plte.length) throw new Error("PNG palette is invalid");
          rgba[i] = plte[idx * 3];
          rgba[i + 1] = plte[idx * 3 + 1];
          rgba[i + 2] = plte[idx * 3 + 2];
          rgba[i + 3] = trns && idx < trns.length ? trns[idx] : 255;
        }
      }
    }
  } else if (bitDepth === 16) {
    const bpp = channels * 2;
    const stride = width * bpp;
    let src = 0;
    let prev = new Uint8Array(stride);
    for (let y = 0; y < height; y++) {
      const filter = inflated[src++];
      const row = new Uint8Array(inflated.subarray(src, src + stride));
      src += stride;
      unfilter(filter, row, prev, bpp);
      prev = row;
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const p = x * bpp;
        if (colorType === 6) {
          rgba[i] = row[p];
          rgba[i + 1] = row[p + 2];
          rgba[i + 2] = row[p + 4];
          rgba[i + 3] = row[p + 6];
        } else if (colorType === 2) {
          rgba[i] = row[p];
          rgba[i + 1] = row[p + 2];
          rgba[i + 2] = row[p + 4];
          rgba[i + 3] = 255;
        } else if (colorType === 0) {
          rgba[i] = rgba[i + 1] = rgba[i + 2] = row[p];
          rgba[i + 3] = 255;
        } else if (colorType === 4) {
          rgba[i] = rgba[i + 1] = rgba[i + 2] = row[p];
          rgba[i + 3] = row[p + 2];
        }
      }
    }
  } else {
    // 1/2/4-bit palette
    const bits = bitDepth;
    const stride = Math.ceil((width * bits) / 8);
    let src = 0;
    let prev = new Uint8Array(stride);
    for (let y = 0; y < height; y++) {
      const filter = inflated[src++];
      const row = new Uint8Array(inflated.subarray(src, src + stride));
      src += stride;
      unfilter(filter, row, prev, 1);
      prev = row;
      for (let x = 0; x < width; x++) {
        const bitOff = x * bits;
        const byte = row[bitOff >> 3];
        const shift = 8 - bits - (bitOff & 7);
        const idx = (byte >> shift) & ((1 << bits) - 1);
        if (!plte || idx * 3 + 2 >= plte.length) throw new Error("PNG palette is invalid");
        const i = (y * width + x) * 4;
        rgba[i] = plte[idx * 3];
        rgba[i + 1] = plte[idx * 3 + 1];
        rgba[i + 2] = plte[idx * 3 + 2];
        rgba[i + 3] = trns && idx < trns.length ? trns[idx] : 255;
      }
    }
  }
  return { width, height, data: rgba };
}

export function encodePng(image: RgbaImage): Uint8Array {
  const { width, height, data } = image;
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const dest = y * (stride + 1);
    raw[dest] = 0;
    raw.set(data.subarray(y * stride, y * stride + stride), dest + 1);
  }
  const compressed = zlibSync(raw, { level: 6 });
  const ihdr = new Uint8Array(13);
  writeU32(ihdr, 0, width);
  writeU32(ihdr, 4, height);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const chunks = [chunk("IHDR", ihdr), chunk("IDAT", compressed), chunk("IEND", new Uint8Array(0))];
  let total = 8;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  out.set(PNG_SIG, 0);
  let off = 8;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  writeU32(out, 0, data.length);
  out[4] = type.charCodeAt(0);
  out[5] = type.charCodeAt(1);
  out[6] = type.charCodeAt(2);
  out[7] = type.charCodeAt(3);
  out.set(data, 8);
  const crcBuf = new Uint8Array(4 + data.length);
  crcBuf.set(out.subarray(4, 8), 0);
  crcBuf.set(data, 4);
  writeU32(out, 8 + data.length, crc32(crcBuf));
  return out;
}

/**
 * jpeg-js fallback. Not used on the live Worker upload path (`prepareReference`)
 * or for model-output JPEG in `decodeGenerated`. Kept for Node tests only.
 */
export function decodeJpegToRgba(buf: Uint8Array): RgbaImage {
  const decoded = decodeJpeg(buf, { useTArray: true });
  return { width: decoded.width, height: decoded.height, data: new Uint8Array(decoded.data) };
}

/** Parse WebP canvas size from the RIFF header (no pixel decode). */
export function readWebpSize(buf: Uint8Array): { width: number; height: number } | null {
  if (sniffImage(buf) !== "webp" || buf.length < 30) return null;
  const four = (o: number) => String.fromCharCode(buf[o], buf[o + 1], buf[o + 2], buf[o + 3]);
  if (four(0) !== "RIFF" || four(8) !== "WEBP") return null;
  const kind = four(12);
  if (kind === "VP8X" && buf.length >= 30) {
    const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { width: w, height: h };
  }
  if (kind === "VP8L" && buf.length >= 25) {
    const bits = buf[21] | (buf[22] << 8) | (buf[23] << 16) | (buf[24] << 24);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (kind === "VP8 " && buf.length >= 30) {
    // lossy keyframe: 3 byte frame tag starting at 20, then 0x9d 0x01 0x2a, then 16-bit w/h
    const start = 20;
    if (buf[start + 3] === 0x9d && buf[start + 4] === 0x01 && buf[start + 5] === 0x2a) {
      const w = buf[start + 6] | (buf[start + 7] << 8);
      const h = buf[start + 8] | (buf[start + 9] << 8);
      return { width: w & 0x3fff, height: h & 0x3fff };
    }
  }
  return null;
}

/** VP8X feature byte: Animation is bit 1 (0x02) of the first flags byte at offset 20. */
export function isAnimatedWebp(buf: Uint8Array): boolean {
  if (sniffImage(buf) !== "webp" || buf.length < 21) return false;
  const four = (o: number) => String.fromCharCode(buf[o], buf[o + 1], buf[o + 2], buf[o + 3]);
  if (four(0) !== "RIFF" || four(8) !== "WEBP") return false;
  if (four(12) !== "VP8X") return false;
  return (buf[20] & 0x02) !== 0;
}

export function decodeImage(buf: Uint8Array): RgbaImage {
  const kind = sniffImage(buf);
  if (kind === "png") return decodePng(buf);
  // User-upload and model JPEGs must use the wasm decoder (`decodeJpegToRgbaWasm`).
  if (kind === "jpeg") throw new Error("jpeg_use_wasm");
  if (kind === "webp") {
    throw new Error("webp_needs_resize");
  }
  throw new Error("unsupported image");
}

export function tryDecodeImage(buf: Uint8Array): RgbaImage | null {
  try {
    return decodeImage(buf);
  } catch {
    return null;
  }
}

export function bytesFromModelImage(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (typeof value === "string") return fromBase64(value);
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    if (rec.image !== undefined) return bytesFromModelImage(rec.image);
    if (typeof rec.data === "string") return fromBase64(rec.data);
    if (rec.data instanceof Uint8Array) return rec.data;
  }
  throw new Error("The image model did not return an image.");
}

export function resizeNearest(src: RgbaImage, tw: number, th: number): RgbaImage {
  const data = new Uint8Array(tw * th * 4);
  for (let y = 0; y < th; y++) {
    const sy = Math.min(src.height - 1, Math.floor((y * src.height) / th));
    for (let x = 0; x < tw; x++) {
      const sx = Math.min(src.width - 1, Math.floor((x * src.width) / tw));
      const si = (sy * src.width + sx) * 4;
      const di = (y * tw + x) * 4;
      data[di] = src.data[si];
      data[di + 1] = src.data[si + 1];
      data[di + 2] = src.data[si + 2];
      data[di + 3] = src.data[si + 3];
    }
  }
  return { width: tw, height: th, data };
}

/** Bilinear resize; used for reference photos so they stay under the model input cap. */
export function resizeBilinear(src: RgbaImage, tw: number, th: number): RgbaImage {
  const data = new Uint8Array(tw * th * 4);
  const xRatio = tw === 1 ? 0 : (src.width - 1) / (tw - 1);
  const yRatio = th === 1 ? 0 : (src.height - 1) / (th - 1);
  for (let y = 0; y < th; y++) {
    const sy = y * yRatio;
    const y0 = Math.floor(sy);
    const y1 = Math.min(src.height - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < tw; x++) {
      const sx = x * xRatio;
      const x0 = Math.floor(sx);
      const x1 = Math.min(src.width - 1, x0 + 1);
      const fx = sx - x0;
      const di = (y * tw + x) * 4;
      for (let c = 0; c < 4; c++) {
        const p00 = src.data[(y0 * src.width + x0) * 4 + c];
        const p10 = src.data[(y0 * src.width + x1) * 4 + c];
        const p01 = src.data[(y1 * src.width + x0) * 4 + c];
        const p11 = src.data[(y1 * src.width + x1) * 4 + c];
        const a = p00 * (1 - fx) + p10 * fx;
        const b = p01 * (1 - fx) + p11 * fx;
        data[di + c] = Math.round(a * (1 - fy) + b * fy);
      }
    }
  }
  return { width: tw, height: th, data };
}

/** Fit inside maxW x maxH, preserving aspect. No upscale. */
export function fitInside(src: RgbaImage, maxW: number, maxH: number, nearest = false): RgbaImage {
  if (src.width <= maxW && src.height <= maxH) return src;
  const scale = Math.min(maxW / src.width, maxH / src.height);
  const tw = Math.max(1, Math.round(src.width * scale));
  const th = Math.max(1, Math.round(src.height * scale));
  return nearest ? resizeNearest(src, tw, th) : resizeBilinear(src, tw, th);
}

export function containInBox(src: RgbaImage, boxW: number, boxH: number): RgbaImage {
  const scale = Math.min(boxW / src.width, boxH / src.height);
  const tw = Math.max(1, Math.round(src.width * scale));
  const th = Math.max(1, Math.round(src.height * scale));
  const fitted = resizeBilinear(src, tw, th);
  const data = new Uint8Array(boxW * boxH * 4);
  const ox = Math.floor((boxW - tw) / 2);
  const oy = Math.floor((boxH - th) / 2);
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const si = (y * tw + x) * 4;
      const di = ((y + oy) * boxW + (x + ox)) * 4;
      data[di] = fitted.data[si];
      data[di + 1] = fitted.data[si + 1];
      data[di + 2] = fitted.data[si + 2];
      data[di + 3] = fitted.data[si + 3];
    }
  }
  return { width: boxW, height: boxH, data };
}
