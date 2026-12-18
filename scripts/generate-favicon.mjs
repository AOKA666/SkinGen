/**
 * Build public/favicon.ico as a multi-size ICO (16 / 32 / 48 px) from the
 * committed mark PNGs. PNG-compressed ICO entries are valid since Windows
 * Vista and are accepted by Google; no external dependency is needed.
 *
 * Usage: node scripts/generate-favicon.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const logoDir = join(root, "public/assets/logo");
const outPath = join(root, "public/favicon.ico");

const sizes = [16, 32, 48];
const pngs = sizes.map((size) => {
  const data = readFileSync(join(logoDir, `mark-${size}.png`));
  if (data.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") {
    throw new Error(`mark-${size}.png is not a PNG file`);
  }
  return { size, data };
});

// ICONDIR (6 bytes) + one ICONDIRENTRY (16 bytes) per image.
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(pngs.length, 4); // image count

const entries = [];
let offset = 6 + 16 * pngs.length;
for (const { size, data } of pngs) {
  const entry = Buffer.alloc(16);
  entry.writeUInt8(size === 256 ? 0 : size, 0); // width
  entry.writeUInt8(size === 256 ? 0 : size, 1); // height
  entry.writeUInt8(0, 2); // palette
  entry.writeUInt8(0, 3); // reserved
  entry.writeUInt16LE(1, 4); // color planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(data.length, 8); // image size
  entry.writeUInt32LE(offset, 12); // image offset
  entries.push(entry);
  offset += data.length;
}

const ico = Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)]);
writeFileSync(outPath, ico);
console.log(`wrote ${outPath} (${ico.length} bytes, sizes ${sizes.join(", ")})`);
