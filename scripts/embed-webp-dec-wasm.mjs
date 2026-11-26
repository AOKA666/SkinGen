import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const wasmPath = require.resolve("@jsquash/webp/codec/dec/webp_dec.wasm");
const wasm = readFileSync(wasmPath);
const b64 = wasm.toString("base64");
const sha = createHash("sha256").update(wasm).digest("hex");
const wrapped = b64.match(/.{1,120}/g).map((ln) => `  "${ln}"`).join(" +\n");
const out = join(dirname(fileURLToPath(import.meta.url)), "../worker/vendor/webp_dec_wasm.ts");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(
  out,
  `/** Embedded @jsquash/webp 1.5.0 decoder wasm (codec/dec/webp_dec.wasm, ${wasm.length} bytes). Generated, do not edit by hand. */\n` +
    `export const WEBP_DEC_WASM_SHA256 = "${sha}";\n` +
    `export const WEBP_DEC_WASM_BYTES = ${wasm.length};\n` +
    `export const WEBP_DEC_WASM_BASE64 =\n${wrapped};\n`,
);
console.log("wrote", out, "bytes", wasm.length, "sha256", sha);
