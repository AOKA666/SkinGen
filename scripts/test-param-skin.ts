import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  CLASSIC_UNUSED_TEXELS,
  CLASSIC_USED_TEXELS,
  PRESETS,
  enforceSheet,
  isDebugSkin,
  mask,
  parts,
  randomSpec,
  rect,
  render,
  sanitize,
  unusedTransparency,
  usedTexelCount,
} from "../shared/param-skin/index.ts";

test("classic official mask used texels are 3264 and unused are 832", () => {
  const counts = usedTexelCount(parts(false));
  assert.equal(counts.used, CLASSIC_USED_TEXELS);
  assert.equal(counts.unused, CLASSIC_UNUSED_TEXELS);
});

test("after rendering a classic preset, unused 832 cells stay fully transparent", () => {
  const spec = sanitize(PRESETS.find((p) => p.name === "Adventurer")!.spec);
  assert.equal(spec.slim, false);
  const P = parts(false);
  const m = mask(P);
  const { pixels, rep } = render(spec, false);
  const unused = unusedTransparency(pixels, m);
  assert.equal(unused.unused, CLASSIC_UNUSED_TEXELS);
  assert.equal(unused.opaqueUnused, 0);
  const usedCells = usedTexelCount(P).used;
  assert.equal(usedCells, CLASSIC_USED_TEXELS);
  assert.equal(rep.stray, 0);
  assert.equal(rep.partial, 0);
  assert.equal(rep.baseHole, 0);
});

test("slim arm widths are 3 and official origins match U.parts", () => {
  const classic = parts(false);
  const slim = parts(true);
  assert.deepEqual(classic.head.o, [0, 0]);
  assert.deepEqual(classic.head.s, [8, 8, 8]);
  assert.deepEqual(classic.headO.o, [32, 0]);
  assert.deepEqual(classic.body.o, [16, 16]);
  assert.deepEqual(classic.body.s, [8, 12, 4]);
  assert.deepEqual(classic.bodyO.o, [16, 32]);
  assert.deepEqual(classic.rArm.o, [40, 16]);
  assert.deepEqual(classic.rArmO.o, [40, 32]);
  assert.deepEqual(classic.lArm.o, [32, 48]);
  assert.deepEqual(classic.lArmO.o, [48, 48]);
  assert.deepEqual(classic.rLeg.o, [0, 16]);
  assert.deepEqual(classic.rLegO.o, [0, 32]);
  assert.deepEqual(classic.lLeg.o, [16, 48]);
  assert.deepEqual(classic.lLegO.o, [0, 48]);
  assert.equal(classic.rArm.s[0], 4);
  assert.equal(classic.lArm.s[0], 4);
  assert.equal(slim.rArm.s[0], 3);
  assert.equal(slim.lArm.s[0], 3);
  assert.equal(slim.rArmO.s[0], 3);
  assert.equal(slim.lArmO.s[0], 3);
  assert.deepEqual(slim.rArm.o, [40, 16]);
  assert.deepEqual(slim.lArm.o, [32, 48]);
  // Official Steve/Alex front of head is (8,8) 8×8; slim arm front is 3 wide.
  assert.deepEqual(rect(classic.head, "front"), [8, 8, 8, 8]);
  assert.deepEqual(rect(classic.head, "top"), [8, 0, 8, 8]);
  assert.deepEqual(rect(slim.rArm, "front"), [44, 20, 3, 12]);
  assert.deepEqual(rect(classic.rArm, "front"), [44, 20, 4, 12]);
});

test("sanitize falls back unknown enums and colors to defaults", () => {
  const s = sanitize({
    slim: "yes",
    seed: 1.5,
    texture: "chunky",
    skin: "orange",
    hair: { style: "ponytail", color: "brown" },
    eyes: { style: "glow", color: "#12" },
    mouth: "grin",
    blush: "true",
    glasses: 1,
    glassesColor: "black",
    hat: { style: "fedora", color: "#fff", color2: "red" },
    top: { style: "dress", color: "#ABC", accent: "nope", detail: "logo", extra: "#gggggg" },
    bottom: { style: "cape", color: "#12345", accent: "" },
    socks: { style: "thigh", color: "#ffff", stripe: "blue" },
    shoes: { style: "heels", color: "#zzzzzz" },
    unknown: "drop-me",
  });
  assert.equal(s.slim, false);
  assert.equal(s.seed, 7);
  assert.equal(s.texture, "fine");
  assert.equal(s.shade, "rich");
  assert.equal(s.skin, "#f1c7a5");
  assert.equal(s.hair.style, "short");
  assert.equal(s.hair.color, "#4a3426");
  assert.equal(s.eyes.style, "normal");
  assert.equal(s.mouth, "smile");
  assert.equal(s.blush, false);
  assert.equal(s.glasses, false);
  assert.equal(s.hat.style, "none");
  // 3-digit #fff expands when the string matches #rgb
  assert.equal(s.hat.color, "#ffffff");
  assert.equal(s.top.style, "tshirt");
  assert.equal(s.top.color, "#aabbcc");
  assert.equal(s.top.detail, "plain");
  assert.equal(s.bottom.style, "jeans");
  assert.equal(s.socks.style, "none");
  assert.equal(s.shoes.style, "sneaker");
  assert.equal("unknown" in s, false);
});

test("render reports stray/partial/baseHole = 0 for every preset", () => {
  for (const preset of PRESETS) {
    const spec = sanitize(preset.spec);
    const { rep } = render(spec, false);
    assert.equal(rep.stray, 0, preset.name + " stray");
    assert.equal(rep.partial, 0, preset.name + " partial");
    assert.equal(rep.baseHole, 0, preset.name + " baseHole");
  }
});

test("forcing a base-layer hole is counted and filled with skin color", () => {
  const spec = sanitize(PRESETS[1]!.spec);
  const { pixels } = render(spec, false);
  const P = parts(spec.slim);
  const m = mask(P);
  const baseIdx = m.findIndex((v) => v === 1);
  assert.ok(baseIdx >= 0);
  const o = baseIdx * 4;
  pixels[o] = 0;
  pixels[o + 1] = 0;
  pixels[o + 2] = 0;
  pixels[o + 3] = 0;
  const rep = enforceSheet(pixels, P, m, spec.skin);
  assert.equal(rep.baseHole, 1);
  assert.equal(pixels[o + 3], 255);
  assert.equal(pixels[o], 0xc9);
  assert.equal(pixels[o + 1], 0x8f);
  assert.equal(pixels[o + 2], 0x66);
});

test("render(debug=false) is not the UV debug skin", () => {
  const sailor = sanitize(PRESETS[0]!.spec);
  const worn = render(sailor, false);
  const debug = render(sailor, true);
  assert.equal(isDebugSkin(debug.pixels, sailor.slim), true);
  assert.equal(isDebugSkin(worn.pixels, sailor.slim), false);
  const wornHash = createHash("sha256").update(Buffer.from(worn.pixels)).digest("hex");
  const debugHash = createHash("sha256").update(Buffer.from(debug.pixels)).digest("hex");
  assert.notEqual(wornHash, debugHash);
  // Magenta first pixel of the head front is only on the debug sheet.
  assert.equal(debug.rep.stray, 0);
  assert.equal(worn.rep.stray, 0);
});

test("random generator returns a sanitized spec that renders cleanly", () => {
  const s = randomSpec();
  const { rep } = render(s, false);
  assert.equal(typeof s.slim, "boolean");
  assert.equal(s.skin.startsWith("#"), true);
  assert.equal(s.skin.length, 7);
  assert.equal(rep.stray, 0);
  assert.equal(rep.partial, 0);
  assert.equal(rep.baseHole, 0);
});

test("Sailor girl is slim sailor and Adventurer is classic jacket", () => {
  const sailor = sanitize(PRESETS[0]!.spec);
  const adventurer = sanitize(PRESETS[1]!.spec);
  assert.equal(PRESETS[0]!.name, "Sailor girl");
  assert.equal(PRESETS[1]!.name, "Adventurer");
  assert.equal(sailor.slim, true);
  assert.equal(sailor.top.style, "sailor");
  assert.equal(sailor.bottom.style, "skirt");
  assert.equal(adventurer.slim, false);
  assert.equal(adventurer.top.style, "jacket");
});

test("DEFAULT_SPEC and sanitize default shade is rich", () => {
  const empty = sanitize({});
  assert.equal(empty.shade, "rich");
  const none = sanitize({ shade: "none" });
  assert.equal(none.shade, "none");
  const soft = sanitize({ shade: "soft" });
  assert.equal(soft.shade, "soft");
  const bad = sanitize({ shade: "flat" });
  assert.equal(bad.shade, "rich");
});

test("rich shade changes some non-locked clothing/limb pixels vs none on same seed", () => {
  const base = sanitize({ ...PRESETS.find((p) => p.name === "Adventurer")!.spec, seed: 42, texture: "fine" });
  const none = render({ ...base, shade: "none" }, false).pixels;
  const rich = render({ ...base, shade: "rich" }, false).pixels;
  const soft = render({ ...base, shade: "soft" }, false).pixels;
  let clothingDiff = 0;
  let lockedSame = 0;
  let lockedTotal = 0;
  // Locked eye pixels only (head front local (1,4)/(2,4)/(5,4)/(6,4) → sheet (9,12)/(10,12)/(13,12)/(14,12)).
  const eyeIdx = [9, 10, 13, 14].map((x) => 12 * 64 + x);
  for (const idx of eyeIdx) {
    const o = idx * 4;
    if (!none[o + 3] || !rich[o + 3]) continue;
    lockedTotal++;
    if (none[o] === rich[o] && none[o + 1] === rich[o + 1] && none[o + 2] === rich[o + 2]) lockedSame++;
  }
  // Clothing: body front island (20,20)-(27,31) classic
  for (let y = 20; y < 32; y++) {
    for (let x = 20; x < 28; x++) {
      const o = (y * 64 + x) * 4;
      if (!none[o + 3] || !rich[o + 3]) continue;
      if (none[o] !== rich[o] || none[o + 1] !== rich[o + 1] || none[o + 2] !== rich[o + 2]) clothingDiff++;
    }
  }
  assert.ok(clothingDiff > 0, "expected rich lighting to change body pixels vs none");
  assert.ok(lockedTotal > 0, "expected eye pixels present");
  assert.equal(lockedSame, lockedTotal, "locked face eye pixels must match none vs rich");
  // soft should also differ from none somewhere on body
  let softDiff = 0;
  for (let y = 20; y < 32; y++) {
    for (let x = 20; x < 28; x++) {
      const o = (y * 64 + x) * 4;
      if (!none[o + 3] || !soft[o + 3]) continue;
      if (none[o] !== soft[o] || none[o + 1] !== soft[o + 1] || none[o + 2] !== soft[o + 2]) softDiff++;
    }
  }
  assert.ok(softDiff > 0, "expected soft lighting to change body pixels vs none");
});
