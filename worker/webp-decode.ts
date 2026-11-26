import decodeWebp, { init as initWebpDecode } from "@jsquash/webp/decode";
import type { RgbaImage } from "./image-codec";

export const WEBP_ANIMATED_MESSAGE = "This WebP is animated. Upload a still PNG, JPEG, or WebP.";
export const WEBP_UNREADABLE_MESSAGE = "This WebP image could not be read. Try a still PNG, JPEG, or WebP.";

/** Wrangler binds `worker/vendor/webp_dec.wasm` as a CompiledWasm module. Set from the Worker entry. */
let boundWasmModule: WebAssembly.Module | undefined;

export function bindWebpDecWasm(mod: WebAssembly.Module): void {
  boundWasmModule = mod;
}

let initPromise: Promise<void> | null = null;

function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function resolveWasmSource(): Promise<WebAssembly.Module | ArrayBuffer> {
  if (boundWasmModule) return boundWasmModule;
  // Node tests only. The live Worker binds a wrangler CompiledWasm module from index.ts
  // and never takes this branch. Typed `node:fs` imports are unavailable in the Worker tsconfig.
  const dynamicImport = new Function("spec", "return import(spec)") as (spec: string) => Promise<{
    readFileSync?: (path: string) => Uint8Array;
    fileURLToPath?: (url: URL | string) => string;
  }>;
  const metaUrl = (import.meta as { url?: string }).url;
  if (!metaUrl) throw new Error("WebP decoder wasm module is not bound");
  const fs = await dynamicImport("node:fs");
  const urlMod = await dynamicImport("node:url");
  if (!fs.readFileSync || !urlMod.fileURLToPath) {
    throw new Error("WebP decoder wasm module is not bound");
  }
  const path = urlMod.fileURLToPath(new URL("./vendor/webp_dec.wasm", metaUrl));
  return asArrayBuffer(new Uint8Array(fs.readFileSync(path)));
}

async function instantiateDecoder(
  source: WebAssembly.Module | ArrayBuffer,
  imports: WebAssembly.Imports,
): Promise<WebAssembly.Instance> {
  const instantiate = WebAssembly.instantiate as unknown as (
    src: WebAssembly.Module | BufferSource,
    importObject?: WebAssembly.Imports,
  ) => Promise<WebAssembly.Instance | { instance: WebAssembly.Instance }>;
  const result = await instantiate(source, imports);
  if (result instanceof WebAssembly.Instance) return result;
  if (result && typeof result === "object" && "instance" in result) {
    return (result as { instance: WebAssembly.Instance }).instance;
  }
  throw new Error("WebAssembly.instantiate did not return an instance");
}

/**
 * Init via jsquash `init(options)` with a custom `instantiateWasm` that only calls
 * `WebAssembly.instantiate` (async). This avoids jsquash's default
 * default Instance constructor path, which is not safe on the Worker isolate.
 * Do not compile wasm from embedded base64 with the Module constructor at request time.
 */
export async function initWebpDecoder(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      let instantiated: Promise<void> | undefined;
      await initWebpDecode({
        instantiateWasm(
          imports: WebAssembly.Imports,
          onSuccess: (instance: WebAssembly.Instance) => void,
        ) {
          instantiated = (async () => {
            const instance = await instantiateDecoder(await resolveWasmSource(), imports);
            onSuccess(instance);
          })();
          return {};
        },
      } as Record<string, unknown>);
      if (!instantiated) {
        throw new Error("WebP decoder wasm instantiateWasm was not invoked");
      }
      await instantiated;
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
