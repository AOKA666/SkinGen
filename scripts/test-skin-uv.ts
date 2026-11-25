import assert from "node:assert/strict";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import test from "node:test";
import { decodePng, encodePng, resizeNearest, type RgbaImage } from "../worker/image-codec.ts";
import {
  convertModelImageToSkin,
  looksLikeOfficialUv,
  packFrontViewToSkin,
  secondFaceOnTorso,
  skinLooksWearable,
  uvLayoutScore,
} from "../worker/skin-uv.ts";

const SKIN_DIR = new URL("../public/assets/skins/", import.meta.url);
const OUT = "/tmp/uv-quality-tests";
mkdirSync(OUT, { recursive: true });

function load(rel: string): RgbaImage {
  const path = new URL(rel, SKIN_DIR);
  return decodePng(new Uint8Array(readFileSync(path)));
}

function loadAbs(path: string): RgbaImage {
  return decodePng(new Uint8Array(readFileSync(path)));
}

function save(name: string, img: RgbaImage): void {
  writeFileSync(`${OUT}/${name}`, encodePng(img));
}

function pasteOnCanvas(src: RgbaImage, size: number, bg = [248, 244, 234, 255], ox?: number, oy?: number): RgbaImage {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = bg[0];
    data[i * 4 + 1] = bg[1];
    data[i * 4 + 2] = bg[2];
    data[i * 4 + 3] = bg[3];
  }
  const px = ox ?? Math.floor((size - src.width) / 2);
  const py = oy ?? Math.floor((size - src.height) / 2);
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const tx = px + x, ty = py + y;
      if (tx < 0 || ty < 0 || tx >= size || ty >= size) continue;
      const si = (y * src.width + x) * 4;
      if (src.data[si + 3] < 16) continue;
      const di = (ty * size + tx) * 4;
      data[di] = src.data[si];
      data[di + 1] = src.data[si + 1];
      data[di + 2] = src.data[si + 2];
      data[di + 3] = src.data[si + 3] || 255;
    }
  }
  return { width: size, height: size, data };
}

function fillRect(img: RgbaImage, x: number, y: number, w: number, h: number, r: number, g: number, b: number, a = 255): void {
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const i = ((y + yy) * img.width + (x + xx)) * 4;
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = a;
    }
  }
}

function meanRect(img: RgbaImage, x: number, y: number, w: number, h: number): [number, number, number, number] {
  let r = 0, g = 0, b = 0, n = 0;
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const i = ((y + yy) * img.width + (x + xx)) * 4;
      if (img.data[i + 3] < 16) continue;
      r += img.data[i];
      g += img.data[i + 1];
      b += img.data[i + 2];
      n++;
    }
  }
  return n ? [r / n, g / n, b / n, n] : [0, 0, 0, 0];
}

function unusedCornerOpaque(img: RgbaImage): number {
  let n = 0;
  for (const [x, y, w, h] of [[0, 0, 8, 8], [24, 0, 8, 8], [56, 0, 8, 8]] as const) {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
      if (img.data[(yy * 64 + xx) * 4 + 3] > 16) n++;
    }
  }
  return n;
}

/** A 16×32 front-view: red hat, tan face with eyes, black scarf, red shirt, brown pants, beige arms. */
function makeFrontCharacter(): RgbaImage {
  const img: RgbaImage = { width: 16, height: 32, data: new Uint8Array(16 * 32 * 4) };
  fillRect(img, 4, 0, 8, 3, 200, 32, 32); // hat
  fillRect(img, 4, 3, 8, 5, 220, 176, 128); // face
  // eyes
  fillRect(img, 5, 4, 2, 2, 30, 20, 16);
  fillRect(img, 9, 4, 2, 2, 30, 20, 16);
  fillRect(img, 4, 8, 8, 3, 20, 20, 24); // black scarf
  fillRect(img, 4, 11, 8, 9, 180, 36, 36); // red shirt
  fillRect(img, 0, 8, 4, 12, 220, 176, 128); // right arm (viewer's left)
  fillRect(img, 12, 8, 4, 12, 220, 176, 128);
  fillRect(img, 4, 20, 4, 12, 92, 52, 32); // right leg
  fillRect(img, 8, 20, 4, 12, 92, 52, 32);
  return img;
}

/** 16×32 front-view: black fedora, sunglasses, beard, black jacket, dark green striped shirt, black jeans, belt. */
function makeDarkOutfitCharacter(extraHatRows = 0): RgbaImage {
  const h = 32 + extraHatRows;
  const img: RgbaImage = { width: 16, height: h, data: new Uint8Array(16 * h * 4) };
  let y = 0;
  if (extraHatRows > 0) {
    fillRect(img, 4, 0, 8, extraHatRows, 16, 16, 18);
    y = extraHatRows;
  }
  fillRect(img, 4, y, 8, 3, 18, 18, 20); // fedora crown
  fillRect(img, 3, y + 2, 10, 2, 12, 12, 14); // brim
  fillRect(img, 4, y + 4, 8, 4, 173, 139, 108); // bald tan face
  fillRect(img, 5, y + 5, 2, 1, 10, 10, 10); // sunglasses
  fillRect(img, 9, y + 5, 2, 1, 10, 10, 10);
  fillRect(img, 5, y + 7, 6, 1, 20, 16, 14); // beard
  fillRect(img, 4, y + 8, 8, 12, 16, 16, 18); // black jacket
  for (let yy = y + 10; yy < y + 18; yy += 2) {
    fillRect(img, 6, yy, 4, 1, 18, 72, 36); // dark green shirt stripes
  }
  fillRect(img, 0, y + 8, 4, 12, 16, 16, 18); // sleeves
  fillRect(img, 12, y + 8, 4, 12, 16, 16, 18);
  fillRect(img, 4, y + 19, 8, 2, 30, 24, 18); // belt
  fillRect(img, 4, y + 20, 4, 12, 14, 14, 16); // black jeans
  fillRect(img, 8, y + 20, 4, 12, 18, 18, 20);
  return img;
}

function countSkinTone(img: RgbaImage, x: number, y: number, w: number, h: number): number {
  let n = 0;
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      const i = (yy * img.width + xx) * 4;
      if (img.data[i + 3] < 16) continue;
      const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
      if (r > 120 && g > 80 && b > 50 && r > g && g > b - 5) n++;
    }
  }
  return n;
}

function countGreen(img: RgbaImage, x: number, y: number, w: number, h: number): number {
  let n = 0;
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      const i = (yy * img.width + xx) * 4;
      if (img.data[i + 3] < 16) continue;
      const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
      if (g > 40 && g > r + 10 && g > b) n++;
    }
  }
  return n;
}

function countDarkOpaque(img: RgbaImage, x: number, y: number, w: number, h: number): number {
  let n = 0;
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      const i = (yy * img.width + xx) * 4;
      if (img.data[i + 3] < 16) continue;
      const yv = 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
      if (yv < 70) n++;
    }
  }
  return n;
}

function assertDarkOutfitPacked(packed: RgbaImage, label: string): void {
  assert.equal(skinLooksWearable(packed, "classic"), true, `${label} wearable`);
  assert.equal(secondFaceOnTorso(packed), false, `${label} second face`);
  assert.equal(unusedCornerOpaque(packed), 0, `${label} unused gaps`);
  const head = meanRect(packed, 8, 8, 8, 8);
  const headTopRows = meanRect(packed, 8, 8, 8, 4);
  const headFaceRows = meanRect(packed, 8, 12, 8, 4);
  const body = meanRect(packed, 20, 20, 8, 12);
  const legs = meanRect(packed, 4, 20, 4, 12);
  const faceOnHead = countSkinTone(packed, 8, 8, 8, 8);
  const faceOnTorso = countSkinTone(packed, 20, 20, 8, 12);
  const greenOnTorso = countGreen(packed, 20, 20, 8, 12);
  const darkHead = countDarkOpaque(packed, 8, 8, 8, 8) + countDarkOpaque(packed, 40, 8, 8, 8) + countDarkOpaque(packed, 40, 0, 8, 8);
  const darkLegs = countDarkOpaque(packed, 4, 20, 4, 12);
  assert.ok(head[3] >= 48, `${label} head fill ${head[3]}`);
  assert.ok(faceOnHead >= 8, `${label} face pixels on head ${faceOnHead}`);
  assert.ok(faceOnTorso < faceOnHead, `${label} face leaked onto torso head=${faceOnHead} torso=${faceOnTorso}`);
  assert.ok(headFaceRows[0] > 100 && headFaceRows[1] > 70, `${label} lower head should be tan face ${headFaceRows}`);
  assert.ok(darkHead >= 6, `${label} fedora dark pixels on head/overlay ${darkHead}`);
  assert.ok(greenOnTorso >= 4, `${label} green shirt on torso ${greenOnTorso}`);
  assert.ok(darkLegs >= 24, `${label} black jeans ${darkLegs} mean ${legs}`);
  assert.ok(body[3] >= 64, `${label} torso fill ${body[3]}`);
  void headTopRows;
}

const workshop = [
  "remix/remix-pit-miner-64.png",
  "remix/remix-lantern-clerk-64.png",
  "remix/remix-greenhouse-tinker-64.png",
  "remix/remix-snowfield-scout-64.png",
  "remix/remix-reed-archer-64.png",
  "remix/remix-ash-road-walker-64.png",
  "remix/remix-dock-rigger-64.png",
  "remix/remix-mesa-kiln-hand-64.png",
  "demo-workshop-figure-64.png",
];

test("official workshop and prior image/remix assets stay accepted as UV", () => {
  for (const rel of workshop) {
    const img = load(rel);
    assert.equal(looksLikeOfficialUv(img, "classic"), true, rel);
    assert.equal(secondFaceOnTorso(img), false, `second face ${rel}`);
    const up = resizeNearest(img, 512, 512);
    const conv = convertModelImageToSkin(up, "classic", load("blank-classic-64.png"));
    assert.equal(conv.method, "uv", rel);
    assert.equal(skinLooksWearable(conv.skin, "classic"), true, rel);
  }
  const imageAsset = loadAbs("/workspace/minecraft-skin-maker/frontend/screenshots/generate-live-2026-11-25/midctrl-image-asset.png");
  const remixAsset = loadAbs("/workspace/minecraft-skin-maker/frontend/screenshots/generate-live-2026-11-25/midctrl-remix-asset.png");
  assert.equal(looksLikeOfficialUv(imageAsset, "classic"), true, "midctrl-image");
  assert.equal(looksLikeOfficialUv(remixAsset, "classic"), true, "midctrl-remix");
  assert.equal(convertModelImageToSkin(resizeNearest(imageAsset, 512, 512), "classic").method, "uv");
  assert.equal(convertModelImageToSkin(resizeNearest(remixAsset, 512, 512), "classic").method, "uv");
});

test("blank template is not accepted as a wearable official UV", () => {
  const blank = load("blank-classic-64.png");
  assert.equal(looksLikeOfficialUv(blank, "classic"), false);
});

test("front-view character on a 512 canvas packs to a wearable UV, not a sliced portrait", () => {
  const character = makeFrontCharacter();
  const canvas = pasteOnCanvas(resizeNearest(character, 160, 320), 512);
  save("synthetic-front-512.png", canvas);
  assert.equal(looksLikeOfficialUv(canvas, "classic"), false, "raw character must not look official");
  const packed = convertModelImageToSkin(canvas, "classic", null, { preferPack: true });
  assert.equal(packed.method, "packed");
  assert.equal(skinLooksWearable(packed.skin, "classic"), true);
  assert.equal(secondFaceOnTorso(packed.skin), false);
  assert.equal(unusedCornerOpaque(packed.skin), 0);
  const head = meanRect(packed.skin, 8, 8, 8, 8);
  const body = meanRect(packed.skin, 20, 20, 8, 12);
  const bodyTop = meanRect(packed.skin, 20, 20, 8, 3);
  const bodyMid = meanRect(packed.skin, 20, 23, 8, 6);
  // Head should be hat+face (red + tan), not a copy of the full figure.
  assert.ok(head[0] > 160 && head[1] > 80, `head mean ${head}`);
  // Scarf is black on the top of the torso; shirt is red below.
  assert.ok(bodyTop[0] < 80 && bodyTop[1] < 80 && bodyTop[2] < 80, `scarf ${bodyTop}`);
  assert.ok(bodyMid[0] > 140 && bodyMid[1] < 80, `shirt ${bodyMid}`);
  // Eyes belong on the head, not the shirt. The scarf at the neck is allowed to be dark.
  let shirtDark = 0;
  for (let y = 24; y < 32; y++) {
    for (let x = 20; x < 28; x++) {
      const i = (y * 64 + x) * 4;
      if (packed.skin.data[i + 3] > 16 && packed.skin.data[i] < 50 && packed.skin.data[i + 1] < 40) shirtDark++;
    }
  }
  assert.ok(shirtDark < 4, `unexpected dark eye-like pixels on the shirt: ${shirtDark}`);
  save("synthetic-front-packed.png", packed.skin);
  save("synthetic-front-packed-x8.png", resizeNearest(packed.skin, 512, 512));
  void body;
});

test("preferPack skips official-UV acceptance", () => {
  const miner = load("remix/remix-pit-miner-64.png");
  const up = resizeNearest(miner, 512, 512);
  assert.equal(convertModelImageToSkin(up, "classic").method, "uv");
  let method = "threw";
  try {
    method = convertModelImageToSkin(up, "classic", null, { preferPack: true }).method;
  } catch (err) {
    assert.ok(err instanceof Error && /wearable 64/.test(err.message));
  }
  assert.notEqual(method, "uv");
});

test("a copied face on the torso is rejected as an official UV", () => {
  const miner = load("remix/remix-pit-miner-64.png");
  const fake: RgbaImage = { width: 64, height: 64, data: new Uint8Array(miner.data) };
  // Copy head front onto torso front (Lock-style second face).
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const si = ((8 + y) * 64 + (8 + x)) * 4;
      const di = ((20 + y) * 64 + (20 + x)) * 4;
      fake.data[di] = miner.data[si];
      fake.data[di + 1] = miner.data[si + 1];
      fake.data[di + 2] = miner.data[si + 2];
      fake.data[di + 3] = miner.data[si + 3];
    }
  }
  assert.equal(secondFaceOnTorso(fake), true);
  assert.equal(looksLikeOfficialUv(fake, "classic"), false);
});

test("built-in front previews pack to a wearable layout with the face on the head island", () => {
  for (const rel of ["preview-front.png", "preview-front-tight.png"] as const) {
    const src = load(rel);
    const canvas = rel === "preview-front.png" ? pasteOnCanvas(src, 512, [0, 0, 0, 255]) : src;
    const packed = packFrontViewToSkin(canvas, "classic");
    assert.equal(skinLooksWearable(packed, "classic"), true, rel);
    assert.equal(secondFaceOnTorso(packed), false, rel);
    assert.equal(unusedCornerOpaque(packed), 0, rel);
    const head = meanRect(packed, 8, 8, 8, 8);
    assert.ok(head[3] >= 48, `${rel} head fill ${head[3]}`);
    save(`${rel.replace(".png", "")}-packed-x8.png`, resizeNearest(packed, 512, 512));
  }
});

test("upper-left sprite on a 512 canvas is packed, not accepted as a UV atlas", () => {
  const character = resizeNearest(makeFrontCharacter(), 200, 400);
  const canvas = pasteOnCanvas(character, 512, [255, 255, 255, 255], 20, 10);
  save("upper-left-512.png", canvas);
  assert.equal(looksLikeOfficialUv(canvas, "classic"), false);
  const conv = convertModelImageToSkin(canvas, "classic");
  assert.equal(conv.method, "packed");
  assert.equal(skinLooksWearable(conv.skin, "classic"), true);
  assert.equal(secondFaceOnTorso(conv.skin), false);
});

test("slightly underfilled official UV still converts via atlas fallback", () => {
  const miner = load("remix/remix-pit-miner-64.png");
  const tweaked: RgbaImage = { width: 64, height: 64, data: new Uint8Array(miner.data) };
  // Clear most of the left-arm island so the strict official-UV gate fails.
  for (let y = 52; y < 64; y++) {
    for (let x = 36; x < 40; x++) {
      if (x === 36 && y === 52) continue;
      const i = (y * 64 + x) * 4;
      tweaked.data[i + 3] = 0;
    }
  }
  assert.equal(looksLikeOfficialUv(tweaked, "classic"), false);
  const conv = convertModelImageToSkin(resizeNearest(tweaked, 512, 512), "classic");
  assert.equal(conv.method, "uv");
  assert.equal(skinLooksWearable(conv.skin, "classic"), true);
  assert.equal(secondFaceOnTorso(conv.skin), false);
});

test("dark outfit on a light background keeps the face on the head and black clothes intact", () => {
  const character = resizeNearest(makeDarkOutfitCharacter(), 160, 320);
  for (const [name, bg] of [
    ["beige", [248, 244, 234, 255]],
    ["white", [255, 255, 255, 255]],
    ["light-gray", [210, 210, 214, 255]],
  ] as const) {
    const canvas = pasteOnCanvas(character, 512, bg as unknown as number[]);
    const packed = convertModelImageToSkin(canvas, "classic", null, { preferPack: true });
    assert.equal(packed.method, "packed", name);
    assertDarkOutfitPacked(packed.skin, name);
    save(`dark-outfit-${name}-packed-x8.png`, resizeNearest(packed.skin, 512, 512));
  }
});

test("dark outfit on a black background is not eaten and still packs the face onto the head", () => {
  const character = resizeNearest(makeDarkOutfitCharacter(), 160, 320);
  for (const [name, bg] of [
    ["black", [0, 0, 0, 255]],
    ["near-black", [12, 12, 14, 255]],
  ] as const) {
    const canvas = pasteOnCanvas(character, 512, bg as unknown as number[]);
    const packed = packFrontViewToSkin(canvas, "classic");
    assertDarkOutfitPacked(packed, name);
    save(`dark-outfit-${name}-packed-x8.png`, resizeNearest(packed, 512, 512));
  }
});

test("a taller fedora still lands on the head (base or overlay) with the face on the head island", () => {
  const character = resizeNearest(makeDarkOutfitCharacter(6), 160, 384);
  const canvas = pasteOnCanvas(character, 512, [248, 244, 234, 255]);
  const packed = packFrontViewToSkin(canvas, "classic");
  assertDarkOutfitPacked(packed, "tall-fedora");
  const overlay = meanRect(packed, 40, 8, 8, 8);
  const headTop = meanRect(packed, 8, 8, 8, 3);
  assert.ok(
    overlay[3] >= 16 || (headTop[0] < 80 && headTop[3] >= 16),
    `tall fedora should be on overlay or upper head overlay=${overlay} headTop=${headTop}`,
  );
  save("dark-outfit-tall-fedora-packed-x8.png", resizeNearest(packed, 512, 512));
});
