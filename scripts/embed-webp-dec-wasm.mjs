import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const wasmPath = require.resolve("@jsquash/webp/codec/dec/webp_dec.wasm");
const wasm = readFileSync(wasmPath);
const sha = createHash("sha256").update(wasm).digest("hex");
const out = join(dirname(fileURLToPath(import.meta.url)), "../worker/vendor/webp_dec.wasm");
mkdirSync(dirname(out), { recursive: true });
copyFileSync(wasmPath, out);
console.log("copied", out, "bytes", wasm.length, "sha256", sha);
