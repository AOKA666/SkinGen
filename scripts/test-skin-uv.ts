import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import test from "node:test";
import { decodePng, encodePng, resizeNearest, type RgbaImage } from "../worker/image-codec.ts";
import {
  PackingFailure,
  analyzeHeadSprite,
  clearHatOverlayOverInnerFace,
  consolidateIsolatedPixels,
  convertModelImageToSkin,
  countIsolatedPixels,
  extractUvAtlasRegion,
  isSkinTone,
  looksLikeOfficialUv,
  looksLikeUvChart,
  unusedLooksLikeBackdrop,
  uvMask,
  packFrontViewToSkin,
  paintHatOverlay,
  resizeArea,
  resizeSprite,
  secondFaceOnTorso,
  skinLooksWearable,
  tightenPalette,
  uvLayoutScore,
  decideOverlays,
  classifyArmRole,
  repairMismatchedArmIdentity,
  openHatOverlayFaceWindow,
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

function countPixels(img: RgbaImage, x: number, y: number, w: number, h: number, pred: (r: number, g: number, b: number, a: number) => boolean): number {
  let n = 0;
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      const i = (yy * img.width + xx) * 4;
      if (pred(img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3])) n++;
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


/** Minecraft-style head-front composite: overlay src-over inner where overlay is present. */
function compositeHeadFront(img: RgbaImage, scale = 1): RgbaImage {
  const w = 8 * scale;
  const data = new Uint8Array(w * w * 4);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const ii = ((8 + y) * 64 + (8 + x)) * 4;
      const oi = ((8 + y) * 64 + (40 + x)) * 4;
      const oa = img.data[oi + 3] / 255;
      const r = Math.round(img.data[oi] * oa + img.data[ii] * (1 - oa));
      const g = Math.round(img.data[oi + 1] * oa + img.data[ii + 1] * (1 - oa));
      const b = Math.round(img.data[oi + 2] * oa + img.data[ii + 2] * (1 - oa));
      const a = Math.max(img.data[ii + 3], img.data[oi + 3]);
      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) {
          const di = ((y * scale + sy) * w + (x * scale + sx)) * 4;
          data[di] = r; data[di + 1] = g; data[di + 2] = b; data[di + 3] = a;
        }
      }
    }
  }
  return { width: w, height: w, data };
}

function cloneSkin(img: RgbaImage): RgbaImage {
  return { width: img.width, height: img.height, data: new Uint8Array(img.data) };
}

function overlayFrontOpaqueOverFeatures(img: RgbaImage): number {
  let n = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const ii = ((8 + y) * 64 + (8 + x)) * 4;
      const r = img.data[ii], g = img.data[ii + 1], b = img.data[ii + 2], a = img.data[ii + 3];
      const isSkin = a >= 16 && r > 120 && g > 80 && b > 50 && r > g && g > b - 5;
      const isFeature = isSkin || (a >= 16 && y >= 2);
      if (!isFeature) continue;
      if (img.data[((8 + y) * 64 + (40 + x)) * 4 + 3] >= 128) n++;
    }
  }
  return n;
}

function innerUnchanged(before: RgbaImage, after: RgbaImage): boolean {
  for (let y = 8; y < 16; y++) {
    for (let x = 8; x < 16; x++) {
      const i = (y * 64 + x) * 4;
      for (let k = 0; k < 4; k++) if (before.data[i + k] !== after.data[i + k]) return false;
    }
  }
  return true;
}

const workshop = [
  "remix/remix-orange-hoodie-64.png",
  "remix/remix-trail-backpacker-64.png",
  "remix/remix-crowned-knight-64.png",
  "remix/remix-heart-tee-scholar-64.png",
  "remix/remix-scarf-sweater-64.png",
  "remix/remix-crimson-tie-coat-64.png",
  "remix/remix-crimson-gold-mech-64.png",
  "remix/remix-sailor-uniform-64.png",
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

test("preferPack still accepts a real official UV atlas", () => {
  const miner = load("remix/remix-orange-hoodie-64.png");
  const up = resizeNearest(miner, 512, 512);
  assert.equal(looksLikeOfficialUv(up, "classic"), true);
  assert.equal(convertModelImageToSkin(up, "classic").method, "uv");
  const accepted = convertModelImageToSkin(up, "classic", null, { preferPack: true });
  assert.equal(accepted.method, "uv");
  assert.equal(skinLooksWearable(accepted.skin, "classic"), true);
  assert.equal(secondFaceOnTorso(accepted.skin), false);
});

test("a copied face on the torso is rejected as an official UV", () => {
  const miner = load("remix/remix-orange-hoodie-64.png");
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
  const miner = load("remix/remix-orange-hoodie-64.png");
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

test("hat overlay front does not cover inner face features on a fedora pack", () => {
  const character = resizeNearest(makeDarkOutfitCharacter(6), 160, 384);
  const canvas = pasteOnCanvas(character, 512, [248, 244, 234, 255]);
  const packed = packFrontViewToSkin(canvas, "classic");
  assertDarkOutfitPacked(packed, "fedora-overlay-face");
  const overlayTop = meanRect(packed, 40, 0, 8, 8);
  assert.ok(overlayTop[3] >= 32 && overlayTop[0] < 80, `overlay top should keep a dark hat crown ${overlayTop}`);
  assert.equal(overlayFrontOpaqueOverFeatures(packed), 0, "overlay front must not occlude inner face features");
  const comp = compositeHeadFront(packed);
  const face = countSkinTone(comp, 0, 0, 8, 8);
  const glasses = countDarkOpaque(comp, 0, 2, 8, 3);
  const beard = countDarkOpaque(comp, 0, 5, 8, 3);
  assert.ok(face >= 8, `composited face should show skin ${face}`);
  assert.ok(glasses >= 2, `composited face should show sunglasses ${glasses}`);
  assert.ok(beard >= 2, `composited face should show beard ${beard}`);
  save("fedora-overlay-face-composite-x16.png", compositeHeadFront(packed, 16));
});

test("Lock f7647e09-style overlay paste no longer hides the inner face", () => {
  const evidence = "/workspace/minecraft-skin-maker/frontend/screenshots/uv-quality-2026-11-25/after-text-compat-f7647e09-2dc5-4735-8f1c-730187812886-64.png";
  const skin = loadAbs(evidence);
  const beforeCovered = overlayFrontOpaqueOverFeatures(skin);
  assert.ok(beforeCovered >= 16, `fixture should still show the original occlusion ${beforeCovered}`);
  const fixed = cloneSkin(skin);
  clearHatOverlayOverInnerFace(fixed);
  assert.equal(innerUnchanged(skin, fixed), true, "inner face must not be erased");
  assert.equal(overlayFrontOpaqueOverFeatures(fixed), 0, "cleared overlay front must not cover features");
  const overlayTop = meanRect(fixed, 40, 0, 8, 8);
  assert.ok(overlayTop[3] >= 32, `hat crown on overlay top remains ${overlayTop}`);
  const jacket = countDarkOpaque(fixed, 20, 20, 8, 12);
  const jeans = countDarkOpaque(fixed, 4, 20, 4, 12);
  assert.ok(jacket >= 32, `dark jacket must stay ${jacket}`);
  assert.ok(jeans >= 24, `dark jeans must stay ${jeans}`);
  const comp = compositeHeadFront(fixed);
  assert.ok(countSkinTone(comp, 0, 0, 8, 8) >= 8, "composited repaired face shows skin");
  assert.ok(countDarkOpaque(comp, 0, 2, 8, 2) >= 2, "composited repaired face shows sunglasses");
  assert.ok(countDarkOpaque(comp, 0, 6, 8, 2) >= 2, "composited repaired face shows beard");
  save("f7647e09-repaired-composite-x16.png", compositeHeadFront(fixed, 16));
});

test("a red hat still sits on overlay top without masking the face", () => {
  const character = resizeNearest(makeFrontCharacter(), 160, 320);
  // Extra hat rows so maybeSplitHat extracts a crown/brim.
  const tall: RgbaImage = { width: 16, height: 38, data: new Uint8Array(16 * 38 * 4) };
  fillRect(tall, 4, 0, 8, 6, 200, 32, 32);
  // copy 16×32 body under the extra hat
  const body = makeFrontCharacter();
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 16; x++) {
      const si = (y * 16 + x) * 4;
      const di = ((y + 6) * 16 + x) * 4;
      tall.data[di] = body.data[si];
      tall.data[di + 1] = body.data[si + 1];
      tall.data[di + 2] = body.data[si + 2];
      tall.data[di + 3] = body.data[si + 3];
    }
  }
  const canvas = pasteOnCanvas(resizeNearest(tall, 160, 380), 512, [248, 244, 234, 255]);
  const packed = packFrontViewToSkin(canvas, "classic");
  assert.equal(skinLooksWearable(packed, "classic"), true);
  const overlayTop = meanRect(packed, 40, 0, 8, 8);
  assert.ok(overlayTop[3] >= 32 && overlayTop[0] > 120, `red hat crown on overlay top ${overlayTop}`);
  assert.equal(overlayFrontOpaqueOverFeatures(packed), 0);
  const comp = compositeHeadFront(packed);
  assert.ok(countSkinTone(comp, 0, 0, 8, 8) >= 6, "red-hat composite still shows the tan face");
  save("red-hat-overlay-face-composite-x16.png", compositeHeadFront(packed, 16));
});

test("a close-up bust on a light canvas packs onto the head island instead of throwing", () => {
  const character = makeFrontCharacter();
  const bust: RgbaImage = { width: 16, height: 16, data: new Uint8Array(16 * 16 * 4) };
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const si = (y * 16 + x) * 4;
      const di = (y * 16 + x) * 4;
      bust.data.set(character.data.subarray(si, si + 4), di);
    }
  }
  const canvas = pasteOnCanvas(resizeNearest(bust, 160, 160), 512);
  assert.equal(looksLikeOfficialUv(canvas, "classic"), false, "bust must not look like an official UV");
  const converted = convertModelImageToSkin(canvas, "classic", null, { preferPack: true });
  assert.equal(converted.method, "packed");
  assert.equal(skinLooksWearable(converted.skin, "classic"), true);
  assert.equal(secondFaceOnTorso(converted.skin), false);
  const headTone = countSkinTone(converted.skin, 8, 8, 8, 8);
  assert.ok(headTone >= 6, `face should land on the head island, got ${headTone} skin-tone pixels`);
  // Eyes belong on the head, not the shirt.
  let shirtDark = 0;
  for (let y = 24; y < 32; y++) {
    for (let x = 20; x < 28; x++) {
      const i = (y * 64 + x) * 4;
      if (converted.skin.data[i + 3] > 16 && converted.skin.data[i] < 50 && converted.skin.data[i + 1] < 40) shirtDark++;
    }
  }
  assert.ok(shirtDark < 8, `unexpected dark eye-like pixels on the shirt: ${shirtDark}`);
  save("bust-on-light-packed.png", converted.skin);
});

test("a flat color square is still not a wearable skin", () => {
  const flat: RgbaImage = { width: 128, height: 128, data: new Uint8Array(128 * 128 * 4) };
  for (let i = 0; i < 128 * 128; i++) {
    flat.data[i * 4] = 180;
    flat.data[i * 4 + 1] = 180;
    flat.data[i * 4 + 2] = 180;
    flat.data[i * 4 + 3] = 255;
  }
  assert.equal(looksLikeOfficialUv(flat, "classic"), false);
  try {
    convertModelImageToSkin(flat, "classic", null, { preferPack: true });
    assert.fail("expected PackingFailure");
  } catch (err) {
    assert.ok(err instanceof PackingFailure);
    assert.match(err.message, /wearable 64/);
    assert.equal(err.diagnostics.preferPack, true);
    assert.equal(err.diagnostics.looksLikeOfficialUv, false);
    assert.equal(err.diagnostics.generated_width, 128);
    assert.equal(err.diagnostics.generated_height, 128);
    assert.equal(err.diagnostics.packed_wearable.wearable, false);
    assert.ok(err.generatedPng.byteLength > 0);
    assert.ok(err.packedPng.byteLength > 0);
  }
});

/** 16×32: blue cap, brown hair, tan face, blue eyes, red mouth. */
function makeBlueEyedCapCharacter(): RgbaImage {
  const img: RgbaImage = { width: 16, height: 32, data: new Uint8Array(16 * 32 * 4) };
  fillRect(img, 4, 0, 8, 2, 40, 70, 180); // blue cap
  fillRect(img, 4, 2, 8, 2, 92, 58, 36); // brown hair
  fillRect(img, 4, 4, 8, 4, 210, 160, 120); // tan face
  fillRect(img, 5, 4, 2, 2, 40, 90, 200); // blue eyes
  fillRect(img, 9, 4, 2, 2, 40, 90, 200);
  fillRect(img, 6, 7, 4, 1, 150, 70, 70); // mouth
  fillRect(img, 4, 8, 8, 12, 36, 70, 150); // shirt
  fillRect(img, 0, 8, 4, 12, 210, 160, 120);
  fillRect(img, 12, 8, 4, 12, 210, 160, 120);
  fillRect(img, 4, 20, 4, 12, 40, 40, 80);
  fillRect(img, 8, 20, 4, 12, 36, 36, 72);
  return img;
}

function flippedShadeMae(packed: RgbaImage, y0: number, y1: number, factor = 0.72): number {
  let sum = 0, n = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = 0; x < 8; x++) {
      const fi = ((8 + y) * 64 + (8 + (7 - x))) * 4;
      const bi = ((8 + y) * 64 + (24 + x)) * 4;
      if (packed.data[fi + 3] < 16 && packed.data[bi + 3] < 16) continue;
      sum += Math.abs(packed.data[bi] - Math.round(packed.data[fi] * factor));
      sum += Math.abs(packed.data[bi + 1] - Math.round(packed.data[fi + 1] * factor));
      sum += Math.abs(packed.data[bi + 2] - Math.round(packed.data[fi + 2] * factor));
      n += 3;
    }
  }
  return n ? sum / n : 0;
}

function countNearColor(img: RgbaImage, x: number, y: number, w: number, h: number, rgb: number[], tol: number): number {
  let n = 0;
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      const i = (yy * img.width + xx) * 4;
      if (img.data[i + 3] < 16) continue;
      if (
        Math.abs(img.data[i] - rgb[0]) <= tol &&
        Math.abs(img.data[i + 1] - rgb[1]) <= tol &&
        Math.abs(img.data[i + 2] - rgb[2]) <= tol
      ) {
        n++;
      }
    }
  }
  return n;
}


function assertHeadWrap(packed: RgbaImage, label: string, eyeRgb: number[]): void {
  assert.equal(skinLooksWearable(packed, "classic"), true, `${label} wearable`);
  assert.equal(secondFaceOnTorso(packed), false, `${label} torso face`);
  assert.equal(unusedCornerOpaque(packed), 0, `${label} unused`);
  assert.ok(countSkinTone(packed, 8, 8, 8, 8) >= 6, `${label} front still has a face`);
  // Face rows of the front (y=3..7) must not reappear as a 0.72 flipped copy on the back.
  const mae = flippedShadeMae(packed, 3, 7, 0.72);
  assert.ok(mae > 18, `${label} back must not be a shaded flipped face (mae=${mae})`);
  // No eye color on the back or on either head side.
  assert.equal(countNearColor(packed, 24, 8, 8, 8, eyeRgb, 28), 0, `${label} no eyes on the back`);
  assert.equal(countNearColor(packed, 0, 8, 8, 8, eyeRgb, 28), 0, `${label} no eye stripe on the right`);
  assert.equal(countNearColor(packed, 16, 8, 8, 8, eyeRgb, 28), 0, `${label} no eye stripe on the left`);
  // Lower sides should read as skin, not features.
  assert.ok(countSkinTone(packed, 0, 11, 8, 5) >= 8, `${label} right cheek is skin`);
  assert.ok(countSkinTone(packed, 16, 11, 8, 5) >= 8, `${label} left cheek is skin`);
}

test("head back is not a second face and sides have no eye stripe", () => {
  const redHat = pasteOnCanvas(resizeNearest(makeFrontCharacter(), 160, 320), 512);
  const packedRed = packFrontViewToSkin(redHat, "classic");
  assertHeadWrap(packedRed, "red-hat", [30, 20, 16]);
  save("head-wrap-red-hat-packed.png", packedRed);
  save("head-wrap-red-hat-packed-x8.png", resizeNearest(packedRed, 512, 512));

  const blue = pasteOnCanvas(resizeNearest(makeBlueEyedCapCharacter(), 160, 320), 512);
  const packedBlue = packFrontViewToSkin(blue, "classic");
  assertHeadWrap(packedBlue, "blue-cap", [40, 90, 200]);
  // Front still has the blue eyes.
  assert.ok(countNearColor(packedBlue, 8, 8, 8, 8, [40, 90, 200], 28) >= 4, "front keeps blue eyes");
  save("head-wrap-blue-cap-packed.png", packedBlue);
  save("head-wrap-blue-cap-packed-x8.png", resizeNearest(packedBlue, 512, 512));
});

function noise1(x: number, y: number, salt: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233 + salt * 45.164) * 43758.5453;
  return (n - Math.floor(n)) * 2 - 1;
}

/**
 * Large soft-shaded front that is not an integer multiple of 16×32, so the
 * old packer would take the resizeArea mean path. Not a user photo.
 */
function makeSoftShadedFront(): RgbaImage {
  const W = 247;
  const H = 503;
  const img: RgbaImage = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  const headH = (H * 8) / 32;
  const capH = (headH * 2) / 8;
  const hairH = (headH * 2) / 8;
  const face0 = capH + hairH;
  const face1 = headH;
  const body1 = (H * 20) / 32;
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const put = (x: number, y: number, r: number, g: number, b: number) => {
    const i = (y * W + x) * 4;
    img.data[i] = clamp(r);
    img.data[i + 1] = clamp(g);
    img.data[i + 2] = clamp(b);
    img.data[i + 3] = 255;
  };
  for (let y = 0; y < H; y++) {
    const fy = y / (H - 1);
    for (let x = 0; x < W; x++) {
      const fx = x / (W - 1);
      const edge = Math.abs(fx - 0.5) * 2;
      if (y < capH) {
        const t = y / Math.max(1, capH - 1);
        put(
          x,
          y,
          28 + t * 70 - edge * 12 + noise1(x, y, 1) * 16,
          48 + t * 85 - edge * 10 + noise1(x, y, 2) * 16,
          120 + t * 100 - edge * 8 + noise1(x, y, 3) * 16,
        );
      } else if (y < face0) {
        const t = (y - capH) / Math.max(1, hairH - 1);
        put(
          x,
          y,
          118 - t * 40 - edge * 14 + noise1(x, y, 4) * 14,
          74 - t * 28 - edge * 10 + noise1(x, y, 5) * 14,
          42 - t * 16 - edge * 8 + noise1(x, y, 6) * 12,
        );
      } else if (y < face1) {
        const t = (y - face0) / Math.max(1, face1 - face0 - 1);
        put(
          x,
          y,
          232 - t * 28 - edge * 22 + noise1(x, y, 7) * 18,
          186 - t * 28 - edge * 18 + noise1(x, y, 8) * 16,
          146 - t * 24 - edge * 14 + noise1(x, y, 9) * 14,
        );
      } else if (y < body1) {
        const arm = x < W * 0.25 || x >= W * 0.75;
        if (arm) put(x, y, 210, 160, 120);
        else put(x, y, 36 + noise1(x, y, 10) * 10, 70 + noise1(x, y, 11) * 10, 150 + noise1(x, y, 12) * 10);
      } else {
        put(x, y, 40 + (x > W / 2 ? -4 : 0), 40, 80);
      }
    }
  }
  // Solid eyes and mouth, mapped onto the 16×32 cells they should occupy.
  const cellX = (x: number) => Math.floor((x * W) / 16);
  const cellY = (y: number) => Math.floor((y * H) / 32);
  const fillCell = (sx: number, sy: number, r: number, g: number, b: number) => {
    const x0 = cellX(sx);
    const x1 = cellX(sx + 1);
    const y0 = cellY(sy);
    const y1 = cellY(sy + 1);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) put(x, y, r, g, b);
  };
  fillCell(5, 4, 40, 90, 200);
  fillCell(6, 4, 40, 90, 200);
  fillCell(9, 4, 40, 90, 200);
  fillCell(10, 4, 40, 90, 200);
  fillCell(5, 5, 40, 90, 200);
  fillCell(6, 5, 40, 90, 200);
  fillCell(9, 5, 40, 90, 200);
  fillCell(10, 5, 40, 90, 200);
  fillCell(6, 7, 160, 70, 75);
  fillCell(7, 7, 160, 70, 75);
  fillCell(8, 7, 160, 70, 75);
  fillCell(9, 7, 160, 70, 75);
  return img;
}

function uniqueOpaqueColors(img: RgbaImage, x: number, y: number, w: number, h: number): number {
  const set = new Set<number>();
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      const i = (yy * img.width + xx) * 4;
      if (img.data[i + 3] < 16) continue;
      set.add((img.data[i] << 16) | (img.data[i + 1] << 8) | img.data[i + 2]);
    }
  }
  return set.size;
}

test("soft-shaded front shrinks to palette colors, not area-mean mid-tones", () => {
  const src = makeSoftShadedFront();
  assert.equal(src.width % 16 === 0 && src.height % 32 === 0, false, "fixture must take the non-integer shrink path");

  const meanSprite = resizeArea(src, 16, 32);
  const paletteSprite = resizeSprite(src, 16, 32);
  const meanUnique = uniqueOpaqueColors(meanSprite, 4, 0, 8, 8);
  const paletteUnique = uniqueOpaqueColors(paletteSprite, 4, 0, 8, 8);
  assert.ok(
    paletteUnique < meanUnique && (paletteUnique <= meanUnique * 0.55 || meanUnique - paletteUnique >= 12),
    `head unique colors should drop under palette shrink (palette=${paletteUnique}, mean=${meanUnique})`,
  );

  const canvas = pasteOnCanvas(src, 512);
  const packed = packFrontViewToSkin(canvas, "classic");
  assert.equal(skinLooksWearable(packed, "classic"), true, "wearable");
  assert.equal(secondFaceOnTorso(packed), false, "no torso face");
  assert.equal(unusedCornerOpaque(packed), 0, "unused gap transparent");
  assert.ok(countSkinTone(packed, 8, 8, 8, 8) >= 6, "face stays on the head island");
  // Tan arms can touch the body-island edge; the official second-face guard is the layout check.
  assert.equal(secondFaceOnTorso(packed), false, "face is not painted onto the torso");
  assert.ok(countNearColor(packed, 8, 8, 8, 8, [40, 90, 200], 36) >= 4, "eyes still present on the front");
  assert.equal(countNearColor(packed, 24, 8, 8, 8, [40, 90, 200], 28), 0, "no eye color on the back");
  assert.equal(countNearColor(packed, 0, 8, 8, 8, [40, 90, 200], 28), 0, "no eye stripe on the right");
  assert.equal(countNearColor(packed, 16, 8, 8, 8, [40, 90, 200], 28), 0, "no eye stripe on the left");
  const packedUnique = uniqueOpaqueColors(packed, 8, 8, 8, 8);
  assert.ok(
    packedUnique < meanUnique && packedUnique <= 24,
    `packed head front should be a tighter palette (packed=${packedUnique}, mean=${meanUnique}, sprite=${paletteUnique})`,
  );
  save("palette-soft-mean-sprite.png", meanSprite);
  save("palette-soft-palette-sprite.png", paletteSprite);
  save("palette-soft-packed.png", packed);
  save("palette-soft-packed-x8.png", resizeNearest(packed, 512, 512));
  writeFileSync(
    `${OUT}/palette-soft-unique.json`,
    JSON.stringify({ meanUnique, paletteUnique, packedUnique }, null, 2) + "\n",
  );
});

function countOpaque(img: RgbaImage, x: number, y: number, w: number, h: number): number {
  let n = 0;
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      if (img.data[(yy * img.width + xx) * 4 + 3] >= 16) n++;
    }
  }
  return n;
}

function putPx(img: RgbaImage, x: number, y: number, r: number, g: number, b: number, a = 255): void {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const i = (y * img.width + x) * 4;
  img.data[i] = r;
  img.data[i + 1] = g;
  img.data[i + 2] = b;
  img.data[i + 3] = a;
}

function copyIsland(src: RgbaImage, sx: number, sy: number, dest: RgbaImage, dx: number, dy: number, w: number, h: number): void {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = ((sy + y) * src.width + (sx + x)) * 4;
      const di = ((dy + y) * dest.width + (dx + x)) * 4;
      dest.data[di] = src.data[si];
      dest.data[di + 1] = src.data[si + 1];
      dest.data[di + 2] = src.data[si + 2];
      dest.data[di + 3] = src.data[si + 3];
    }
  }
}

/** 8×8 head: bangs with two skin-tone holes on rows 0–1, then a real face. */
function makeBangsWithGapsHead(): RgbaImage {
  const img: RgbaImage = { width: 8, height: 8, data: new Uint8Array(8 * 8 * 4) };
  const hair: [number, number, number] = [32, 24, 28];
  const skin: [number, number, number] = [247, 194, 178];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const c = y < 2 ? hair : skin;
      putPx(img, x, y, c[0], c[1], c[2]);
    }
  }
  putPx(img, 2, 0, ...skin);
  putPx(img, 6, 0, ...skin);
  putPx(img, 3, 1, ...skin);
  putPx(img, 5, 1, ...skin);
  fillRect(img, 1, 3, 2, 2, 40, 90, 200);
  fillRect(img, 5, 3, 2, 2, 40, 90, 200);
  fillRect(img, 2, 6, 4, 1, 140, 40, 50);
  return img;
}

function makeBangsWithGapsCharacter(): RgbaImage {
  const img: RgbaImage = { width: 16, height: 32, data: new Uint8Array(16 * 32 * 4) };
  const head = makeBangsWithGapsHead();
  copyIsland(head, 0, 0, img, 4, 0, 8, 8);
  fillRect(img, 4, 8, 8, 12, 40, 70, 140);
  fillRect(img, 0, 8, 4, 12, 247, 194, 178);
  fillRect(img, 12, 8, 4, 12, 247, 194, 178);
  fillRect(img, 4, 20, 4, 12, 40, 40, 70);
  fillRect(img, 8, 20, 4, 12, 40, 40, 70);
  return img;
}

/**
 * Non-integer-multiple front with sharp eyes and a mouth placed on source
 * pixels that top-left nearest-neighbor skips when shrinking to 16×32.
 */
function makeSharpFeatureFront(): RgbaImage {
  const W = 20;
  const H = 40;
  const img: RgbaImage = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  // Proportions of a 16×32 character, scaled to 20×40.
  fillRect(img, 5, 0, 10, 4, 28, 22, 26); // hair / bangs
  fillRect(img, 5, 4, 10, 6, 247, 194, 178); // face
  fillRect(img, 5, 10, 10, 15, 48, 80, 150); // body
  fillRect(img, 0, 10, 5, 15, 247, 194, 178);
  fillRect(img, 15, 10, 5, 15, 247, 194, 178);
  fillRect(img, 5, 25, 5, 15, 50, 40, 80);
  fillRect(img, 10, 25, 5, 15, 50, 40, 80);
  // 20→16 skips source columns 4,9,14,19; 40→32 skips rows 4,9,14,19,24,29,34,39.
  // Left/right eyes and mouth sit only on those skipped coordinates.
  const eye: [number, number, number] = [40, 90, 200];
  const mouth: [number, number, number] = [150, 40, 48];
  putPx(img, 9, 5, ...eye);
  putPx(img, 9, 6, ...eye);
  putPx(img, 14, 5, ...eye);
  putPx(img, 14, 6, ...eye);
  putPx(img, 9, 9, ...mouth);
  putPx(img, 10, 9, ...mouth);
  putPx(img, 11, 9, ...mouth);
  putPx(img, 14, 9, ...mouth);
  return img;
}

test("hat overlay bottom stays transparent after paintHatOverlay and a packed hat", () => {
  const out: RgbaImage = { width: 64, height: 64, data: new Uint8Array(64 * 64 * 4) };
  const hat: RgbaImage = { width: 12, height: 8, data: new Uint8Array(12 * 8 * 4) };
  fillRect(hat, 0, 0, 12, 8, 200, 40, 40);
  paintHatOverlay(out, hat);
  assert.equal(countOpaque(out, 48, 0, 8, 8), 0, "overlay bottom [48,0,8,8] must have alpha 0");
  assert.ok(countOpaque(out, 40, 0, 8, 8) >= 60, "overlay top (crown) stays painted");
  const innerBottom = meanRect(out, 16, 0, 8, 8);
  assert.equal(innerBottom[3], 0, "paintHatOverlay must not paint the inner head bottom");

  const character = resizeNearest(makeFrontCharacter(), 160, 320);
  const tall: RgbaImage = { width: 16, height: 38, data: new Uint8Array(16 * 38 * 4) };
  fillRect(tall, 4, 0, 8, 6, 200, 32, 32);
  const body = makeFrontCharacter();
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 16; x++) {
      const si = (y * 16 + x) * 4;
      const di = ((y + 6) * 16 + x) * 4;
      tall.data[di] = body.data[si];
      tall.data[di + 1] = body.data[si + 1];
      tall.data[di + 2] = body.data[si + 2];
      tall.data[di + 3] = body.data[si + 3];
    }
  }
  const packed = packFrontViewToSkin(pasteOnCanvas(resizeNearest(tall, 160, 380), 512), "classic");
  assert.equal(skinLooksWearable(packed, "classic"), true);
  assert.equal(countOpaque(packed, 48, 0, 8, 8), 0, "packed hat overlay bottom is clear");
  const overlayTop = meanRect(packed, 40, 0, 8, 8);
  assert.ok(overlayTop[3] >= 32 && overlayTop[0] > 120, `packed crown stays on overlay top ${overlayTop}`);
  assert.equal(overlayFrontOpaqueOverFeatures(packed), 0, "fedora/overlay-front-must-not-cover-face still holds");
  save("hat-overlay-bottom-clear-packed.png", packed);
});

test("bangs with two skin-tone holes do not start cheek fill at row 0", () => {
  const head = makeBangsWithGapsHead();
  const pal = analyzeHeadSprite(head, 0, 0);
  assert.ok(pal.firstFaceRow >= 2, `firstFaceRow should skip bangs gaps, got ${pal.firstFaceRow}`);
  assert.ok(pal.hairHatRow[0], "row 0 keeps a hair/hat color");
  assert.ok(pal.hairHatRow[1], "row 1 keeps a hair/hat color");

  const packed = packFrontViewToSkin(pasteOnCanvas(resizeNearest(makeBangsWithGapsCharacter(), 160, 320), 512), "classic");
  assert.equal(skinLooksWearable(packed, "classic"), true);
  // Upper side and back rows must be hair/hat (dark), not a full skin fill from row 0.
  assert.equal(countSkinTone(packed, 0, 8, 8, 2), 0, "right side upper rows are not skin");
  assert.equal(countSkinTone(packed, 16, 8, 8, 2), 0, "left side upper rows are not skin");
  assert.ok(countDarkOpaque(packed, 0, 8, 8, 2) >= 8, "right side upper rows are hair/hat");
  assert.ok(countDarkOpaque(packed, 16, 8, 8, 2) >= 8, "left side upper rows are hair/hat");
  assert.ok(countDarkOpaque(packed, 24, 8, 8, 2) >= 8, "back upper rows are hair/hat");
  assert.ok(countSkinTone(packed, 0, 11, 8, 5) >= 8, "lower right side is still cheek skin");
  assert.ok(countNearColor(packed, 8, 8, 8, 8, [40, 90, 200], 36) >= 2, "front still has the eyes");
  save("bangs-gaps-packed.png", packed);
  save("bangs-gaps-packed-x8.png", resizeNearest(packed, 512, 512));
});

test("job 2bbb67ab packed front does not fill sides and back with skin from row 0", () => {
  const jobPath = "/workspace/minecraft-skin-maker/frontend/screenshots/head-overlay-bottom-2026-11-29/packed-64.png";
  const job = loadAbs(jobPath);
  const pal = analyzeHeadSprite(job, 8, 8);
  assert.ok(pal.firstFaceRow >= 2, `job front firstFaceRow should skip bangs gaps, got ${pal.firstFaceRow}`);
  assert.ok(pal.hairHatRow[0], "job front row 0 is hair/hat, not a null face row");

  const sprite: RgbaImage = { width: 16, height: 32, data: new Uint8Array(16 * 32 * 4) };
  copyIsland(job, 8, 8, sprite, 4, 0, 8, 8);
  fillRect(sprite, 4, 8, 8, 12, 40, 70, 140);
  fillRect(sprite, 0, 8, 4, 12, 247, 194, 178);
  fillRect(sprite, 12, 8, 4, 12, 247, 194, 178);
  fillRect(sprite, 4, 20, 4, 12, 40, 40, 70);
  fillRect(sprite, 8, 20, 4, 12, 40, 40, 70);
  const packed = packFrontViewToSkin(pasteOnCanvas(resizeNearest(sprite, 160, 320), 512), "classic");
  assert.equal(countSkinTone(packed, 0, 8, 8, 2), 0, "re-packed job right side upper rows are not skin");
  assert.equal(countSkinTone(packed, 16, 8, 8, 2), 0, "re-packed job left side upper rows are not skin");
  assert.ok(countDarkOpaque(packed, 24, 8, 8, 2) >= 8, "re-packed job back upper rows are hair/hat");
  save("job-2bbb67ab-repack-from-front.png", packed);
});

test("sharp eyes and mouth survive a non-integer-multiple shrink onto the packed head front", () => {
  const src = makeSharpFeatureFront();
  assert.equal(src.width % 16 === 0 && src.height % 32 === 0, false, "fixture must take the non-integer shrink path");
  const naive = tightenPalette(resizeNearest(src, 16, 32));
  const improved = resizeSprite(src, 16, 32);
  const naiveEyes = countNearColor(naive, 4, 0, 8, 8, [40, 90, 200], 36);
  const improvedEyes = countNearColor(improved, 4, 0, 8, 8, [40, 90, 200], 36);
  const improvedMouth = countNearColor(improved, 4, 0, 8, 8, [150, 40, 48], 40);
  assert.ok(improvedEyes >= 2, `resized sprite should keep eye color (got ${improvedEyes}, naive ${naiveEyes})`);
  assert.ok(improvedMouth >= 1, `resized sprite should keep mouth color (got ${improvedMouth})`);
  assert.ok(improvedEyes >= naiveEyes, "feature-preserving shrink must not drop more eyes than plain nearest");

  const packed = packFrontViewToSkin(pasteOnCanvas(src, 512), "classic");
  assert.equal(skinLooksWearable(packed, "classic"), true);
  assert.ok(countNearColor(packed, 8, 8, 8, 8, [40, 90, 200], 36) >= 2, "packed head front keeps the eye color");
  assert.ok(countNearColor(packed, 8, 8, 8, 8, [150, 40, 48], 40) >= 1, "packed head front keeps the mouth color");
  assert.equal(countNearColor(packed, 24, 8, 8, 8, [40, 90, 200], 28), 0, "eyes do not wrap onto the back");
  save("sharp-features-naive-sprite.png", naive);
  save("sharp-features-improved-sprite.png", improved);
  save("sharp-features-packed.png", packed);
  save("sharp-features-packed-x8.png", resizeNearest(packed, 512, 512));
});


const JOB_F2B = "/workspace/minecraft-skin-maker/frontend/screenshots/packing-fragment-2026-11-29/packed-f2bdaf3b.png";

function uniqueColors(img: RgbaImage, x: number, y: number, w: number, h: number): number {
  return uniqueOpaqueColors(img, x, y, w, h);
}

function shadeFlipL1(front: RgbaImage, fx: number, fy: number, back: RgbaImage, bx: number, by: number, w: number, h: number, factor = 0.75): number {
  let sum = 0;
  let n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const fi = ((fy + y) * front.width + (fx + (w - 1 - x))) * 4;
      const bi = ((by + y) * back.width + (bx + x)) * 4;
      if (front.data[fi + 3] < 16 && back.data[bi + 3] < 16) continue;
      const er = Math.max(0, Math.min(255, Math.round(front.data[fi] * factor)));
      const eg = Math.max(0, Math.min(255, Math.round(front.data[fi + 1] * factor)));
      const eb = Math.max(0, Math.min(255, Math.round(front.data[fi + 2] * factor)));
      sum += Math.abs(er - back.data[bi]) + Math.abs(eg - back.data[bi + 1]) + Math.abs(eb - back.data[bi + 2]);
      n++;
    }
  }
  return n ? sum / (n * 3) : 0;
}

function copyRectTest(src: RgbaImage, sx: number, sy: number, dest: RgbaImage, dx: number, dy: number, w: number, h: number): void {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = ((sy + y) * src.width + (sx + x)) * 4;
      const di = ((dy + y) * dest.width + (dx + x)) * 4;
      dest.data[di] = src.data[si];
      dest.data[di + 1] = src.data[si + 1];
      dest.data[di + 2] = src.data[si + 2];
      dest.data[di + 3] = src.data[si + 3];
    }
  }
}

/** 16×32 clothes: dark sleeves, red lower garment, white sock stripes, plus isolated speckles. */
function makeSpeckledClothesCharacter(): RgbaImage {
  const img: RgbaImage = { width: 16, height: 32, data: new Uint8Array(16 * 32 * 4) };
  fillRect(img, 4, 0, 8, 3, 200, 40, 36); // red hat on inner head
  fillRect(img, 4, 3, 8, 5, 250, 184, 166); // light skin
  fillRect(img, 5, 4, 2, 2, 40, 90, 200);
  fillRect(img, 9, 4, 2, 2, 40, 90, 200);
  fillRect(img, 6, 7, 4, 1, 150, 40, 48);
  fillRect(img, 4, 8, 8, 6, 36, 32, 34); // dark upper
  fillRect(img, 4, 14, 8, 6, 200, 48, 40); // red lower garment
  fillRect(img, 0, 8, 4, 12, 36, 32, 34); // dark sleeves
  fillRect(img, 12, 8, 4, 12, 36, 32, 34);
  fillRect(img, 4, 20, 4, 7, 40, 38, 42);
  fillRect(img, 8, 20, 4, 7, 40, 38, 42);
  fillRect(img, 7, 22, 1, 5, 246, 246, 243); // right sock stripe
  fillRect(img, 11, 22, 1, 5, 246, 246, 243);
  fillRect(img, 4, 27, 8, 5, 28, 26, 30);
  // Isolated clothing speckles, not facial features.
  const speckle: Array<[number, number, number, number, number]> = [
    [5, 9, 180, 80, 40],
    [8, 10, 12, 80, 200],
    [10, 12, 220, 220, 40],
    [6, 16, 20, 200, 80],
    [9, 17, 40, 40, 200],
    [1, 11, 200, 200, 40],
    [14, 14, 80, 200, 40],
    [5, 23, 200, 40, 200],
    [9, 24, 40, 200, 200],
  ];
  for (const [x, y, r, g, b] of speckle) fillRect(img, x, y, 1, 1, r, g, b);
  return img;
}

test("high-saturation red is not skin; job f2bdaf3b firstFaceRow is on the lower light-skin rows", () => {
  assert.equal(isSkinTone(200, 56, 48, 255), false, "vivid hat red must not count as skin");
  assert.equal(isSkinTone(250, 184, 166, 255), true, "light skin must still count");
  assert.equal(isSkinTone(254, 233, 220, 255), true, "very light chin skin must still count");
  assert.equal(isSkinTone(220, 176, 128, 255), true, "medium tan must still count");
  assert.equal(isSkinTone(173, 139, 108, 255), true, "bald tan fixture must still count");
  assert.equal(isSkinTone(140, 90, 70, 255), true, "darker tan must still count");

  const job = loadAbs(JOB_F2B);
  assert.equal(isSkinTone(job.data[((8 + 0) * 64 + (8 + 1)) * 4], job.data[((8 + 0) * 64 + (8 + 1)) * 4 + 1], job.data[((8 + 0) * 64 + (8 + 1)) * 4 + 2], job.data[((8 + 0) * 64 + (8 + 1)) * 4 + 3]), false);
  const pal = analyzeHeadSprite(job, 8, 8);
  assert.ok(pal.firstFaceRow >= 5 && pal.firstFaceRow <= 7, `firstFaceRow should be on lower light-skin rows, got ${pal.firstFaceRow}`);
  assert.notEqual(pal.firstFaceRow, 1);
  assert.ok(pal.skin, "a skin mean is found on the chin");
  if (pal.skin) {
    assert.ok(pal.skin[0] > 200 && pal.skin[1] > 150, `skin mean should be the light chin, got ${pal.skin}`);
  }
});

test("garment speckles consolidate into main color blocks without area-mean mud", () => {
  const job = loadAbs(JOB_F2B);
  const beforeIso = countIsolatedPixels(job, 20, 20, 8, 12);
  const beforeUnique = uniqueColors(job, 20, 20, 8, 12);
  const beforeLegIso = countIsolatedPixels(job, 4, 20, 4, 12);
  assert.ok(beforeIso >= 20, `fixture body should still be speckled (${beforeIso})`);

  const cleaned: RgbaImage = { width: 64, height: 64, data: new Uint8Array(job.data) };
  consolidateIsolatedPixels(cleaned, 20, 20, 8, 12);
  consolidateIsolatedPixels(cleaned, 4, 20, 4, 12);
  consolidateIsolatedPixels(cleaned, 44, 20, 4, 12);
  const afterIso = countIsolatedPixels(cleaned, 20, 20, 8, 12);
  const afterUnique = uniqueColors(cleaned, 20, 20, 8, 12);
  const afterLegIso = countIsolatedPixels(cleaned, 4, 20, 4, 12);
  assert.ok(afterIso < beforeIso * 0.55, `body isolated pixels should drop clearly (${beforeIso} → ${afterIso})`);
  assert.ok(afterUnique < beforeUnique, `body unique colors should drop (${beforeUnique} → ${afterUnique})`);
  assert.ok(afterLegIso < beforeLegIso, `leg isolated pixels should drop (${beforeLegIso} → ${afterLegIso})`);
  // Main blocks remain distinguishable: dark, red lower garment, pale sock/highlight.
  assert.ok(countDarkOpaque(cleaned, 20, 20, 8, 12) >= 8, "dark sleeves / upper body remain");
  assert.ok(countNearColor(cleaned, 20, 20, 8, 12, [200, 56, 48], 48) >= 8, "red lower garment remains");
  assert.ok(
    countNearColor(cleaned, 4, 20, 4, 12, [246, 246, 243], 20) + countNearColor(cleaned, 4, 20, 4, 12, [254, 233, 220], 20) >= 2,
    "pale sock / stripe remains",
  );
  save("job-f2bdaf3b-body-consolidated.png", cleaned);
});

test("body back is inferred from the cleaned garment, not a flip of the speckled front", () => {
  const job = loadAbs(JOB_F2B);
  const speckledL1 = shadeFlipL1(job, 20, 20, job, 32, 20, 8, 12, 0.75);
  assert.ok(speckledL1 < 2, `job of record back should still match the speckled flip (L1=${speckledL1})`);

  const packed = packFrontViewToSkin(pasteOnCanvas(resizeNearest(makeSpeckledClothesCharacter(), 160, 320), 512), "classic");
  const frontIso = countIsolatedPixels(packed, 20, 20, 8, 12);
  const backIso = countIsolatedPixels(packed, 32, 20, 8, 12);
  assert.ok(frontIso <= 8, `packed body front should not stay speckled (${frontIso})`);
  assert.ok(backIso <= 8, `packed body back should not stay speckled (${backIso})`);
  const vsOwnFront = shadeFlipL1(packed, 20, 20, packed, 32, 20, 8, 12, 0.75);
  const vsJobSpeckled = shadeFlipL1(job, 20, 20, packed, 32, 20, 8, 12, 0.75);
  assert.ok(vsOwnFront < 2, `back should match the cleaned front ×0.75 flipped (L1=${vsOwnFront})`);
  assert.ok(vsJobSpeckled > 8, `back must not be the job's speckled front ×0.75 flipped (L1=${vsJobSpeckled})`);
  assert.ok(countNearColor(packed, 20, 20, 8, 12, [200, 48, 40], 40) >= 8, "red lower garment still on the front");
  assert.ok(countNearColor(packed, 32, 20, 8, 12, [150, 36, 30], 45) >= 8, "same red garment, darkened, on the back");
  assert.ok(countDarkOpaque(packed, 44, 20, 4, 12) >= 8, "dark sleeves remain");
  assert.ok(countNearColor(packed, 4, 20, 4, 12, [246, 246, 243], 24) >= 2, "white sock stripe remains");
  const pal = analyzeHeadSprite(packed, 8, 8);
  assert.ok(pal.firstFaceRow >= 3, `red hat on inner head must not start the face at row 0/1 (got ${pal.firstFaceRow})`);
  save("speckled-clothes-packed.png", packed);
  save("speckled-clothes-packed-x8.png", resizeNearest(packed, 512, 512));
  save("speckled-clothes-body-front.png", packed);
});

test("head feature shrink and clear hat-overlay bottom still hold after garment packing", () => {
  const src = makeSharpFeatureFront();
  const improved = resizeSprite(src, 16, 32);
  assert.ok(countNearColor(improved, 4, 0, 8, 8, [40, 90, 200], 36) >= 2, "sprite head still keeps eye color");
  assert.ok(countNearColor(improved, 4, 0, 8, 8, [150, 40, 48], 40) >= 1, "sprite head still keeps mouth color");
  const packed = packFrontViewToSkin(pasteOnCanvas(src, 512), "classic");
  assert.ok(countNearColor(packed, 8, 8, 8, 8, [40, 90, 200], 36) >= 2, "packed head front keeps the eye color");
  assert.ok(countNearColor(packed, 8, 8, 8, 8, [150, 40, 48], 40) >= 1, "packed head front keeps the mouth color");
  assert.equal(countNearColor(packed, 24, 8, 8, 8, [40, 90, 200], 28), 0, "head back is still not a flipped face");

  const out: RgbaImage = { width: 64, height: 64, data: new Uint8Array(64 * 64 * 4) };
  const hat: RgbaImage = { width: 12, height: 8, data: new Uint8Array(12 * 8 * 4) };
  fillRect(hat, 0, 0, 12, 8, 200, 40, 40);
  paintHatOverlay(out, hat);
  assert.equal(countOpaque(out, 48, 0, 8, 8), 0, "overlay bottom stays transparent");
  assert.ok(countOpaque(out, 40, 0, 8, 8) >= 60, "overlay top crown stays painted");
});


function makeChatGptStyleComposite(atlas: RgbaImage, size = 1024): RgbaImage {
  const canvas: RgbaImage = { width: size, height: size, data: new Uint8Array(size * size * 4) };
  // Light page background plus a large front-view character on the left,
  // four labeled-size view strips, and the official UV atlas at bottom-right.
  for (let i = 0; i < size * size; i++) {
    canvas.data[i * 4] = 248;
    canvas.data[i * 4 + 1] = 244;
    canvas.data[i * 4 + 2] = 234;
    canvas.data[i * 4 + 3] = 255;
  }
  const character = resizeNearest(makeFrontCharacter(), 280, 560);
  const cx = 40, cy = 80;
  for (let y = 0; y < character.height; y++) {
    for (let x = 0; x < character.width; x++) {
      const si = (y * character.width + x) * 4;
      const di = ((cy + y) * size + (cx + x)) * 4;
      if (character.data[si + 3] < 16) continue;
      canvas.data[di] = character.data[si];
      canvas.data[di + 1] = character.data[si + 1];
      canvas.data[di + 2] = character.data[si + 2];
      canvas.data[di + 3] = character.data[si + 3];
    }
  }
  // Four small standing views along the bottom-left (not a UV atlas).
  const thumb = resizeNearest(makeFrontCharacter(), 80, 160);
  for (let i = 0; i < 4; i++) {
    const tx = 40 + i * 100, ty = size - 200;
    for (let y = 0; y < thumb.height; y++) {
      for (let x = 0; x < thumb.width; x++) {
        const si = (y * thumb.width + x) * 4;
        const di = ((ty + y) * size + (tx + x)) * 4;
        if (thumb.data[si + 3] < 16) continue;
        canvas.data[di] = thumb.data[si];
        canvas.data[di + 1] = thumb.data[si + 1];
        canvas.data[di + 2] = thumb.data[si + 2];
        canvas.data[di + 3] = thumb.data[si + 3];
      }
    }
  }
  const sheet = atlas.width === 64 && atlas.height === 64 ? resizeNearest(atlas, 256, 256) : atlas;
  const ox = size - sheet.width - 24;
  const oy = size - sheet.height - 24;
  for (let y = 0; y < sheet.height; y++) {
    for (let x = 0; x < sheet.width; x++) {
      const si = (y * sheet.width + x) * 4;
      const di = ((oy + y) * size + (ox + x)) * 4;
      canvas.data[di] = sheet.data[si];
      canvas.data[di + 1] = sheet.data[si + 1];
      canvas.data[di + 2] = sheet.data[si + 2];
      canvas.data[di + 3] = sheet.data[si + 3];
    }
  }
  return canvas;
}

test("a clean official UV including 512×512 is accepted as method uv even if preferPack is set", () => {
  const miner = load("remix/remix-orange-hoodie-64.png");
  const up = resizeNearest(miner, 512, 512);
  assert.equal(looksLikeOfficialUv(miner, "classic"), true);
  assert.equal(looksLikeOfficialUv(up, "classic"), true);
  for (const img of [miner, up]) {
    const accepted = convertModelImageToSkin(img, "classic", null, { preferPack: true });
    assert.equal(accepted.method, "uv");
    assert.equal(skinLooksWearable(accepted.skin, "classic"), true);
  }
  const tweaked: RgbaImage = { width: 64, height: 64, data: new Uint8Array(miner.data) };
  for (let y = 52; y < 64; y++) {
    for (let x = 36; x < 40; x++) {
      if (x === 36 && y === 52) continue;
      tweaked.data[(y * 64 + x) * 4 + 3] = 0;
    }
  }
  assert.equal(looksLikeOfficialUv(tweaked, "classic"), false);
  const underfilled = convertModelImageToSkin(resizeNearest(tweaked, 512, 512), "classic", null, { preferPack: true });
  assert.equal(underfilled.method, "uv", "slightly messy atlas must stay method uv under preferPack");
});

test("a ChatGPT-style composite extracts only the UV region and is not packed as a portrait", () => {
  const miner = load("remix/remix-orange-hoodie-64.png");
  const composite = makeChatGptStyleComposite(miner, 1024);
  assert.equal(looksLikeOfficialUv(composite, "classic"), false, "the full composition is not itself an atlas");
  const found = extractUvAtlasRegion(composite, "classic");
  assert.ok(found, "a UV region must be found");
  assert.ok(found!.size >= 64);
  assert.ok(found!.x > 0 || found!.y > 0 || found!.size !== 1024, "region must be a sub-rectangle, not the whole page");
  const conv = convertModelImageToSkin(composite, "classic", null, { preferPack: true });
  assert.equal(conv.method, "uv");
  assert.equal(skinLooksWearable(conv.skin, "classic"), true);
  // The accepted skin should match the embedded atlas, not a packed portrait.
  let same = 0, n = 0;
  for (let y = 8; y < 16; y++) {
    for (let x = 8; x < 16; x++) {
      const i = (y * 64 + x) * 4;
      n++;
      if (
        Math.abs(conv.skin.data[i] - miner.data[i]) +
          Math.abs(conv.skin.data[i + 1] - miner.data[i + 1]) +
          Math.abs(conv.skin.data[i + 2] - miner.data[i + 2]) <
        24
      ) {
        same++;
      }
    }
  }
  assert.ok(same >= n * 0.8, `extracted head front should match the atlas (${same}/${n})`);
  save("chatgpt-composite-1024.png", composite);
  save("chatgpt-composite-extracted-64.png", conv.skin);
});

test("a clearly single front-view character still packs; an already-folded 64 is not re-packed", () => {
  const character = resizeNearest(makeFrontCharacter(), 160, 320);
  const canvas = pasteOnCanvas(character, 512);
  const packed = convertModelImageToSkin(canvas, "classic", null, { preferPack: true });
  assert.equal(packed.method, "packed");
  assert.equal(skinLooksWearable(packed.skin, "classic"), true);

  const miner = load("remix/remix-orange-hoodie-64.png");
  assert.equal(looksLikeUvChart(miner, "classic"), true);
  const folded = convertModelImageToSkin(miner, "classic", null, { preferPack: true });
  assert.equal(folded.method, "uv");
  let diff = 0, n = 0;
  for (let y = 8; y < 16; y++) {
    for (let x = 8; x < 16; x++) {
      const i = (y * 64 + x) * 4;
      n++;
      diff += Math.abs(folded.skin.data[i] - miner.data[i]) + Math.abs(folded.skin.data[i + 1] - miner.data[i + 1]) + Math.abs(folded.skin.data[i + 2] - miner.data[i + 2]);
    }
  }
  assert.ok(diff / n < 8, "already-folded 64 must not be re-packed as a front view");
});


test("a padded non-multiple-of-64 full atlas is extracted as the large sheet, not a 256 island crop", () => {
  const miner = load("remix/remix-orange-hoodie-64.png");
  const atlas = resizeNearest(miner, 1216, 1216);
  const canvas: RgbaImage = { width: 1254, height: 1254, data: new Uint8Array(1254 * 1254 * 4) };
  const ox = 19, oy = 15;
  for (let y = 0; y < atlas.height; y++) {
    for (let x = 0; x < atlas.width; x++) {
      const si = (y * atlas.width + x) * 4;
      const di = ((oy + y) * canvas.width + (ox + x)) * 4;
      canvas.data[di] = atlas.data[si];
      canvas.data[di + 1] = atlas.data[si + 1];
      canvas.data[di + 2] = atlas.data[si + 2];
      canvas.data[di + 3] = atlas.data[si + 3];
    }
  }
  const found = extractUvAtlasRegion(canvas, "classic");
  assert.ok(found, "the padded full atlas must be found");
  assert.ok(found!.size >= 1024, `must extract the large atlas, not a 256 crop (size=${found!.size})`);
  assert.ok(Math.abs(found!.x - ox) <= 20, `x should stay near the atlas origin (x=${found!.x})`);
  assert.ok(Math.abs(found!.y - oy) <= 20, `y should stay near the atlas origin (y=${found!.y})`);
  const conv = convertModelImageToSkin(canvas, "classic", null, { preferPack: true });
  assert.equal(conv.method, "uv");
  assert.equal(skinLooksWearable(conv.skin, "classic"), true);
  let same = 0, n = 0;
  for (let y = 20; y < 32; y++) {
    for (let x = 20; x < 28; x++) {
      const i = (y * 64 + x) * 4;
      n++;
      if (
        Math.abs(conv.skin.data[i] - miner.data[i]) +
          Math.abs(conv.skin.data[i + 1] - miner.data[i + 1]) +
          Math.abs(conv.skin.data[i + 2] - miner.data[i + 2]) <
        24
      ) {
        same++;
      }
    }
  }
  assert.ok(same >= n * 0.8, `torso must match the full atlas, not a head-row crop (${same}/${n})`);
  save("padded-1254-extracted-64.png", conv.skin);
});


const PACKED_SLIM_V41_SHA = "75ae9b5129d8a1e0311e2686962646ff0234452e40e22039b810b5d00dd0eb62";
const EVIDENCE_UV_ATLAS = "/workspace/minecraft-skin-maker/frontend/screenshots/uv-atlas-prompt-2026-12-01";

function paintUnused(src: RgbaImage, model: "classic" | "slim", painter: (x: number, y: number) => [number, number, number, number]): RgbaImage {
  const mask = uvMask(model, true);
  const out: RgbaImage = { width: src.width, height: src.height, data: new Uint8Array(src.data) };
  const scale = src.width / 64;
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      if (mask[y * 64 + x]) continue;
      const [r, g, b, a] = painter(x, y);
      for (let yy = 0; yy < scale; yy++) {
        for (let xx = 0; xx < scale; xx++) {
          const i = ((y * scale + yy) * src.width + (x * scale + xx)) * 4;
          out.data[i] = r;
          out.data[i + 1] = g;
          out.data[i + 2] = b;
          out.data[i + 3] = a;
        }
      }
    }
  }
  return out;
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

test("an official atlas with opaque checkerboard or flat near-white unused gaps is accepted as uv, not packed", () => {
  const miner = load("remix/remix-orange-hoodie-64.png");
  const checker = paintUnused(miner, "classic", (x, y) => ((x + y) & 1) === 0 ? [255, 255, 255, 255] : [226, 226, 226, 255]);
  const flat = paintUnused(miner, "classic", () => [248, 248, 248, 255]);
  for (const [name, img] of [["checker", checker], ["flat", flat]] as const) {
    assert.equal(unusedLooksLikeBackdrop(img, "classic"), true, `${name} unused should look like a backdrop`);
    assert.equal(looksLikeOfficialUv(img, "classic") || looksLikeUvChart(img, "classic"), true, `${name} must still be a UV chart`);
    const conv = convertModelImageToSkin(img, "classic", null, { preferPack: true });
    assert.equal(conv.method, "uv", `${name} must be method uv, not packed`);
    assert.equal(skinLooksWearable(conv.skin, "classic"), true);
    // Used islands should still match the miner head front.
    let same = 0, n = 0;
    for (let y = 8; y < 16; y++) {
      for (let x = 8; x < 16; x++) {
        const i = (y * 64 + x) * 4;
        n++;
        if (
          Math.abs(conv.skin.data[i] - miner.data[i]) +
            Math.abs(conv.skin.data[i + 1] - miner.data[i + 1]) +
            Math.abs(conv.skin.data[i + 2] - miner.data[i + 2]) <
          24
        ) same++;
      }
    }
    assert.ok(same >= n * 0.8, `${name} head front should match the original atlas (${same}/${n})`);
    save(`opaque-unused-${name}-64.png`, conv.skin);
  }
});

test("slim v41 opaque-unused official atlas converts as uv and is not the packed 64", () => {
  const raw = decodePng(new Uint8Array(readFileSync(`${EVIDENCE_UV_ATLAS}/proof-slim-text-v41-raw.png`)));
  assert.equal(raw.width, 1254);
  assert.equal(raw.height, 1254);
  const found = extractUvAtlasRegion(raw, "slim");
  assert.ok(found, "a padded 64-multiple atlas window must be extracted");
  assert.ok(found!.size >= 1024, `must extract the large atlas, not a small crop (size=${found!.size})`);
  const conv = convertModelImageToSkin(raw, "slim", null, { preferPack: true });
  assert.equal(conv.method, "uv");
  assert.equal(skinLooksWearable(conv.skin, "slim"), true);
  const png = encodePng(conv.skin);
  const sha = sha256Hex(png);
  assert.notEqual(sha, PACKED_SLIM_V41_SHA, "must not reproduce the packed 64");
  // Visible official islands: black hair, navy jacket, slim arms, dark pants, brown shoes.
  const hair = countDarkOpaque(conv.skin, 8, 0, 16, 16);
  const jacket = countPixels(conv.skin, 20, 20, 8, 12, (r, g, b, a) => a > 16 && b > r + 20 && b > g && b > 40);
  const slimArm = countPixels(conv.skin, 44, 20, 3, 12, (r, g, b, a) => a > 16);
  const pants = countPixels(conv.skin, 4, 20, 4, 10, (r, g, b, a) => a > 16 && (0.299 * r + 0.587 * g + 0.114 * b) < 120 && b <= r + 40);
  const shoes = countPixels(conv.skin, 0, 20, 64, 44, (r, g, b, a) => a > 16 && r > 60 && r > g + 8 && r > b + 8 && g > 20 && g < 180);
  assert.ok(hair >= 20, `black hair on head islands (${hair})`);
  assert.ok(jacket >= 20, `navy jacket on body (${jacket})`);
  assert.ok(slimArm >= 12, `slim arm island is painted (${slimArm})`);
  assert.ok(pants >= 6, `dark pants on legs (${pants})`);
  assert.ok(shoes >= 2, `brown shoes on the atlas (${shoes})`);
  save("slim-v41-opaque-unused-uv-64.png", conv.skin);
});

test("classic and image transparent-unused proofs stay method uv", () => {
  const classic = decodePng(new Uint8Array(readFileSync(`${EVIDENCE_UV_ATLAS}/proof-classic-text-raw.png`)));
  const image = decodePng(new Uint8Array(readFileSync(`${EVIDENCE_UV_ATLAS}/proof-image-v41-raw.png`)));
  const classicConv = convertModelImageToSkin(classic, "classic", null, { preferPack: true });
  const imageConv = convertModelImageToSkin(image, "classic", null, { preferPack: true });
  assert.equal(classicConv.method, "uv");
  assert.equal(imageConv.method, "uv");
  assert.equal(skinLooksWearable(classicConv.skin, "classic"), true);
  assert.equal(skinLooksWearable(imageConv.skin, "classic"), true);
});

const T238U_RAW =
  "/workspace/minecraft-skin-maker/frontend/screenshots/service-interrupted-keep-raw-2026-12-01/t238u-raw.png";
const T238U_PACKED_SHA = "8819e47d716921ac662f4f3a861f6a0d86c81b08c13d65942e12f4421d901619";
const T238U_RAW_SHA = "a78db9e466aadac19b0747a01bb48b4813b843b08a0cc48381090cc4995b2848";
const T238U_UV_SHA = "df881fd4e3c76a1f766a9cc4944c4418011699b4dadafdd32ba7a2b3a90f9e6b";

test("padded official UV with an opaque light-checker backdrop and a white shirt converts as uv, not packed", () => {
  const rawBytes = new Uint8Array(readFileSync(T238U_RAW));
  assert.equal(sha256Hex(rawBytes), T238U_RAW_SHA, "must use the mid-ctrl t238u evidence raw, unmodified");
  const raw = decodePng(rawBytes);
  assert.equal(raw.width, 1254);
  assert.equal(raw.height, 1254);

  const found = extractUvAtlasRegion(raw, "classic");
  assert.ok(found, "a padded 64-multiple official atlas window must be extracted");
  assert.equal(found!.size, 1216, `t238u extract size must stay 1216, got ${found!.size}`);
  assert.equal(found!.x, 8, `t238u extract x must stay 8, got ${found!.x}`);
  assert.equal(found!.y, 8, `t238u extract y must stay 8, got ${found!.y}`);
  assert.equal(looksLikeOfficialUv(found!.region, "classic"), true, "the extracted window must be an official UV");

  for (const preferPack of [true, false] as const) {
    const conv = convertModelImageToSkin(raw, "classic", null, { preferPack });
    assert.equal(conv.method, "uv", `preferPack=${preferPack} must be method uv, not packed`);
    assert.equal(skinLooksWearable(conv.skin, "classic"), true);
    const png = encodePng(conv.skin);
    const sha = sha256Hex(png);
    assert.notEqual(sha, T238U_PACKED_SHA, `preferPack=${preferPack} must not reproduce the packed portrait fold`);
    assert.equal(sha, T238U_UV_SHA, `preferPack=${preferPack} 64 must stay the accepted t238u uv bytes`);
    const headTopRed = countPixels(
      conv.skin,
      8,
      0,
      8,
      8,
      (r, g, b, a) => a > 16 && r > g + 40 && r > b + 40 && r > 120,
    );
    const headTopPale = countPixels(
      conv.skin,
      8,
      0,
      8,
      8,
      (r, g, b, a) => a > 16 && 0.299 * r + 0.587 * g + 0.114 * b > 200 && Math.max(r, g, b) - Math.min(r, g, b) < 40,
    );
    const skirtBlue =
      countPixels(conv.skin, 20, 24, 8, 8, (r, g, b, a) => a > 16 && b > r + 15 && b > g && b > 80) +
      countPixels(conv.skin, 4, 20, 4, 8, (r, g, b, a) => a > 16 && b > r + 15 && b > g && b > 80) +
      countPixels(conv.skin, 20, 52, 4, 8, (r, g, b, a) => a > 16 && b > r + 15 && b > g && b > 80);
    assert.ok(headTopRed >= 24, `head-top (8,0) must be a red hat crown (${headTopRed} red)`);
    assert.ok(headTopPale <= 8, `head-top must not be bare pale skin or leftover padding (${headTopPale} pale)`);
    assert.ok(skirtBlue >= 20, `skirt islands must be filled blue, not a thin belt (${skirtBlue} blue)`);
    const overlayRed = countPixels(
      conv.skin,
      32,
      0,
      32,
      16,
      (r, g, b, a) => a > 16 && r > g + 40 && r > b + 40 && r > 120,
    );
    assert.ok(overlayRed >= 16, `hat overlay must be kept as painted red, not stripped (${overlayRed} red)`);
    if (preferPack) save("t238u-padded-opaque-checker-uv-64.png", conv.skin);
  }
});


const T245U_MODEL =
  "/workspace/minecraft-skin-maker/frontend/screenshots/t245u-fold-issue-2026-12-02/t245u-model.png";
const T245U_MODEL_SHA = "3d03d2f59bb37d1202b175f99027574716158b2e9a27bd979f71593748cbb894";
const T245U_V48_SHA = "8d2f1867ee1f558536b790e939c875496440f92008974a4821917d51271db113";
const T245U_UV_SHA = "14984e084c349c22bad8e1a50e2b6825bec502e5e9a802773e5b513dc48c9e6c";

function isRedPixel(r: number, g: number, b: number, a: number): boolean {
  return a > 16 && r > 120 && r > g + 40 && r > b + 40;
}

function isBluePixel(r: number, g: number, b: number, a: number): boolean {
  return a > 16 && b > r + 15 && b > g && b > 80;
}

function isWhiteShirtPixel(r: number, g: number, b: number, a: number): boolean {
  return a > 16 && r > 180 && g > 180 && b > 180;
}

test("t245u official UV drops the red body/arm covering overlay and keeps the sailor shirt, red skirt, and blue hat", () => {
  const rawBytes = new Uint8Array(readFileSync(T245U_MODEL));
  assert.equal(sha256Hex(rawBytes), T245U_MODEL_SHA, "must use the mid-ctrl t245u model, unmodified");
  const raw = decodePng(rawBytes);
  assert.equal(raw.width, 1254);
  assert.equal(raw.height, 1254);

  const found = extractUvAtlasRegion(raw, "classic");
  assert.ok(found, "t245u must extract a padded UV atlas window");
  assert.equal(found!.size, 1216, `t245u extract size must stay 1216, got ${found!.size}`);
  assert.equal(found!.x, 38, `t245u extract x must stay 38, got ${found!.x}`);
  assert.equal(found!.y, 0, `t245u extract y must stay 0, got ${found!.y}`);

  let firstSha = "";
  for (const preferPack of [true, false] as const) {
    const conv = convertModelImageToSkin(raw, "classic", null, { preferPack });
    assert.equal(conv.method, "uv", `preferPack=${preferPack} must stay method uv, not packed`);
    assert.equal(skinLooksWearable(conv.skin, "classic"), true);
    const png = encodePng(conv.skin);
    const sha = sha256Hex(png);
    assert.notEqual(sha, T245U_V48_SHA, `preferPack=${preferPack} must not keep the red covering overlay fold`);
    assert.equal(sha, T245U_UV_SHA, `preferPack=${preferPack} 64 must stay the accepted t245u overlay-fold bytes`);
    if (!firstSha) firstSha = sha;
    else assert.equal(sha, firstSha, "preferPack true and false must agree");

    const shirtWhite = countPixels(conv.skin, 20, 20, 8, 8, isWhiteShirtPixel);
    const shirtRedCover = countPixels(conv.skin, 20, 20, 8, 8, isRedPixel);
    const skirtRed = countPixels(conv.skin, 20, 28, 8, 4, isRedPixel)
      + countPixels(conv.skin, 4, 20, 4, 6, isRedPixel)
      + countPixels(conv.skin, 20, 52, 4, 6, isRedPixel);
    const bodyOverlayPainted = countPixels(conv.skin, 16, 32, 24, 16, (_r, _g, _b, a) => a > 16);
    const bodyOverlayRed = countPixels(conv.skin, 20, 36, 8, 12, isRedPixel);
    const rightArmOverlayRed = countPixels(conv.skin, 40, 32, 16, 16, isRedPixel);
    const hatBlue = countPixels(conv.skin, 32, 0, 32, 16, isBluePixel)
      + countPixels(conv.skin, 8, 0, 8, 8, isBluePixel);

    assert.ok(shirtWhite >= 6, `body front upper must show a white sailor shirt (${shirtWhite} white)`);
    assert.ok(shirtRedCover <= 8, `body front upper must not be a red covering wash (${shirtRedCover} red)`);
    assert.ok(skirtRed >= 8, `lower torso / upper legs must keep the red skirt (${skirtRed} red)`);
    assert.ok(bodyOverlayRed <= 8, `body overlay front must not stay a high-fill red cover (${bodyOverlayRed} red)`);
    assert.ok(bodyOverlayPainted <= 32, `body overlay must not remain a high-fill covering layer (${bodyOverlayPainted} painted)`);
    assert.ok(rightArmOverlayRed <= 8, `right-arm overlay must not stay a red sleeve cover (${rightArmOverlayRed} red)`);
    assert.ok(hatBlue >= 16, `blue hat overlay / crown must be kept (${hatBlue} blue)`);
    if (preferPack) save("t245u-overlay-fold-uv-64.png", conv.skin);
  }
});


const T247U_RAW =
  "/workspace/minecraft-skin-maker/frontend/screenshots/interrupt-complete-from-raw-2026-12-02/523882e3-raw-copy.png";
const T247U_RAW_SHA = "43c62f84239e38b6923cdf538127ad2a458b76c68df962d123e4d0b0dc556f70";
const T247U_PACKED_SHA = "c4ecc595faf647d1b918936b970061b8e54362079d775c1b951e41898ba68b0a";
const T247U_BAD_CROWN_SHA = "2478604a7ad024c49985e3a6cd308ff4ace67839d48b88f33cddc060aeb37535";
const T247U_PREV_UV_SHA = "65c26db651163289ca5ba8aeacf501bbe8c44629a9e524ba287ad313f28c29b7";
const T247U_PREV_OVERLAY_SHA = "2acbaabda32a4afc82d9e1ff6bce9570f59dd2b95819b7d446a484975ff44214";
const T247U_PREV_WINDOW_SHA = "d9c53e94ae29f1fcda27606b105a8fcac376195ac16594294eaa6d76dd5464f3";
const T247U_UV_SHA = "d279555fe1b8f7ad61d9576e1ad09e094d3933b99dae41f711caa8589d6b31de";
const T247U_V54_64 = "/workspace/minecraft-skin-maker/frontend/screenshots/overlay-limb-identity-2026-12-02/523882e3-64.png";

test("523882e3 official padded UV with opaque unused and hat-corner spill converts as uv, not packed", () => {
  const rawBytes = new Uint8Array(readFileSync(T247U_RAW));
  assert.equal(sha256Hex(rawBytes), T247U_RAW_SHA, "must use the original 523882e3 evidence raw, unmodified");
  const raw = decodePng(rawBytes);
  assert.equal(raw.width, 1254);
  assert.equal(raw.height, 1254);

  const found = extractUvAtlasRegion(raw, "classic");
  assert.ok(found, "a padded official atlas window must be extracted");
  assert.equal(found!.size, 1216, `extract size must be 1216, got ${found!.size}`);
  assert.equal(found!.x, 0, `523882e3 extract x must stay 0, got ${found!.x}`);
  assert.equal(found!.y, 19, `523882e3 extract y must stay 19 (not the 38,0 page-edge crown crop), got ${found!.y}`);
  assert.ok(found!.size >= Math.floor(1254 * 0.85), "must extract the near-full padded atlas, not a small island crop");
  assert.equal(looksLikeOfficialUv(found!.region, "classic"), true, "the extracted window must be an official UV");

  let firstSha = "";
  for (const preferPack of [true, false] as const) {
    const conv = convertModelImageToSkin(raw, "classic", null, { preferPack });
    assert.equal(conv.method, "uv", `preferPack=${preferPack} must be method uv, not packed`);
    assert.equal(skinLooksWearable(conv.skin, "classic"), true);
    const png = encodePng(conv.skin);
    const sha = sha256Hex(png);
    assert.equal(sha, T247U_UV_SHA, `preferPack=${preferPack} 64 must stay the hat-face-window 1216@(0,19) uv bytes`);
    assert.notEqual(sha, T247U_PREV_WINDOW_SHA, `preferPack=${preferPack} must not keep the pre-window covering hat_f hair plate`);
    assert.notEqual(sha, T247U_PREV_OVERLAY_SHA, `preferPack=${preferPack} must not keep the pre-repair jacket/sleeve plates or left-arm shoe`);
    assert.notEqual(sha, T247U_PREV_UV_SHA, `preferPack=${preferPack} must not be the pre-cleanup 64 with a page plate on hat_btm`);
    assert.notEqual(sha, T247U_PACKED_SHA, `preferPack=${preferPack} must not be the packed 715-byte fold`);
    assert.notEqual(sha, T247U_BAD_CROWN_SHA, `preferPack=${preferPack} must not be the 1216@(38,0) page-edge crown 64`);
    const hatFBrimCap = countPixels(conv.skin, 40, 8, 8, 2, (r, g, b, a) => a > 16 && r > g + 40 && r > b + 40 && r > 80);
    const hatFLowerTrans = countPixels(conv.skin, 40, 12, 8, 4, (_r, _g, _b, a) => a <= 16);
    const hatFMidTrans = countPixels(conv.skin, 40, 10, 8, 6, (_r, _g, _b, a) => a <= 16);
    assert.equal(hatFBrimCap, 16, `hat_f cap brim on rows 0–1 must stay (${hatFBrimCap} cap)`);
    assert.equal(hatFLowerTrans, 32, `hat_f lower covering hair plate must be windowed (${hatFLowerTrans} transparent)`);
    assert.equal(hatFMidTrans, 48, `hat_f rows 2–7 covering plate must be windowed (${hatFMidTrans} transparent)`);
    const v54 = decodePng(new Uint8Array(readFileSync(T247U_V54_64)));
    let headFDiff = 0;
    for (let y = 8; y < 16; y++) {
      for (let x = 8; x < 16; x++) {
        const i = (y * 64 + x) * 4;
        for (let c = 0; c < 4; c++) if (conv.skin.data[i + c] !== v54.data[i + c]) headFDiff++;
      }
    }
    assert.equal(headFDiff, 0, "head_f pixels must stay unchanged; do not invent a more complete face");
    const jacketOpaque = countPixels(conv.skin, 20, 36, 8, 12, (_r, _g, _b, a) => a > 16);
    const bowRed = countPixels(conv.skin, 20, 20, 8, 12, (r, g, b, a) => a > 16 && r > g + 40 && r > b + 40 && r > 80);
    const sailorLight = countPixels(conv.skin, 20, 20, 8, 12, (r, g, b, a) => a > 16 && r >= 210 && g >= 210 && b >= 210);
    const rsleeveOpaque = countPixels(conv.skin, 44, 36, 4, 12, (_r, _g, _b, a) => a > 16);
    const rarmCuffWhite = countPixels(conv.skin, 44, 26, 4, 6, (r, g, b, a) => a > 16 && r > 200 && g > 200 && b > 200);
    const isShoe = (r: number, g: number, b: number, a: number) => {
      if (a <= 16) return false;
      const L = 0.299 * r + 0.587 * g + 0.114 * b;
      if (L > 110 || L < 15) return false;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      if (chroma < 8 && L < 70) return true;
      return r > g && g >= b - 5 && r > b + 10 && g < 100;
    };
    const larmWristShoe =
      countPixels(conv.skin, 32, 61, 4, 3, isShoe) +
      countPixels(conv.skin, 36, 61, 4, 3, isShoe) +
      countPixels(conv.skin, 40, 61, 4, 3, isShoe) +
      countPixels(conv.skin, 44, 61, 4, 3, isShoe);
    const larmWristWhite =
      countPixels(conv.skin, 32, 61, 4, 3, (r, g, b, a) => a > 16 && r > 200 && g > 200 && b > 200) +
      countPixels(conv.skin, 36, 61, 4, 3, (r, g, b, a) => a > 16 && r > 200 && g > 200 && b > 200) +
      countPixels(conv.skin, 40, 61, 4, 3, (r, g, b, a) => a > 16 && r > 200 && g > 200 && b > 200) +
      countPixels(conv.skin, 44, 61, 4, 3, (r, g, b, a) => a > 16 && r > 200 && g > 200 && b > 200);
    assert.equal(jacketOpaque, 0, `jacket plate must be dropped so the bow stays visible (${jacketOpaque} opaque)`);
    assert.ok(bowRed >= 20, `body front bow must remain visible (${bowRed} red)`);
    assert.ok(sailorLight >= 20, `sailor shirt must not be chroma-keyed away (${sailorLight} light)`);
    assert.equal(rsleeveOpaque, 0, `right sleeve plate must be dropped so the cuff stays visible`);
    assert.ok(rarmCuffWhite >= 16, `right arm white cuff must remain visible (${rarmCuffWhite} white)`);
    assert.equal(larmWristShoe, 0, `left arm wrist must not keep shoe-brown after sleeve mirroring (${larmWristShoe})`);
    assert.ok(larmWristWhite >= 32, `left arm wrist must show the mirrored white cuff (${larmWristWhite} white)`);
    let hatBtmLight = 0, hatBtmOpaque = 0, hatBtmPainted = 0;
    for (let y = 0; y < 8; y++) {
      for (let x = 48; x < 56; x++) {
        const i = (y * 64 + x) * 4;
        const r = conv.skin.data[i], g = conv.skin.data[i + 1], b = conv.skin.data[i + 2], a = conv.skin.data[i + 3];
        if (a <= 16) continue;
        hatBtmOpaque++;
        if (r >= 210 && g >= 210 && b >= 210) hatBtmLight++;
        else hatBtmPainted++;
      }
    }
    assert.ok(hatBtmLight <= 8, `hat_btm must not stay a mostly-opaque near-white page plate (${hatBtmLight} light of ${hatBtmOpaque} opaque)`);
    assert.ok(hatBtmPainted >= 12, `red hat paint on hat_btm must be kept (${hatBtmPainted} painted)`);
    for (const [sx, sy] of [[12, 16], [16, 16], [36, 16], [40, 16]] as const) {
      let seamOpaque = 0;
      for (let y = sy; y < sy + 4; y++) {
        for (let x = sx; x < sx + 4; x++) {
          if (conv.skin.data[(y * 64 + x) * 4 + 3] > 16) seamOpaque++;
        }
      }
      assert.equal(seamOpaque, 0, `official unused 4×4 seam (${sx},${sy}) must stay fully transparent`);
    }
    assert.ok(png.byteLength !== 715, `preferPack=${preferPack} 64 must not be the 715-byte packed result`);
    if (!firstSha) firstSha = sha;
    else assert.equal(sha, firstSha, "preferPack true and false must agree");
    const hatRed =
      countPixels(conv.skin, 8, 0, 8, 8, (r, g, b, a) => a > 16 && r > g + 40 && r > b + 40 && r > 120) +
      countPixels(conv.skin, 32, 0, 32, 16, (r, g, b, a) => a > 16 && r > g + 40 && r > b + 40 && r > 120);
    const skirtBlue =
      countPixels(conv.skin, 20, 24, 8, 8, (r, g, b, a) => a > 16 && b > r + 15 && b > g && b > 80) +
      countPixels(conv.skin, 4, 20, 4, 8, (r, g, b, a) => a > 16 && b > r + 15 && b > g && b > 80) +
      countPixels(conv.skin, 20, 52, 4, 8, (r, g, b, a) => a > 16 && b > r + 15 && b > g && b > 80);
    const shirtWhite = countPixels(conv.skin, 20, 20, 8, 8, isWhiteShirtPixel);
    assert.ok(hatRed >= 24, `red hat must land on crown / hat overlay (${hatRed} red)`);
    assert.ok(skirtBlue >= 16, `blue skirt islands must be filled (${skirtBlue} blue)`);
    assert.ok(shirtWhite >= 6, `body front must show a white sailor shirt (${shirtWhite} white)`);
    if (preferPack) save("523882e3-uv-accept-64.png", conv.skin);
  }
});


function blankSkin64(): RgbaImage {
  return { width: 64, height: 64, data: new Uint8Array(64 * 64 * 4) };
}

function paintRect(img: RgbaImage, x: number, y: number, w: number, h: number, rgb: [number, number, number]): void {
  fillRect(img, x, y, w, h, rgb[0], rgb[1], rgb[2], 255);
}

/** Official body / jacket / arm / leg island rects (classic, group order top, underside, right, front, left, back). */
const TEST_BODY: Array<[number, number, number, number]> = [[20, 16, 8, 4], [28, 16, 8, 4], [16, 20, 4, 12], [20, 20, 8, 12], [28, 20, 4, 12], [32, 20, 8, 12]];
const TEST_JACKET: Array<[number, number, number, number]> = [[20, 32, 8, 4], [28, 32, 8, 4], [16, 36, 4, 12], [20, 36, 8, 12], [28, 36, 4, 12], [32, 36, 8, 12]];
const TEST_ARM_R: Array<[number, number, number, number]> = [[44, 16, 4, 4], [48, 16, 4, 4], [40, 20, 4, 12], [44, 20, 4, 12], [48, 20, 4, 12], [52, 20, 4, 12]];
const TEST_ARM_L: Array<[number, number, number, number]> = [[36, 48, 4, 4], [40, 48, 4, 4], [32, 52, 4, 12], [36, 52, 4, 12], [40, 52, 4, 12], [44, 52, 4, 12]];
const TEST_LEG_R: Array<[number, number, number, number]> = [[4, 16, 4, 4], [8, 16, 4, 4], [0, 20, 4, 12], [4, 20, 4, 12], [8, 20, 4, 12], [12, 20, 4, 12]];
const TEST_LEG_L: Array<[number, number, number, number]> = [[20, 48, 4, 4], [24, 48, 4, 4], [16, 52, 4, 12], [20, 52, 4, 12], [24, 52, 4, 12], [28, 52, 4, 12]];
const TEST_HEAD: Array<[number, number, number, number]> = [[8, 0, 8, 8], [16, 0, 8, 8], [0, 8, 8, 8], [8, 8, 8, 8], [16, 8, 8, 8], [24, 8, 8, 8]];

function paintStructuredShirt(img: RgbaImage, rects: Array<[number, number, number, number]>): void {
  const colors: Array<[number, number, number]> = [
    [248, 248, 248],
    [40, 80, 180],
    [20, 40, 120],
    [200, 30, 40],
    [220, 180, 50],
    [90, 140, 200],
  ];
  for (const [x, y, w, h] of rects) {
    for (let yy = 0; yy < h; yy++) {
      for (let xx = 0; xx < w; xx++) {
        const i = ((y + yy) * img.width + (x + xx)) * 4;
        const c = colors[(yy + xx * 2) % colors.length];
        img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
      }
    }
  }
}

function paintFlatPlate(img: RgbaImage, rects: Array<[number, number, number, number]>): void {
  for (const [x, y, w, h] of rects) {
    for (let yy = 0; yy < h; yy++) {
      const c: [number, number, number] = yy < 2 ? [250, 250, 250] : [30, 70, 170];
      paintRect(img, x, y + yy, w, 1, c);
    }
  }
}

function paintSleeve(img: RgbaImage, rects: Array<[number, number, number, number]>): void {
  for (const [x, y, w, h] of rects) {
    for (let yy = 0; yy < h; yy++) {
      const c: [number, number, number] = yy < Math.floor(h / 2) ? [30, 70, 170] : [245, 245, 245];
      paintRect(img, x, y + yy, w, 1, c);
    }
  }
}

function paintLegShaft(img: RgbaImage, rects: Array<[number, number, number, number]>, flesh: [number, number, number] = [210, 150, 120], sock: [number, number, number] = [245, 245, 245], stripe: [number, number, number] = [30, 70, 170], shoe: [number, number, number] = [50, 28, 18]): void {
  for (const [x, y, w, h] of rects) {
    for (let yy = 0; yy < h; yy++) {
      let c = sock;
      if (h <= 4) c = sock;
      else if (yy < 3) c = flesh;
      else if (yy === 3) c = stripe;
      else if (yy >= h - 3) c = shoe;
      paintRect(img, x, y + yy, w, 1, c);
    }
  }
}

function seedMinimalAtlas(img: RgbaImage): void {
  for (const [x, y, w, h] of TEST_HEAD) paintRect(img, x, y, w, h, [200, 40, 40]);
  paintStructuredShirt(img, TEST_BODY);
  paintSleeve(img, TEST_ARM_R);
  paintLegShaft(img, TEST_LEG_L);
  paintLegShaft(img, TEST_LEG_R, [200, 140, 110], [240, 240, 240], [25, 60, 150], [45, 24, 16]);
}

test("high-fill low-detail jacket plate is dropped when the body front already has more structure", () => {
  const img = blankSkin64();
  seedMinimalAtlas(img);
  paintFlatPlate(img, TEST_JACKET);
  const keep = decideOverlays(img, "classic");
  assert.equal(keep.body, false, "flat jacket over a structured sailor/bow shirt must be dropped");
});

test("structured body overlay is kept when it is not a flatter plate than the base", () => {
  const img = blankSkin64();
  seedMinimalAtlas(img);
  paintStructuredShirt(img, TEST_JACKET);
  const keep = decideOverlays(img, "classic");
  assert.equal(keep.body, true, "a jacket with as much structure as the shirt must be kept");
});

test("a sleeve-like arm is mirrored onto a leg-like arm that copies this skin's own leg", () => {
  const img = blankSkin64();
  seedMinimalAtlas(img);
  paintSleeve(img, TEST_ARM_R);
  paintLegShaft(img, TEST_ARM_L);
  const legs = [TEST_LEG_R, TEST_LEG_L];
  assert.equal(classifyArmRole(img, TEST_ARM_R, legs), "sleeve");
  assert.equal(classifyArmRole(img, TEST_ARM_L, legs), "leg");
  const keep = { hat: true, body: false, armRight: false, armLeft: false, legRight: false, legLeft: false };
  const result = repairMismatchedArmIdentity(img, "classic", keep);
  assert.equal(result.copied, true);
  assert.equal(result.dest, "left");
  assert.equal(classifyArmRole(img, TEST_ARM_L, legs), "sleeve");
  const isShoe = (r: number, g: number, b: number, a: number) => {
    if (a <= 16) return false;
    const L = 0.299 * r + 0.587 * g + 0.114 * b;
    if (L > 110 || L < 15) return false;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    if (chroma < 8 && L < 70) return true;
    return r > g && g >= b - 5 && r > b + 10 && g < 100;
  };
  const wristShoe =
    countPixels(img, 32, 61, 4, 3, isShoe) +
    countPixels(img, 36, 61, 4, 3, isShoe) +
    countPixels(img, 40, 61, 4, 3, isShoe) +
    countPixels(img, 44, 61, 4, 3, isShoe);
  const wristWhite =
    countPixels(img, 32, 61, 4, 3, (r, g, b, a) => a > 16 && r > 200 && g > 200 && b > 200) +
    countPixels(img, 36, 61, 4, 3, (r, g, b, a) => a > 16 && r > 200 && g > 200 && b > 200) +
    countPixels(img, 40, 61, 4, 3, (r, g, b, a) => a > 16 && r > 200 && g > 200 && b > 200) +
    countPixels(img, 44, 61, 4, 3, (r, g, b, a) => a > 16 && r > 200 && g > 200 && b > 200);
  assert.equal(wristShoe, 0, "mirrored cuff must not leave shoe-brown at the wrist");
  assert.ok(wristWhite >= 32, "mirrored cuff must be white at the wrist");
});

test("limb-identity repair does not invent a sleeve when both arms are leg-like or the match is weak", () => {
  const both = blankSkin64();
  seedMinimalAtlas(both);
  paintLegShaft(both, TEST_ARM_R);
  paintLegShaft(both, TEST_ARM_L);
  const legs = [TEST_LEG_R, TEST_LEG_L];
  assert.equal(classifyArmRole(both, TEST_ARM_R, legs), "leg");
  assert.equal(classifyArmRole(both, TEST_ARM_L, legs), "leg");
  const keep = { hat: true, body: false, armRight: false, armLeft: false, legRight: false, legLeft: false };
  const bothResult = repairMismatchedArmIdentity(both, "classic", keep);
  assert.equal(bothResult.copied, false, "both-leg arms must be left untouched");
  assert.equal(bothResult.dest, null);

  const weak = blankSkin64();
  seedMinimalAtlas(weak);
  paintSleeve(weak, TEST_ARM_R);
  // Flesh-top + shoe-bottom bands, but mid-shaft and palette do not copy either leg.
  paintLegShaft(weak, TEST_ARM_L, [180, 110, 90], [20, 160, 40], [180, 20, 180], [40, 20, 10]);
  assert.equal(classifyArmRole(weak, TEST_ARM_R, legs), "sleeve");
  assert.equal(classifyArmRole(weak, TEST_ARM_L, legs), "unknown", "high MAE to the skin's own legs is not a confident leg copy");
  const weakResult = repairMismatchedArmIdentity(weak, "classic", keep);
  assert.equal(weakResult.copied, false, "uncertain classification must not invent a sleeve");
  // Destination pixels stay as painted (green mid-shaft still present).
  const midGreen = countPixels(weak, 36, 55, 4, 4, (r, g, b, a) => a > 16 && g > r + 40 && g > b);
  assert.ok(midGreen >= 8, "uncertain left arm must keep its original pixels");
});


function paintCapRow(img: RgbaImage, x: number, y: number, w: number, rgb: [number, number, number] = [200, 40, 45]): void {
  paintRect(img, x, y, w, 1, rgb);
}

function paintHairRow(img: RgbaImage, x: number, y: number, w: number, rgb: [number, number, number] = [70, 48, 40]): void {
  paintRect(img, x, y, w, 1, rgb);
}

function paintFleshPatch(img: RgbaImage, x: number, y: number, w: number, h: number): void {
  paintRect(img, x, y, w, h, [250, 190, 165]);
}

test("covering hat_f hair plate is windowed and a short cap brim is kept", () => {
  const img = blankSkin64();
  // Base face already has flesh + hair bangs.
  for (let y = 0; y < 2; y++) paintHairRow(img, 8, 8 + y, 8);
  paintFleshPatch(img, 8, 10, 8, 6);
  // Overlay: 2-row cap brim + 6-row dark hair plate, no facial flesh.
  for (let y = 0; y < 2; y++) paintCapRow(img, 40, 8 + y, 8);
  for (let y = 2; y < 8; y++) paintHairRow(img, 40, 8 + y, 8);
  const beforeHead = new Uint8Array(8 * 8 * 4);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      beforeHead.set(img.data.subarray(((8 + y) * 64 + (8 + x)) * 4, ((8 + y) * 64 + (8 + x)) * 4 + 4), (y * 8 + x) * 4);
    }
  }
  const result = openHatOverlayFaceWindow(img);
  assert.ok(result.punched.includes("front"), "covering hat_f plate must be windowed");
  const brimCap = countPixels(img, 40, 8, 8, 2, (r, g, b, a) => a > 16 && r > g + 40 && r > b + 40 && r > 80);
  const lowerTrans = countPixels(img, 40, 10, 8, 6, (_r, _g, _b, a) => a <= 16);
  assert.equal(brimCap, 16, "short cap brim on hat_f rows 0–1 must stay");
  assert.equal(lowerTrans, 48, "hat_f rows 2–7 hair plate must become transparent");
  let headDiff = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const i = ((8 + y) * 64 + (8 + x)) * 4;
      const s = (y * 8 + x) * 4;
      for (let c = 0; c < 4; c++) if (img.data[i + c] !== beforeHead[s + c]) headDiff++;
    }
  }
  assert.equal(headDiff, 0, "head_f must be left unchanged");
});

test("hat overlay that already carries its own facial flesh is left alone", () => {
  const img = blankSkin64();
  for (let y = 0; y < 2; y++) paintHairRow(img, 8, 8 + y, 8);
  paintFleshPatch(img, 8, 10, 8, 6);
  for (let y = 0; y < 2; y++) paintCapRow(img, 40, 8 + y, 8);
  for (let y = 2; y < 4; y++) paintHairRow(img, 40, 8 + y, 8);
  // t238u-style: light flesh and a highlight on the lower overlay face.
  paintFleshPatch(img, 40, 12, 8, 4);
  paintRect(img, 42, 13, 2, 1, [250, 249, 250]);
  const before = new Uint8Array(img.data);
  const result = openHatOverlayFaceWindow(img);
  assert.equal(result.punched.length, 0, "overlay with its own flesh must not be punched");
  assert.deepEqual(img.data, before, "t238u-style hat_f pixels must stay");
});

test("uncertain or featureless-base hat overlay does not invent a window", () => {
  // Overlay plate but base front has no facial flesh and is almost empty.
  const emptyBase = blankSkin64();
  for (let y = 0; y < 2; y++) paintCapRow(emptyBase, 40, 8 + y, 8);
  for (let y = 2; y < 8; y++) paintHairRow(emptyBase, 40, 8 + y, 8);
  const beforeEmpty = new Uint8Array(emptyBase.data);
  const emptyResult = openHatOverlayFaceWindow(emptyBase);
  assert.equal(emptyResult.punched.length, 0, "do not punch when the base face is not painted");
  assert.deepEqual(emptyBase.data, beforeEmpty);

  // Structured overlay (many clusters) over a painted face: uncertain / not a flat plate.
  const mixed = blankSkin64();
  paintFleshPatch(mixed, 8, 10, 8, 6);
  const colors: Array<[number, number, number]> = [
    [30, 70, 160], [240, 240, 245], [20, 20, 20], [70, 48, 40], [220, 160, 130], [90, 140, 200],
  ];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      paintRect(mixed, 40 + x, 8 + y, 1, 1, colors[(y + x * 2) % colors.length]);
    }
  }
  const beforeMixed = new Uint8Array(mixed.data);
  const mixedResult = openHatOverlayFaceWindow(mixed);
  assert.equal(mixedResult.punched.length, 0, "structured or uncertain overlay must not invent a window");
  assert.deepEqual(mixed.data, beforeMixed);
});
