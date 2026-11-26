import decodeWebp, { init as initWebpDecode } from "@jsquash/webp/decode";
import type { RgbaImage } from "./image-codec";
import { WEBP_DEC_WASM_BASE64 } from "./vendor/webp_dec_wasm";

export const WEBP_ANIMATED_MESSAGE = "This WebP is animated. Upload a still PNG, JPEG, or WebP.";
export const WEBP_UNREADABLE_MESSAGE = "This WebP image could not be read. Try a still PNG, JPEG, or WebP.";

let initPromise: Promise<void> | null = null;

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/** Compile the embedded @jsquash/webp 1.5.0 decoder wasm and init its glue. Safe in Workers and in Node tests. */
export async function initWebpDecoder(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      // Workers typings expose Module as abstract (no constructor / compile).
      // The runtime still accepts a compiled module from the standard constructor.
      const WasmModule = WebAssembly.Module as unknown as new (bytes: BufferSource) => WebAssembly.Module;
      const wasmModule = new WasmModule(asArrayBuffer(base64ToBytes(WEBP_DEC_WASM_BASE64)));
      await initWebpDecode(wasmModule);
    })();
  }
  try {
    await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

export async function decodeWebpToRgba(buf: Uint8Array): Promise<RgbaImage> {
  await initWebpDecoder();
  const image = await decodeWebp(asArrayBuffer(buf));
  if (!image || !image.data || image.width < 1 || image.height < 1) {
    throw new Error("Decoding error");
  }
  return {
    width: image.width,
    height: image.height,
    data: new Uint8Array(image.data),
  };
}
