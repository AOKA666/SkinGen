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
  buildImagePrompt,
  buildPrompt,
  IMAGE_PARAM_PROMPT,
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

test("long hair paints opaque bodyO back hang and keeps front face eyes non-hair", () => {
  const sailor = sanitize({
    ...PRESETS.find((p) => p.name === "Sailor girl")!.spec,
    hair: { style: "long", color: "#39c5bb" },
    seed: 11,
    shade: "none",
    texture: "none",
  });
  assert.equal(sailor.hair.style, "long");
  const adventurer = sanitize({
    ...PRESETS.find((p) => p.name === "Adventurer")!.spec,
    hair: { style: "long", color: "#4a3426" },
    top: { style: "jacket", color: "#1a1a28", accent: "#c9a227", detail: "plain", extra: "#c9a227" },
    seed: 22,
    shade: "none",
    texture: "none",
  });
  assert.equal(adventurer.hair.style, "long");
  assert.equal(adventurer.top.style, "jacket");

  for (const [label, spec] of [
    ["Sailor girl long", sailor],
    ["Adventurer long jacket", adventurer],
  ] as const) {
    const { pixels, rep } = render(spec, false);
    assert.equal(rep.stray, 0, label + " stray");
    assert.equal(rep.partial, 0, label + " partial");
    assert.equal(rep.baseHole, 0, label + " baseHole");
    const P = parts(spec.slim);
    const unused = unusedTransparency(pixels, mask(P));
    assert.equal(unused.opaqueUnused, 0, label + " opaqueUnused");

    // bodyO back: origin [16,32] s[8,12,4] → [32,36,8,12]
    const back = rect(P.bodyO, "back");
    assert.deepEqual(back, [32, 36, 8, 12]);
    let opaqueHang = 0;
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 8; x++) {
        const o = ((back[1] + y) * 64 + back[0] + x) * 4;
        if (pixels[o + 3] === 255) opaqueHang++;
      }
    }
    assert.ok(opaqueHang >= 40, label + " expected opaque bodyO back hair hang, got " + opaqueHang);

    const hairRgb = (() => {
      const h = spec.hair.color.replace("#", "");
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    })();
    const nearHair = (o: number) => {
      const dr = Math.abs(pixels[o]! - hairRgb[0]!);
      const dg = Math.abs(pixels[o + 1]! - hairRgb[1]!);
      const db = Math.abs(pixels[o + 2]! - hairRgb[2]!);
      return dr + dg + db < 40;
    };
    for (const [lx, ly] of [
      [1, 4],
      [2, 4],
      [5, 4],
      [6, 4],
      [3, 6],
      [4, 6],
    ] as const) {
      const o = ((8 + ly) * 64 + (8 + lx)) * 4;
      assert.equal(pixels[o + 3], 255, label + ` face (${lx},${ly}) opaque`);
      assert.equal(nearHair(o), false, label + ` face (${lx},${ly}) must not be hair-colored`);
    }
  }
});

test("image and text prompts include long-hair / robe likeness rules", () => {
  const img = buildImagePrompt("twin tails teal hair");
  const txt = buildPrompt("巫师袍长发");
  assert.match(IMAGE_PARAM_PROMPT, /hair\.style long/i);
  assert.match(img, /MUST be "long"/);
  assert.match(img, /wizard robes/i);
  assert.match(img, /solid hair-colored cube/i);
  assert.match(img, /Prefer shade: "rich"/);
  assert.match(txt, /hair\.style 必须是 "long"/);
  assert.match(txt, /巫师袍/);
  assert.match(txt, /shade: "rich"/);
  assert.match(img, /twin tails teal hair/);
});

test("helmet enum sanitizes and armor paint uses chest glow + overlay", () => {
  const s = sanitize({
    hair: { style: "none", color: "#222222" },
    eyes: { style: "normal", color: "#7ec8ff" },
    mouth: "none",
    hat: { style: "helmet", color: "#c62d2d", color2: "#e8c547" },
    top: { style: "armor", color: "#c62d2d", accent: "#e8c547", detail: "emblem", emblem: "reactor", extra: "#7ec8ff" },
    bottom: { style: "jeans", color: "#c62d2d", accent: "#e8c547" },
    shoes: { style: "boot", color: "#e8c547" },
    shade: "rich",
  });
  assert.equal(s.hat.style, "helmet");
  assert.equal(s.top.style, "armor");
  assert.equal(s.top.detail, "emblem");
  const { pixels, rep } = render(s, false);
  assert.equal(rep.stray, 0);
  assert.equal(rep.partial, 0);
  assert.equal(rep.baseHole, 0);
  const P = parts(false);
  // Head front eye-slit row should carry glow, not bare skin tone.
  const [hx, hy] = rect(P.head, "front");
  const eye = (hx + 2 + (hy + 3) * 64) * 4;
  assert.notEqual(pixels[eye], 0xf1);
  // Body overlay front has some opaque armor seam/trim pixels.
  const [bx, by] = rect(P.bodyO, "front");
  let over = 0;
  for (let y = 0; y < 12; y++) for (let x = 0; x < 8; x++) if (pixels[((by + y) * 64 + bx + x) * 4 + 3]) over++;
  assert.ok(over >= 8, `expected bodyO front armor pixels, got ${over}`);
  // Chest glow (extra cyan-ish) appears on body front around emblem.
  const [fx, fy] = rect(P.body, "front");
  const glow = (fx + 3 + (fy + 3) * 64) * 4;
  assert.ok(pixels[glow + 2] > pixels[glow], "chest glow should be bluish");
});

test("image and text prompts include armor / helmet likeness rules", () => {
  const img = buildImagePrompt("");
  const txt = buildPrompt("red gold armor");
  for (const s of [img, IMAGE_PARAM_PROMPT, txt]) {
    assert.match(s, /armor/i);
    assert.match(s, /helmet/i);
    assert.match(s, /emblem/i);
  }
});

function syntheticFigure(opts: {
  bg: [number, number, number];
  head: [number, number, number];
  torso: [number, number, number];
  accent?: [number, number, number];
  glow?: [number, number, number];
  legs?: [number, number, number];
}) {
  const w = 160;
  const h = 220;
  const data = new Uint8Array(w * h * 4);
  const set = (x: number, y: number, c: [number, number, number]) => {
    const i = (y * w + x) * 4;
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
  };
  const fill = (x0: number, y0: number, x1: number, y1: number, c: [number, number, number]) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(x, y, c);
  };
  fill(0, 0, w, h, opts.bg);
  fill(Math.floor(w * 0.34), Math.floor(h * 0.06), Math.floor(w * 0.66), Math.floor(h * 0.28), opts.head);
  fill(Math.floor(w * 0.28), Math.floor(h * 0.28), Math.floor(w * 0.72), Math.floor(h * 0.58), opts.torso);
  if (opts.accent) {
    fill(Math.floor(w * 0.28), Math.floor(h * 0.28), Math.floor(w * 0.38), Math.floor(h * 0.36), opts.accent);
    fill(Math.floor(w * 0.62), Math.floor(h * 0.28), Math.floor(w * 0.72), Math.floor(h * 0.36), opts.accent);
  }
  if (opts.glow) fill(Math.floor(w * 0.44), Math.floor(h * 0.38), Math.floor(w * 0.56), Math.floor(h * 0.48), opts.glow);
  const legs = opts.legs ?? opts.torso;
  fill(Math.floor(w * 0.32), Math.floor(h * 0.58), Math.floor(w * 0.46), Math.floor(h * 0.9), legs);
  fill(Math.floor(w * 0.54), Math.floor(h * 0.58), Math.floor(w * 0.68), Math.floor(h * 0.9), legs);
  return { width: w, height: h, data };
}

test("refineSpecColorsFromImage lifts collapsed tshirt to armor+helmet on armored figure", async () => {
  const { refineSpecColorsFromImage } = await import("../shared/param-skin/index.ts");
  const img = syntheticFigure({
    bg: [16, 16, 20],
    head: [150, 40, 36],
    torso: [150, 40, 36],
    accent: [230, 190, 70],
    glow: [240, 245, 255],
    legs: [150, 40, 36],
  });
  const collapsed = sanitize({
    hair: { style: "short", color: "#4a3426" },
    hat: { style: "none", color: "#c62d2d", color2: "#ffffff" },
    top: { style: "tshirt", color: "#c62d2d", accent: "#e8c547", detail: "plain", extra: "#e8c547" },
    bottom: { style: "jeans", color: "#c62d2d", accent: "#e8c547" },
    mouth: "smile",
  });
  assert.equal(collapsed.top.style, "tshirt");
  assert.equal(collapsed.hat.style, "none");
  const refined = refineSpecColorsFromImage(collapsed, img);
  assert.equal(refined.top.style, "armor");
  assert.equal(refined.hat.style, "helmet");
  assert.equal(refined.top.detail, "emblem");
  assert.equal(refined.hair.style, "none");
  const { rep } = render(refined, false);
  assert.equal(rep.stray, 0);
  assert.equal(rep.baseHole, 0);
});

test("refineSpecColorsFromImage does not armor-up a normal red tee with skin face", async () => {
  const { refineSpecColorsFromImage } = await import("../shared/param-skin/index.ts");
  const img = syntheticFigure({
    bg: [240, 236, 228],
    head: [225, 180, 145],
    torso: [200, 40, 45],
    legs: [50, 70, 120],
  });
  const collapsed = sanitize({
    hair: { style: "short", color: "#4a3426" },
    hat: { style: "none", color: "#c62d2d", color2: "#ffffff" },
    top: { style: "tshirt", color: "#c62d2d", accent: "#ffffff", detail: "plain", extra: "#c62d2d" },
    bottom: { style: "jeans", color: "#34425e", accent: "#2b1d14" },
  });
  const refined = refineSpecColorsFromImage(collapsed, img);
  assert.equal(refined.top.style, "tshirt");
  assert.equal(refined.hat.style, "none");
  assert.equal(refined.top.detail, "plain");
});

test("findCharacterBounds ignores top padding and title-bar chrome", async () => {
  const { findCharacterBounds, detectArmorCues, refineSpecColorsFromImage } = await import("../shared/param-skin/index.ts");
  const base = syntheticFigure({
    bg: [240, 236, 228],
    head: [150, 40, 36],
    torso: [150, 40, 36],
    accent: [230, 190, 70],
    glow: [240, 245, 255],
    legs: [150, 40, 36],
  });
  // Paint a dark title bar across the top 12% — must not become the character box.
  for (let y = 0; y < Math.floor(base.height * 0.12); y++) {
    for (let x = 0; x < base.width; x++) {
      const i = (y * base.width + x) * 4;
      base.data[i] = 40; base.data[i + 1] = 44; base.data[i + 2] = 48; base.data[i + 3] = 255;
    }
  }
  // Shift the figure down by adding top padding via a taller canvas.
  const pad = Math.floor(base.height * 0.15);
  const tall = {
    width: base.width,
    height: base.height + pad,
    data: new Uint8Array((base.height + pad) * base.width * 4),
  };
  for (let i = 0; i < tall.width * pad; i++) {
    const o = i * 4;
    tall.data[o] = 240; tall.data[o + 1] = 236; tall.data[o + 2] = 228; tall.data[o + 3] = 255;
  }
  tall.data.set(base.data, tall.width * pad * 4);

  const bounds = findCharacterBounds(tall);
  assert.ok(bounds, "expected character bounds");
  assert.ok(bounds!.y0 > 0.08, `title/padding must not own y0, got ${bounds!.y0}`);
  assert.ok(bounds!.y1 - bounds!.y0 > 0.4, "character height");

  const collapsed = sanitize({
    hair: { style: "short", color: "#4a3426" },
    hat: { style: "none", color: "#c62d2d", color2: "#ffffff" },
    top: { style: "tshirt", color: "#c62d2d", accent: "#e8c547", detail: "plain", extra: "#e8c547" },
    bottom: { style: "jeans", color: "#c62d2d", accent: "#e8c547" },
    mouth: "smile",
  });
  const cues = detectArmorCues(tall);
  assert.equal(cues.shouldUpgradeArmor, true);
  const refined = refineSpecColorsFromImage(collapsed, tall);
  assert.equal(refined.top.style, "armor");
  assert.equal(refined.hat.style, "helmet");
  // Crown red-ish, faceplate gold-ish when both present.
  const crown = refined.hat.color.toLowerCase();
  const face = refined.hat.color2.toLowerCase();
  assert.notEqual(crown, face);
  const { rep } = render(refined, false);
  assert.equal(rep.stray, 0);
  assert.equal(rep.baseHole, 0);
});

test("findCharacterBounds strips light outer matte then lifts armor", async () => {
  const { findCharacterBounds, refineSpecColorsFromImage } = await import("../shared/param-skin/index.ts");
  const inner = syntheticFigure({
    bg: [30, 28, 32],
    head: [150, 40, 36],
    torso: [150, 40, 36],
    accent: [230, 190, 70],
    glow: [240, 245, 255],
    legs: [150, 40, 36],
  });
  const pad = 12;
  const w = inner.width + pad * 2;
  const h = inner.height + pad * 2;
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    data[o] = 245; data[o + 1] = 245; data[o + 2] = 245; data[o + 3] = 255;
  }
  for (let y = 0; y < inner.height; y++) {
    for (let x = 0; x < inner.width; x++) {
      const si = (y * inner.width + x) * 4;
      const di = ((y + pad) * w + (x + pad)) * 4;
      data[di] = inner.data[si]; data[di + 1] = inner.data[si + 1]; data[di + 2] = inner.data[si + 2]; data[di + 3] = inner.data[si + 3];
    }
  }
  const framed = { width: w, height: h, data };
  const bounds = findCharacterBounds(framed);
  assert.ok(bounds, "bounds");
  // Must not treat the whole light-matted canvas as the figure.
  assert.ok(bounds!.x0 > 0.02 && bounds!.x1 < 0.98, JSON.stringify(bounds));
  assert.ok(bounds!.y0 > 0.02 && bounds!.y1 < 0.98, JSON.stringify(bounds));
  const collapsed = sanitize({
    hair: { style: "short", color: "#4a3426" },
    hat: { style: "none", color: "#c62d2d", color2: "#ffffff" },
    top: { style: "tshirt", color: "#c62d2d", accent: "#e8c547", detail: "plain", extra: "#e8c547" },
    bottom: { style: "jeans", color: "#c62d2d", accent: "#e8c547" },
    mouth: "smile",
  });
  const refined = refineSpecColorsFromImage(collapsed, framed);
  assert.equal(refined.top.style, "armor");
  assert.equal(refined.hat.style, "helmet");
  assert.equal(refined.top.detail, "emblem");
  const { rep } = render(refined, false);
  assert.equal(rep.stray, 0);
  assert.equal(rep.baseHole, 0);
});

test("pixel-art grids render cleanly onto 64x64 UV with 360 wrapping and survive refineSpecColorsFromImage", async () => {
  const { hasPixelArt, refineSpecColorsFromImage } = await import("../shared/param-skin/index.ts");
  const spec = sanitize({
    slim: false,
    shade: "rich",
    hat: { style: "mask", color: "#c81d25", color2: "#16161e" },
    top: { style: "bodysuit", color: "#c81d25", accent: "#173b8f", detail: "web", extra: "#16161e" },
    bottom: { style: "jeans", color: "#173b8f", accent: "#c81d25" },
    shoes: { style: "boot", color: "#c81d25" },
    art: {
      palette: {
        R: "#d62229",
        r: "#a8181f",
        K: "#15151e",
        W: "#f5f7fc",
        B: "#183e96",
        b: "#102b6b",
      },
      headFront: [
        "RKRKKRKR",
        "RRRRRRRR",
        "KKRRRRKK",
        "KWWKKWWK",
        "KWWKKWWK",
        "RKKRRKKR",
        "RRKRRKRR",
        "RKRKKRKR",
      ],
      headOverlay: [
        "........",
        "........",
        "KK....KK",
        "K......K",
        "K......K",
        ".KK..KK.",
        "........",
        "........",
      ],
      bodyFront: [
        "RRKRRKRR",
        "RRRRRRRR",
        "BRKRRKRB",
        "BRRKKRRB",
        "BRKKKKRB",
        "BRRKKRRB",
        "BRKRRKRB",
        "BBRRRRBB",
        "BBRRRRBB",
        "BBBRRBBB",
        "BBBBBBBB",
        "BBBBBBBB",
      ],
      armFront: [
        "RRKR",
        "RRRR",
        "RRBB",
        "RRBB",
        "RRBB",
        "RBBB",
        "RBBB",
        "RBBB",
        "RRKR",
        "RRRR",
        "RKRK",
        "rrrr",
      ],
      legFront: [
        "BBBB",
        "BBBB",
        "BBbB",
        "BBBB",
        "BBBB",
        "BBBB",
        "RRKR",
        "RRRR",
        "RRKR",
        "RRRR",
        "rKrK",
        "rrrr",
      ],
    },
  });
  assert.equal(hasPixelArt(spec), true);
  assert.equal(spec.hat.style, "mask");
  assert.equal(spec.top.style, "bodysuit");

  const img = syntheticFigure({
    bg: [16, 16, 20],
    head: [190, 30, 36],
    torso: [190, 30, 36],
    accent: [240, 240, 248],
    glow: [240, 245, 255],
    legs: [24, 62, 150],
  });
  const refined = refineSpecColorsFromImage(spec, img);
  assert.equal(refined.top.style, "bodysuit");
  assert.equal(refined.hat.style, "mask");
  assert.equal(hasPixelArt(refined), true);

  for (const slim of [false, true]) {
    const s = { ...refined, slim };
    const { pixels, rep } = render(s, false);
    assert.equal(rep.stray, 0, `slim=${slim} stray`);
    assert.equal(rep.partial, 0, `slim=${slim} partial`);
    assert.equal(rep.baseHole, 0, `slim=${slim} baseHole`);
    const P = parts(slim);
    assert.equal(unusedTransparency(pixels, mask(P)).opaqueUnused, 0, `slim=${slim} opaqueUnused`);
    const [hx, hy] = rect(P.head, "front");
    const eye = ((hy + 3) * 64 + (hx + 1)) * 4;
    assert.ok(pixels[eye]! >= 235 && pixels[eye + 1]! >= 235 && pixels[eye + 2]! >= 235, "white eye preserved");
    const [lx, ly] = rect(P.rLeg, "right");
    const legPx = ((ly + 1) * 64 + (lx + 1)) * 4;
    assert.ok(pixels[legPx + 2]! > pixels[legPx]!, "wrapped leg side stays blue");
  }
});

test("classic caped bodysuit keeps blue thighs, red boots, bare hands, yellow emblem, and back cape", () => {
  const spec = sanitize({
    slim: false,
    shade: "rich",
    skin: "#e3b38c",
    hair: { style: "short", color: "#191c26" },
    eyes: { style: "normal", color: "#2b6cb0" },
    mouth: "flat",
    hat: { style: "none", color: "#000000", color2: "#000000" },
    top: {
      style: "bodysuit",
      color: "#1b5eb8",
      accent: "#c82328",
      detail: "emblem",
      emblem: "shield",
      extra: "#f2c429",
      cape: "#be1e28",
      gloves: false,
    },
    bottom: { style: "shorts", color: "#c82328", accent: "#ebc034" },
    shoes: { style: "boot", color: "#c82328" },
  });
  assert.equal(spec.top.cape, "#be1e28");
  assert.equal(spec.top.gloves, false);

  const { pixels, rep } = render(spec, false);
  assert.equal(rep.stray, 0);
  assert.equal(rep.partial, 0);
  assert.equal(rep.baseHole, 0);
  const P = parts(false);

  // Arms stay blue (not polluted red) and hands stay skin-toned.
  const [ax, ay] = rect(P.rArm, "front");
  const sleeveMid = ((ay + 4) * 64 + (ax + 1)) * 4;
  assert.ok(pixels[sleeveMid + 2]! > pixels[sleeveMid]!, "mid arm sleeve must stay blue");
  const handPx = ((ay + 10) * 64 + (ax + 1)) * 4;
  assert.ok(pixels[handPx]! > pixels[handPx + 2]! + 30, "hand must be skin-toned when gloves=false");

  // Legs: blue thighs (not red!) and red boots.
  const [lx, ly] = rect(P.rLeg, "front");
  const thighPx = ((ly + 3) * 64 + (lx + 1)) * 4;
  assert.ok(pixels[thighPx + 2]! > pixels[thighPx]!, "thighs must stay blue suit color");
  const bootPx = ((ly + 10) * 64 + (lx + 1)) * 4;
  assert.ok(pixels[bootPx]! > pixels[bootPx + 2]! + 50, "boots must be red from shoes.color");

  // Chest shield contains actual bright yellow (not clamped to black).
  const [bx, by] = rect(P.body, "front");
  let yellowHits = 0;
  for (let y = 2; y <= 7; y++) {
    for (let x = 0; x < 8; x++) {
      const o = ((by + y) * 64 + (bx + x)) * 4;
      if (pixels[o]! > 180 && pixels[o + 1]! > 150 && pixels[o + 2]! < 120) yellowHits++;
    }
  }
  assert.ok(yellowHits >= 6, `expected bright yellow emblem pixels, got ${yellowHits}`);

  // Back cape covers body.back and bodyO.back in red.
  const [bkx, bky] = rect(P.body, "back");
  const [bokx, boky] = rect(P.bodyO, "back");
  let backCapeRed = 0;
  let overlayCapeRed = 0;
  for (let y = 0; y < 12; y++) {
    for (let x = 0; x < 8; x++) {
      const o = ((bky + y) * 64 + (bkx + x)) * 4;
      if (pixels[o]! > pixels[o + 2]! + 40) backCapeRed++;
      const oo = ((boky + y) * 64 + (bokx + x)) * 4;
      if (pixels[oo + 3] === 255 && pixels[oo]! > pixels[oo + 2]! + 40) overlayCapeRed++;
    }
  }
  assert.ok(backCapeRed >= 85, `expected full red cape on body.back, got ${backCapeRed}`);
  assert.ok(overlayCapeRed >= 85, `expected raised red cape on bodyO.back, got ${overlayCapeRed}`);

  // Short hair prompts + schema mention cape/gloves separation.
  const imgPrompt = buildImagePrompt("classic hero with red cape");
  const txtPrompt = buildPrompt("超人 红色披风");
  assert.match(imgPrompt, /top\.cape/);
  assert.match(imgPrompt, /top\.gloves/);
  assert.match(txtPrompt, /top\.cape/);
  assert.match(txtPrompt, /top\.gloves/);
});

test("pleated skirt fills base layer under skirt (no walking skin gaps) and keeps upper bodyO intact", () => {
  const spec = sanitize({
    slim: true,
    shade: "rich",
    skin: "#c9976f",
    hair: { style: "bob", color: "#1d2830" },
    eyes: { style: "round", color: "#1d2228" },
    mouth: "smile",
    top: { style: "hoodie", color: "#7f9994", accent: "#d9e0df", detail: "plain", extra: "#7f9994" },
    bottom: { style: "skirt", color: "#3d6b47", accent: "#3d6b47" },
    socks: { style: "ankle", color: "#dfe4e6", stripe: "#c4cbce" },
    shoes: { style: "loafer", color: "#684836" },
  });
  assert.equal(spec.slim, true);
  assert.equal(spec.bottom.style, "skirt");
  const { pixels, rep } = render(spec, false);
  assert.equal(rep.stray, 0);
  assert.equal(rep.partial, 0);
  assert.equal(rep.baseHole, 0);

  const P = parts(true);
  // Base layer of upper thighs (y=0..1) must be green miniskirt fabric (g > r), NOT bare skin (r > g); y=2 exposes bare thigh!
  for (const leg of ["rLeg", "lLeg"] as const) {
    for (const face of ["front", "back", "left", "right"] as const) {
      const [lx, ly] = rect(P[leg], face);
      for (let y = 0; y < 2; y++) {
        for (let x = 0; x < 4; x++) {
          const o = ((ly + y) * 64 + (lx + x)) * 4;
          assert.ok(pixels[o + 1]! > pixels[o]!, `${leg}.${face} (${x},${y}) base under skirt must be skirt green, got rgb(${pixels[o]},${pixels[o + 1]},${pixels[o + 2]})`);
        }
      }
      if (face === "front") {
        const thighO = ((ly + 2) * 64 + (lx + 1)) * 4;
        assert.ok(pixels[thighO]! > pixels[thighO + 1]!, `${leg}.front y=2 must expose bare thigh under short miniskirt`);
      }
    }
    // Top cap of each leg must be dark skirt fabric, never bare skin.
    const [tx, ty] = rect(P[leg], "top");
    const to = (ty * 64 + tx) * 4;
    assert.ok(pixels[to + 1]! >= pixels[to]!, `${leg}.top must be skirt shadow, not skin`);
  }

  // Body bottom cap must be skirt shadow.
  const [bbx, bby] = rect(P.body, "bottom");
  const bbo = (bby * 64 + bbx) * 4;
  assert.ok(pixels[bbo + 1]! >= pixels[bbo]!, "body.bottom must be skirt shadow");

  // bodyO upper rows (hoodie strings on y=1..5) must stay preserved when skirt paints y=9..11!
  const [box, boy] = rect(P.bodyO, "front");
  let upperBodyO = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      if (pixels[((boy + y) * 64 + (box + x)) * 4 + 3] === 255) upperBodyO++;
    }
  }
  assert.ok(upperBodyO > 0, "bodyO upper hoodie details must not be wiped by skirt");
});

test("longskirt renders waist-to-ankle draped fabric cleanly with zero holes", () => {
  const spec = sanitize({
    slim: true,
    shade: "rich",
    skin: "#f1c7a5",
    hair: { style: "long", color: "#3d2b1f" },
    eyes: { style: "anime", color: "#4e7ab5" },
    mouth: "smile",
    top: { style: "tshirt", color: "#e8ecf2", accent: "#c8a96e", detail: "plain", extra: "#c8a96e" },
    bottom: { style: "longskirt", color: "#314b7a", accent: "#e8c547" },
    socks: { style: "knee", color: "#ffffff", stripe: "#c8a96e" },
    shoes: { style: "loafer", color: "#4a3022" },
  });
  assert.equal(spec.bottom.style, "longskirt");
  const { pixels, rep } = render(spec, false);
  assert.equal(rep.stray, 0);
  assert.equal(rep.partial, 0);
  assert.equal(rep.baseHole, 0);

  const P = parts(true);
  // Check leg base y=0..8 stays blue skirt fabric (b > r) and y=9 shows gold trim, no white sock bleed.
  const [lx, ly] = rect(P.rLeg, "front");
  for (let y = 0; y < 9; y++) {
    const o = ((ly + y) * 64 + (lx + 1)) * 4;
    assert.ok(pixels[o + 2]! > pixels[o]!, `rLeg.front y=${y} must be blue longskirt`);
  }
  const hemO = ((ly + 9) * 64 + (lx + 1)) * 4;
  assert.ok(pixels[hemO]! > 150 && pixels[hemO + 1]! > 120, `rLeg.front y=9 hem trim expected gold, got rgb(${pixels[hemO]},${pixels[hemO + 1]},${pixels[hemO + 2]})`);

  // Prompts mention longskirt.
  assert.match(buildImagePrompt("long blue skirt"), /longskirt/);
  assert.match(buildPrompt("蓝色长裙"), /longskirt/);
});

test("hairAcc renders crisp locked ornaments on headO across styles and respects helmet/mask guard", () => {
  // Marcy-style green hair clip on wearer's left (viewer's right, front x=5..7).
  const marcy = sanitize({
    slim: true,
    hair: { style: "bob", color: "#1d2830" },
    hat: { style: "none", color: "#1d2830", color2: "#ffffff" },
    hairAcc: { style: "clip", color: "#62cc44", side: "left" },
  });
  assert.deepEqual(marcy.hairAcc, { style: "clip", color: "#62cc44", side: "left" });
  const { pixels, rep } = render(marcy, false);
  assert.equal(rep.stray, 0);
  assert.equal(rep.partial, 0);
  assert.equal(rep.baseHole, 0);

  const P = parts(true);
  const [hx, hy] = rect(P.headO, "front");
  const clipPx = ((hy + 1) * 64 + (hx + 6)) * 4;
  assert.equal(pixels[clipPx + 3], 255, "clip pixel on headO.front (6,1) must be opaque");
  assert.ok(pixels[clipPx + 1]! > pixels[clipPx]! + 40, `expected bright green clip at (6,1), got rgb(${pixels[clipPx]},${pixels[clipPx + 1]},${pixels[clipPx + 2]})`);
  // Side wrap pixel on headO.left (0,1).
  const [hlx, hly] = rect(P.headO, "left");
  const wrapPx = ((hly + 1) * 64 + hlx) * 4;
  assert.equal(pixels[wrapPx + 3], 255, "clip side wrap on headO.left (0,1) must be opaque");
  assert.ok(pixels[wrapPx + 1]! > pixels[wrapPx]! + 40, "clip side wrap must stay green");

  // Helmet / mask must NOT draw a hair clip on top.
  const masked = sanitize({
    hat: { style: "helmet", color: "#aa2222", color2: "#e8c547" },
    hairAcc: { style: "clip", color: "#62cc44", side: "left" },
  });
  const mRes = render(masked, false);
  assert.equal(mRes.rep.stray, 0);
  const mClip = ((hy + 1) * 64 + (hx + 6)) * 4;
  assert.ok(!(mRes.pixels[mClip + 3] === 255 && mRes.pixels[mClip + 1]! > mRes.pixels[mClip]! + 60), "helmet must suppress hair clip");

  // All hairAcc styles render cleanly with zero stray/partial/holes.
  for (const style of ["clip", "bow", "flower", "headband", "ears", "star"] as const) {
    for (const side of ["left", "right", "both"] as const) {
      const s = sanitize({ hairAcc: { style, color: "#ff5a8a", side } });
      const r = render(s, false);
      assert.equal(r.rep.stray, 0, `${style}/${side} stray`);
      assert.equal(r.rep.partial, 0, `${style}/${side} partial`);
      assert.equal(r.rep.baseHole, 0, `${style}/${side} baseHole`);
    }
  }

  // "none" omits hairAcc cleanly.
  assert.equal(sanitize({ hairAcc: { style: "none", color: "#62cc44" } }).hairAcc, undefined);

  // Prompts mention hairAcc.
  assert.match(buildImagePrompt("girl with green hair clip"), /hairAcc/);
  assert.match(buildPrompt("绿色发卡少女"), /hairAcc/);
});

test("wide cartoon eyes and 2x2 left-chest badge render cleanly on hoodie and preserve colors", () => {
  const spec = sanitize({
    slim: true,
    shade: "rich",
    skin: "#c9976f",
    hair: { style: "bob", color: "#1d2830" },
    eyes: { style: "wide", color: "#1a1c24" },
    mouth: "smile",
    hat: { style: "none", color: "#1d2830", color2: "#ffffff" },
    hairAcc: { style: "clip", color: "#62cc44", side: "left" },
    top: {
      style: "hoodie",
      color: "#7f9994",
      accent: "#9eb3ae",
      detail: "emblem",
      emblem: "badge",
      extra: "#f2c94c",
      badgeColors: ["#f2c94c", "#e05a6d", "#5cb874", "#8e62b5"],
    },
    bottom: { style: "skirt", color: "#3d6b47", accent: "#3d6b47" },
    socks: { style: "ankle", color: "#dfe4e6", stripe: "#c4cbce" },
    shoes: { style: "loafer", color: "#684836" },
  });
  assert.equal(spec.eyes.style, "wide");
  assert.equal(spec.top.emblem, "badge");
  assert.deepEqual(spec.top.badgeColors, ["#f2c94c", "#e05a6d", "#5cb874", "#8e62b5"]);

  const { pixels, rep } = render(spec, false);
  assert.equal(rep.stray, 0);
  assert.equal(rep.partial, 0);
  assert.equal(rep.baseHole, 0);

  const P = parts(true);
  // Wide eyes: outer columns (1,4) and (6,4) bright white sclera; inner (2,4) and (5,4) dark pupil.
  const [hx, hy] = rect(P.head, "front");
  const sclL = ((hy + 4) * 64 + (hx + 1)) * 4;
  const pupL = ((hy + 4) * 64 + (hx + 2)) * 4;
  assert.ok(pixels[sclL]! > 220 && pixels[sclL + 1]! > 220 && pixels[sclL + 2]! > 220, "wide eye sclera must be bright white");
  assert.ok(pixels[pupL]! < 60 && pixels[pupL + 1]! < 60 && pixels[pupL + 2]! < 60, "wide eye pupil must be dark");

  // 2x2 badge on wearer's left chest (body.front x=5..6, y=3..4): distinct 4 quadrants preserved!
  const [bx, by] = rect(P.body, "front");
  const tl = ((by + 3) * 64 + (bx + 5)) * 4;
  const tr = ((by + 3) * 64 + (bx + 6)) * 4;
  const bl = ((by + 4) * 64 + (bx + 5)) * 4;
  const br = ((by + 4) * 64 + (bx + 6)) * 4;
  assert.ok(pixels[tl]! > 200 && pixels[tl + 1]! > 170 && pixels[tl + 2]! < 110, "badge TL must be gold");
  assert.ok(pixels[tr]! > 190 && pixels[tr + 1]! < 120, "badge TR must be rose/red");
  assert.ok(pixels[bl + 1]! > 150 && pixels[bl]! < 120, "badge BL must be green");
  assert.ok(pixels[br + 2]! > 140 && pixels[br]! > 110 && pixels[br + 1]! < 130, "badge BR must be purple");

  // Prompts mention wide eyes and 2x2 badge.
  assert.match(buildImagePrompt("cartoon character with school crest and big white eyes"), /badge/);
  assert.match(buildImagePrompt("cartoon character with school crest and big white eyes"), /wide/);
  assert.match(buildPrompt("大白眼 校徽 卫衣"), /badge/);
  assert.match(buildPrompt("大白眼 校徽 卫衣"), /wide/);
});

test("side-swept bangs, layered camisole overtop, fingerless gloves, and 3D overlays render cleanly", () => {
  const spec = sanitize({
    slim: true,
    shade: "rich",
    skin: "#d8eef2",
    hair: { style: "long", color: "#485178", bangs: "left" },
    eyes: { style: "wide", color: "#2d3556" },
    mouth: "smile",
    top: {
      style: "tshirt",
      color: "#f2a6c9",
      accent: "#f2a6c9",
      detail: "emblem",
      emblem: "heart",
      extra: "#f5c542",
      overtop: { style: "camisole", color: "#32a4d8", trim: "#f5c542" },
    },
    bottom: { style: "shorts", color: "#f5c542", accent: "#2d3247" },
    shoes: { style: "boot", color: "#4a382b" },
    gloves: { style: "fingerless", color: "#80d62e", cuff: "#66b81e" },
  });
  assert.equal(spec.hair.bangs, "left");
  assert.equal(spec.top.overtop?.style, "camisole");
  assert.equal(spec.gloves?.style, "fingerless");

  const { pixels, rep } = render(spec, false);
  assert.equal(rep.stray, 0);
  assert.equal(rep.partial, 0);
  assert.equal(rep.baseHole, 0);

  const P = parts(true);
  // Left bangs cover viewer's RIGHT eye (headO.front x=5, y=4 opaque dark hair).
  const [hx, hy] = rect(P.headO, "front");
  const bangPx = ((hy + 4) * 64 + (hx + 5)) * 4;
  assert.equal(pixels[bangPx + 3], 255, "side bangs must cover viewer's right eye on headO");
  assert.ok(pixels[bangPx + 2]! > pixels[bangPx]!, "side bangs must be blue-purple hair color");

  // Draping lock extends onto bodyO.front shoulder (x=7, y=1).
  const [box, boy] = rect(P.bodyO, "front");
  const lockPx = ((boy + 1) * 64 + (box + 7)) * 4;
  assert.equal(pixels[lockPx + 3], 255, "draping hair lock must connect onto bodyO.front");

  // Layered camisole raises blue onto bodyO.front (x=0, y=5) while keeping pink tee midriff at body.front y=8!
  const [bx, by] = rect(P.body, "front");
  const camiPx = ((boy + 5) * 64 + (box + 0)) * 4;
  assert.equal(pixels[camiPx + 3], 255, "camisole overlay must be opaque on bodyO");
  assert.ok(pixels[camiPx + 2]! > pixels[camiPx]! + 40, "camisole must stay sky blue");
  const midriffPx = ((by + 8) * 64 + (bx + 4)) * 4;
  assert.ok(pixels[midriffPx]! > pixels[midriffPx + 1]! + 30, "inner pink tee midriff must remain visible at y=8");

  // Raised yellow heart centered on camisole (bodyO.front x=2, y=5).
  const heartPx = ((boy + 5) * 64 + (box + 2)) * 4;
  assert.ok(pixels[heartPx]! > 200 && pixels[heartPx + 1]! > 160 && pixels[heartPx + 2]! < 100, "heart emblem must paint yellow on camisole overlay");

  // Standalone fingerless green gloves raised on rArmO (y=9) with bare cool-skin fingers at rArm y=11!
  const [aox, aoy] = rect(P.rArmO, "front");
  const [ax, ay] = rect(P.rArm, "front");
  const glovePx = ((aoy + 9) * 64 + (aox + 1)) * 4;
  assert.equal(pixels[glovePx + 3], 255, "glove must be raised on rArmO");
  assert.ok(pixels[glovePx + 1]! > pixels[glovePx]! + 40, "glove must be green");
  const fingerPx = ((ay + 11) * 64 + (ax + 1)) * 4;
  assert.ok(pixels[fingerPx + 2]! > pixels[fingerPx + 1]!, "fingerless glove must leave cool skin fingers visible at y=11");

  // Cool pale skin stays luminous (NOT darkened into muddy brown-grey!).
  const [hbx, hby] = rect(P.head, "front");
  const cheekPx = ((hby + 6) * 64 + (hbx + 2)) * 4;
  assert.ok(pixels[cheekPx + 2]! >= pixels[cheekPx]! - 5 && pixels[cheekPx + 1]! > 170, `cool pale skin must stay clean & luminous, got rgb(${pixels[cheekPx]},${pixels[cheekPx + 1]},${pixels[cheekPx + 2]})`);

  // Raised 3D belt on bodyO.front y=9 and raised boot on rLegO.front y=10.
  assert.equal(pixels[((boy + 9) * 64 + (box + 1)) * 4 + 3], 255, "belt must be raised on bodyO");
  const [lox, loy] = rect(P.rLegO, "front");
  assert.equal(pixels[((loy + 10) * 64 + (lox + 1)) * 4 + 3], 255, "boot must be raised on rLegO");

  // Prompts mention bangs, overtop, and gloves.
  assert.match(buildImagePrompt("girl with bangs, camisole over shirt, green fingerless gloves"), /bangs/);
  assert.match(buildImagePrompt("girl with bangs, camisole over shirt, green fingerless gloves"), /overtop/);
  assert.match(buildImagePrompt("girl with bangs, camisole overtop, green fingerless gloves"), /gloves/);
  assert.match(buildPrompt("斜刘海 叠穿吊带 绿色半指手套"), /overtop/);
});

test("themed style outfit overlay matches bundled showcase PNGs and re-tints bare hands to user skin", async () => {
  const { readFileSync } = await import("node:fs");
  const { decodePng } = await import("../worker/image-codec.ts");
  const { applyStyleOutfitOverlay } = await import("../shared/param-skin/style-outfit.ts");
  const { enforceSheet, mask } = await import("../shared/param-skin/index.ts");

  const userSpec = sanitize({
    slim: true,
    skin: "#d8eef2", // cool pale skin to verify hand re-tinting clearly
    hair: { style: "bob", color: "#1d2830" },
    eyes: { style: "wide", color: "#1a1c24" },
    mouth: "smile",
  });
  const baseRender = render(userSpec, false);

  for (const style of ["halloween", "christmas", "movie", "dungeons"] as const) {
    const stylePng = new Uint8Array(readFileSync(`public/assets/skins/styles/${style}.png`));
    const styleImg = decodePng(stylePng);
    const out = applyStyleOutfitOverlay(baseRender.pixels, styleImg.data, style, true, userSpec.skin);
    const P = parts(true);
    const rep = enforceSheet(out, P, mask(P), userSpec.skin);
    assert.equal(rep.stray, 0, `${style} stray`);
    assert.equal(rep.partial, 0, `${style} partial`);
    assert.equal(rep.baseHole, 0, `${style} baseHole`);

    // User's own face (head.front (3,5)) must stay untouched (cool pale blue-white, NOT teen tan!).
    const [hx, hy] = rect(P.head, "front");
    const facePx = ((hy + 5) * 64 + (hx + 3)) * 4;
    assert.ok(out[facePx + 2]! >= out[facePx]!, `${style} must preserve user's own cool face skin`);

    // User's bare hands (rArm.front y=11) must be re-tinted to cool pale skin (NOT left teen peach!).
    const [ax, ay] = rect(P.rArm, "front");
    const handPx = ((ay + 11) * 64 + (ax + 1)) * 4;
    assert.ok(out[handPx + 2]! >= out[handPx]! - 10, `${style} hand must re-tint to cool user skin, got rgb(${out[handPx]},${out[handPx + 1]},${out[handPx + 2]})`);

    // Torso center (body.front (4,5)) must match the showcase style PNG pixel-for-pixel!
    const [bx, by] = rect(P.body, "front");
    const sIdx = ((by + 5) * 64 + (bx + 4)) * 4;
    assert.equal(out[sIdx], styleImg.data[sIdx], `${style} torso R mismatch`);
    assert.equal(out[sIdx + 1], styleImg.data[sIdx + 1], `${style} torso G mismatch`);
    assert.equal(out[sIdx + 2], styleImg.data[sIdx + 2], `${style} torso B mismatch`);

    if (style === "halloween") {
      // Pumpkin crown on headO.front (1,0) must be copied from showcase (orange, r > b + 50).
      const [hox, hoy] = rect(P.headO, "front");
      const crownPx = (hoy * 64 + (hox + 1)) * 4;
      assert.equal(out[crownPx + 3], 255, "halloween crown must be opaque");
      assert.ok(out[crownPx]! > out[crownPx + 2]! + 50, "halloween crown must stay orange");
    }
  }
});

test("single sleeveless photo top leaves arms bare and only draws explicit belts", () => {
  for (const slim of [true, false]) {
    const spec = sanitize({ slim, skin: "#834e33", photo: { sleeves: "sleeveless", waist: "loose" },
      top: { style: "jacket", detail: "plain", color: "#ffffff", overtop: { style: "vest", color: "#ffbb00" } },
      bottom: { style: "jeans" } });
    assert.equal(spec.top.style, "tshirt");
    assert.equal(spec.top.color, "#ffbb00");
    assert.equal(spec.top.overtop, undefined);
    const { pixels } = render(spec);
    const index = (x: number, y: number) => (64 * y + x) * 4;
    for (const [x,y] of [[44,21],[36,53]]) {
      const i = index(x,y);
      assert.ok(pixels[i]! > pixels[i+1]! && pixels[i+1]! > pixels[i+2]!);
    }
    assert.equal(pixels[index(23,45)+3], 0);
    const belted = render(sanitize({ ...spec, photo: { ...spec.photo, waist: "belt" } }));
    assert.equal(belted.pixels[index(23,45)+3], 255);
  }
});

test("legacy single-character photo patch flags are stripped and hotpants keeps top row 9 intact", () => {
  const spec = sanitize({
    slim: true,
    skin: "#f5e4e0",
    hair: { style: "long", color: "#eef4ff" },
    eyes: { style: "anime", color: "#3f78ff" },
    hat: { style: "minihat", color: "#1d2f7a", color2: "#d6b45c" },
    top: { style: "jacket", color: "#1c3c94", accent: "#eef4ff", detail: "plain", extra: "#d6b45c" },
    bottom: { style: "hotpants", color: "#111834", accent: "#111834" },
    shoes: { style: "loafer", color: "#1a2248" },
    photo: {
      waist: "plain",
      sleeves: "long",
      robe: true,
      trim: "#e8b444",
      frontLocks: true,
      foreheadBand: true,
      feather: "#ffffff",
    },
  });
  // Legacy single-character flags must be stripped so they can never leak onto other characters.
  assert.equal("robe" in (spec.photo ?? {}), false);
  assert.equal("trim" in (spec.photo ?? {}), false);
  assert.equal("frontLocks" in (spec.photo ?? {}), false);
  assert.equal("foreheadBand" in (spec.photo ?? {}), false);
  assert.equal("feather" in (spec.photo ?? {}), false);

  const { pixels, rep } = render(spec, false);
  assert.equal(rep.stray, 0);
  assert.equal(rep.baseHole, 0);
  const P = parts(true);
  // No leaked robe overlay spiral on rLegO.front y=7..9 and no leaked chest hair locks on bodyO.front (1,4).
  const [rox, roy] = rect(P.rLegO, "front");
  assert.equal(pixels[((roy + 7) * 64 + rox) * 4 + 3], 0, "rLegO front must not get leaked robe embroidery");
  const [box, boy] = rect(P.bodyO, "front");
  const chestPx = ((boy + 4) * 64 + (box + 1)) * 4;
  // Must stay jacket blue (never leaked bright silver hair locks #eef4ff!).
  assert.ok(pixels[chestPx]! < 100 && pixels[chestPx + 2]! > pixels[chestPx]!, "bodyO front must not get leaked silver chest hair locks");
  // With photo present + hotpants, body.front row 9 stays jacket blue (not overwritten to dark shorts!).
  const [bx, by] = rect(P.body, "front");
  const row9Px = ((by + 9) * 64 + bx) * 4;
  assert.ok(pixels[row9Px + 2]! > 80, `hotpants photo must keep jacket at body.front y=9, got rgb(${pixels[row9Px]},${pixels[row9Px + 1]},${pixels[row9Px + 2]})`);
  // Image prompt must no longer advertise the removed single-character flags.
  const imgPrompt = buildImagePrompt("");
  assert.doesNotMatch(imgPrompt, /photo\.robe|frontLocks|foreheadBand|photo\.feather/);
});

test("V2.1 hue-shifted ramps, anime eyes, multi-layer hair specular, and compact prompt", async () => {
  const { makeRamp, rgb } = await import("../shared/param-skin/index.ts");

  // Silver-white hair shadows shift toward cool periwinkle-indigo (b > r), never dull grey.
  const silverRamp = makeRamp("#d8e0f5");
  const deepRgb = rgb(silverRamp.deep);
  assert.ok(deepRgb[2] > deepRgb[0] + 10, `expected indigo-shifted shadow for silver hair, got ${silverRamp.deep}`);

  // Dark hair still generates distinct lifted specular highlights.
  const blackRamp = makeRamp("#161822");
  const specRgb = rgb(blackRamp.spec);
  assert.ok(specRgb[2] > 70 && specRgb[2] > specRgb[0], `expected cool lifted highlight for dark hair, got ${blackRamp.spec}`);

  // High-craft anime character (silver-blue hair + dark indigo gown + anime eyes + blush).
  const spec = sanitize({
    slim: true,
    shade: "rich",
    skin: "#fce2d8",
    hair: { style: "long", color: "#c8d4f4" },
    eyes: { style: "anime", color: "#4e5d94" },
    mouth: "none",
    blush: true,
    top: { style: "jacket", color: "#2d2858", accent: "#a8b4e8", detail: "plain", extra: "#e8ecf8" },
    bottom: { style: "longskirt", color: "#2d2858", accent: "#a8b4e8" },
    gloves: { style: "full", color: "#2a2352", cuff: "#b4c0ec" },
    shoes: { style: "boot", color: "#221d40" },
  });
  const { pixels, rep } = render(spec, false);
  assert.equal(rep.stray, 0);
  assert.equal(rep.partial, 0);
  assert.equal(rep.baseHole, 0);
  const P = parts(true);
  // Crisp white catchlight at outer top anime eye (1,4) and deep upper iris at (2,4).
  const [hx, hy] = rect(P.head, "front");
  const catchPx = ((hy + 4) * 64 + (hx + 1)) * 4;
  const irisTopPx = ((hy + 4) * 64 + (hx + 2)) * 4;
  assert.ok(pixels[catchPx]! > 235 && pixels[catchPx + 2]! > 240, "anime outer catchlight must stay bright");
  assert.ok(pixels[irisTopPx]! < 90 && pixels[irisTopPx + 2]! > pixels[irisTopPx]!, "anime upper iris must be deep indigo-tinted");
  // Hair overlay should exhibit multi-tone strand variation (at least 4 distinct colors on headO.back).
  const [hbx, hby] = rect(P.headO, "back");
  const hairColors = new Set<number>();
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const o = ((hby + y) * 64 + (hbx + x)) * 4;
      if (pixels[o + 3] === 255) hairColors.add((pixels[o]! << 16) | (pixels[o + 1]! << 8) | pixels[o + 2]!);
    }
  }
  assert.ok(hairColors.size >= 5, `expected rich multi-tone hair strands, got ${hairColors.size} colors`);

  // Compact trimmed prompts keep input tokens lean while preserving lightweight V2 protocol.
  const imgPrompt = buildImagePrompt("");
  assert.ok(imgPrompt.length < 4800, `expected trimmed image prompt < 4800 chars, got ${imgPrompt.length}`);
  assert.match(imgPrompt, /inner chest shirt/i);
  assert.match(imgPrompt, /sash/i);
  assert.match(imgPrompt, /minihat/);
  assert.match(imgPrompt, /hotpants/);
  assert.match(imgPrompt, /Lightweight mode/i);
  assert.match(imgPrompt, /\/"-joined/);
});

test("V2.2 minihat preserves forehead bangs, hotpants exposes thighs, and pale silver hair avoids royal-blue edges", () => {
  const spec = sanitize({
    slim: true,
    shade: "rich",
    skin: "#f5e4e0",
    hair: { style: "bob", color: "#eef4ff" },
    eyes: { style: "anime", color: "#3f78ff" },
    mouth: "smile",
    blush: true,
    hat: { style: "minihat", color: "#1d2f7a", color2: "#d6b45c" },
    hairAcc: { style: "bow", color: "#2f66d8", side: "left" },
    top: { style: "jacket", color: "#18245c", accent: "#2a4bb5", detail: "plain", extra: "#d6b45c", cape: "#1b2c72" },
    bottom: { style: "hotpants", color: "#111834", accent: "#111834" },
    socks: { style: "ankle", color: "#eaf0ff", stripe: "#4a84e8" },
    shoes: { style: "loafer", color: "#1a2248" },
    gloves: { style: "full", color: "#f0f4ff", cuff: "#d6b45c" },
    design: {
      palette: { B: "#2864d8", G: "#d6b45c", C: "#68c8ff", D: "#0e1226" },
      patches: [
        { part: "bodyO", face: "front", x: 2, y: 1, rows: [".BB.", "B..B", ".G.G", ".G.G"] },
        { part: "bodyO", face: "front", x: 1, y: 7, rows: ["BC.B", ".BB."] },
        { part: "rLegO", face: "front", x: 0, y: 3, rows: ["DDGD"] },
      ],
    },
  });
  assert.equal(spec.hat.style, "minihat");
  assert.equal(spec.bottom.style, "hotpants");
  const { pixels, rep } = render(spec, false);
  assert.equal(rep.stray, 0);
  assert.equal(rep.partial, 0);
  assert.equal(rep.baseHole, 0);

  const P = parts(true);
  // Left half of forehead bangs (headO.front x=1, y=0) must remain bright silver hair (not covered by dark blue hat!).
  const [hox, hoy] = rect(P.headO, "front");
  const bangPx = (hoy * 64 + (hox + 1)) * 4;
  assert.ok(pixels[bangPx]! > 200 && pixels[bangPx + 1]! > 205, `minihat must keep left forehead bangs silver, got rgb(${pixels[bangPx]},${pixels[bangPx + 1]},${pixels[bangPx + 2]})`);
  // Right upper corner (headO.front x=6, y=0) shows the dark-blue minihat!
  const hatPx = (hoy * 64 + (hox + 6)) * 4;
  assert.ok(pixels[hatPx + 2]! > pixels[hatPx]! + 40 && pixels[hatPx]! < 90, "minihat must paint dark blue on viewer-right crown");
  // Outer face-framing silver hair lock (headO.front x=7, y=5) must stay soft silver-lavender (R > 115), NOT electric dark blue!
  const sideLockPx = ((hoy + 5) * 64 + (hox + 7)) * 4;
  assert.ok(pixels[sideLockPx]! > 115 && pixels[sideLockPx + 1]! > 125, `pale hair side-lock must stay luminous silver-lavender, got rgb(${pixels[sideLockPx]},${pixels[sideLockPx + 1]},${pixels[sideLockPx + 2]})`);
  // Hotpants is ultra-short (leg y=0 only): bare thigh skin starts immediately at rLeg.front y=1 (and y=3)!
  const [lx, ly] = rect(P.rLeg, "front");
  const upperThighPx = ((ly + 1) * 64 + (lx + 1)) * 4;
  assert.ok(pixels[upperThighPx]! > 175 && pixels[upperThighPx]! > pixels[upperThighPx + 2]!, `hotpants must expose bare thigh right at y=1, got rgb(${pixels[upperThighPx]},${pixels[upperThighPx + 1]},${pixels[upperThighPx + 2]})`);
  const thighPx = ((ly + 3) * 64 + (lx + 1)) * 4;
  assert.ok(pixels[thighPx]! > 180 && pixels[thighPx]! > pixels[thighPx + 2]!, `hotpants must expose bare thigh at y=3, got rgb(${pixels[thighPx]},${pixels[thighPx + 1]},${pixels[thighPx + 2]})`);
  // Upper hotpants at rLeg.front (1, 0) stays dark navy.
  const shortPx = (ly * 64 + (lx + 1)) * 4;
  assert.ok(pixels[shortPx]! < 60 && pixels[shortPx + 2]! > pixels[shortPx]!, "hotpants upper hip y=0 must be dark shorts");
});

test("open-face hard hat helmet preserves bare face while armored helmet keeps full-face faceplate", () => {
  // Builderman-style yellow construction hard hat on a casual jacket + smiling face must NOT turn into a black Iron Man faceplate!
  const hardhat = sanitize({
    slim: false,
    skin: "#f2c69c",
    hair: { style: "none", color: "#222222" },
    eyes: { style: "normal", color: "#1c1c22" },
    mouth: "smile",
    hat: { style: "helmet", color: "#f2c810", color2: "#1c1c20" },
    top: { style: "hoodie", color: "#4a4b50", accent: "#c82020", detail: "zipper" },
    bottom: { style: "jeans", color: "#20508c", accent: "#1c1c20" },
    shoes: { style: "sneaker", color: "#f2f4f8" },
  });
  const { pixels, rep } = render(hardhat, false);
  assert.equal(rep.stray, 0);
  assert.equal(rep.partial, 0);
  assert.equal(rep.baseHole, 0);

  const P = parts(false);
  const [hx, hy] = rect(P.head, "front");
  const [hox, hoy] = rect(P.headO, "front");
  // Face cheek at head.front (3, 5) stays warm peach skin (NOT black faceplate!)
  const cheekPx = ((hy + 5) * 64 + (hx + 3)) * 4;
  assert.ok(pixels[cheekPx]! > 190 && pixels[cheekPx]! > pixels[cheekPx + 2]! + 30, `open-face hard hat must keep bare peach face, got rgb(${pixels[cheekPx]},${pixels[cheekPx + 1]},${pixels[cheekPx + 2]})`);
  // Overlay at headO.front (3, 5) stays transparent so face is unobstructed!
  const faceOverlayPx = ((hoy + 5) * 64 + (hox + 3)) * 4;
  assert.equal(pixels[faceOverlayPx + 3], 0, "open-face hard hat must leave headO face rows y=3..7 transparent");
  // Hard hat dome at headO.front (1, 1) is vivid yellow, center ridge (3, 1) is bright sunlit yellow, and brim at y=2 is dark black!
  const domePx = ((hoy + 1) * 64 + (hox + 1)) * 4;
  assert.ok(pixels[domePx]! > 190 && pixels[domePx + 1]! > 150 && pixels[domePx]! > pixels[domePx + 2]! + 90, "hard hat dome at (1,1) must be vivid yellow");
  const ridgePx = ((hoy + 1) * 64 + (hox + 3)) * 4;
  assert.ok(pixels[ridgePx]! > 220 && pixels[ridgePx + 1]! > 190 && pixels[ridgePx]! > pixels[ridgePx + 2]! + 60, "hard hat center ridge at (3,1) must be sunlit yellow");
  const brimPx = ((hoy + 2) * 64 + (hox + 3)) * 4;
  assert.ok(pixels[brimPx + 3] === 255 && pixels[brimPx]! < 70, "hard hat brim at y=2 must be dark black");

  // Armored Iron Man helmet STILL paints full-face faceplate!
  const ironman = sanitize({
    slim: false,
    hair: { style: "none", color: "#222222" },
    eyes: { style: "normal", color: "#7ec8ff" },
    mouth: "none",
    hat: { style: "helmet", color: "#c62d2d", color2: "#e8c547" },
    top: { style: "armor", color: "#c62d2d", accent: "#e8c547", detail: "emblem", extra: "#7ec8ff" },
  });
  const im = render(ironman, false);
  const imFaceOverlayPx = ((hoy + 5) * 64 + (hox + 3)) * 4;
  assert.equal(im.pixels[imFaceOverlayPx + 3], 255, "armored helmet must still paint full-face faceplate on headO");
});

test("jacket and zipped hoodie render cohesive 3D front panels without floating hip blocks or red cuffs", () => {
  const openJacket = sanitize({
    slim: false,
    skin: "#f2c69c",
    top: { style: "jacket", color: "#4a4b50", accent: "#c82020", detail: "plain" },
    bottom: { style: "jeans", color: "#20508c", accent: "#1c1c20" },
    shoes: { style: "sneaker", color: "#f2f4f8" },
  });
  const oj = render(openJacket, false);
  assert.equal(oj.rep.stray, 0);
  assert.equal(oj.rep.baseHole, 0);
  const P = parts(false);
  const [box, boy] = rect(P.bodyO, "front");
  // Continuous 3D jacket panel covers outer x=0..2 seamlessly through y=0..11 (no skinny 1px rails and no y=9 gap!).
  const outerPanelPx = ((boy + 4) * 64 + (box + 0)) * 4;
  assert.equal(oj.pixels[outerPanelPx + 3], 255, "open jacket bodyO must cover outer column x=0 (not skinny 1px rails)");
  const waistContinuousPx = ((boy + 9) * 64 + (box + 0)) * 4;
  const hemContinuousPx = ((boy + 11) * 64 + (box + 0)) * 4;
  assert.equal(oj.pixels[waistContinuousPx + 3], 255, "open jacket bodyO must stay continuous through y=9");
  assert.equal(oj.pixels[hemContinuousPx + 3], 255, "open jacket bodyO must reach full torso hem at y=11");
  // Center x=3..4 stays transparent on bodyO so inner red shirt shows cleanly!
  const centerOpenPx = ((boy + 4) * 64 + (box + 3)) * 4;
  assert.equal(oj.pixels[centerOpenPx + 3], 0, "open jacket center x=3..4 must stay open on bodyO");
  // Outer jacket sides must be jacket grey (NOT red inner shirt color!)
  const [brx, bry] = rect(P.bodyO, "right");
  const sideShoulderPx = ((bry + 0) * 64 + (brx + 1)) * 4;
  assert.ok(oj.pixels[sideShoulderPx]! < 120, "open jacket side shoulder must stay jacket grey, not red inner shirt");

  // Zipped hoodie: red inner V collar at y=0..1, dark zipper center at y=5, dark grey sleeve cuffs, and NO gold belt at y=9!
  const zipHoodie = sanitize({
    slim: false,
    skin: "#f2c69c",
    top: { style: "hoodie", color: "#4a4b50", accent: "#c82020", detail: "zipper" },
    bottom: { style: "jeans", color: "#20508c", accent: "#4b3524" },
    shoes: { style: "sneaker", color: "#f2f4f8" },
  });
  const zh = render(zipHoodie, false);
  assert.equal(zh.rep.stray, 0);
  assert.equal(zh.rep.baseHole, 0);
  const [bx, by] = rect(P.body, "front");
  const collarPx = ((by + 0) * 64 + (bx + 3)) * 4;
  assert.ok(zh.pixels[collarPx]! > 150 && zh.pixels[collarPx]! > zh.pixels[collarPx + 2]! + 60, "zipped hoodie must show red inner collar at y=0");
  const chestZipPx = ((by + 5) * 64 + (bx + 3)) * 4;
  assert.ok(zh.pixels[chestZipPx]! < 110, "zipped hoodie chest center y=5 must be dark zipper, not wide red shirt");
  const noBeltBucklePx = ((by + 9) * 64 + (bx + 3)) * 4;
  assert.ok(zh.pixels[noBeltBucklePx]! < 120, "untucked hoodie must NOT get a gold belt buckle stamped at y=9");
  const [rax, ray] = rect(P.rArmO, "front");
  const cuffPx = ((ray + 9) * 64 + (rax + 1)) * 4;
  assert.ok(zh.pixels[cuffPx]! < 110, "zipped hoodie sleeve cuff must be dark hoodie cuff, not red inner shirt");
});

test("untucked photo tshirt covers full 12px torso, suit uses 3D blazer panels, glasses clear 2px eyes, and vneck keeps back clean", () => {
  // 1) Roblox/Lego yellow-skin + blue-shirt photo (default photo.waist='plain') must cover full body y=0..11 in blue (NO yellow belly band!)
  const lego = sanitize({
    subject: "roblox",
    slim: false,
    skin: "#ffd000",
    hair: { style: "none", color: "#ffd000" },
    eyes: { style: "round", color: "#141418" },
    mouth: "smile",
    glasses: true,
    glassesColor: "#181820",
    top: { style: "tshirt", color: "#0088ff", accent: "#0088ff", detail: "plain" },
    bottom: { style: "jeans", color: "#ffd000", accent: "#ffd000" },
    shoes: { style: "barefoot", color: "#ffd000" },
    photo: { waist: "plain", sleeves: "short" },
  });
  const lg = render(lego, false);
  assert.equal(lg.rep.stray, 0);
  assert.equal(lg.rep.baseHole, 0);
  const P = parts(false);
  const [bx, by] = rect(P.body, "front");
  const bottomTorsoPx = ((by + 10) * 64 + (bx + 3)) * 4;
  assert.ok(lg.pixels[bottomTorsoPx + 2]! > lg.pixels[bottomTorsoPx]! + 60, `untucked photo tshirt must stay blue down to y=10 (no yellow belly band!), got rgb(${lg.pixels[bottomTorsoPx]},${lg.pixels[bottomTorsoPx + 1]},${lg.pixels[bottomTorsoPx + 2]})`);
  // Yellow toy head smile at y=6 stays crisp dark charcoal!
  const [hx, hy] = rect(P.head, "front");
  const smilePx = ((hy + 6) * 64 + (hx + 3)) * 4;
  assert.ok(lg.pixels[smilePx]! < 90, "bright yellow toy head smile should render crisp dark charcoal");
  // Glasses on 2px-tall round eyes place bottom rim at y=6 (NOT slicing eyes at y=5!).
  const [hox, hoy] = rect(P.headO, "front");
  const glassEyeRowPx = ((hoy + 5) * 64 + (hox + 2)) * 4;
  assert.equal(lg.pixels[glassEyeRowPx + 3], 0, "glasses must not paint opaque bar across y=5 on 2px round eyes");
  const glassBottomRimPx = ((hoy + 6) * 64 + (hox + 2)) * 4;
  assert.equal(lg.pixels[glassBottomRimPx + 3], 255, "glasses bottom rim must sit cleanly at y=6 for 2px eyes");

  // 2) Suit renders full cohesive 3D blazer panel at bodyO.front x=0 (not skinny 1px rails).
  const suitSpec = sanitize({
    slim: false,
    top: { style: "suit", color: "#222632", accent: "#f2f4f8", extra: "#c82020" },
    bottom: { style: "jeans", color: "#222632", accent: "#222632" },
  });
  const su = render(suitSpec, false);
  const [box, boy] = rect(P.bodyO, "front");
  assert.equal(su.pixels[((boy + 4) * 64 + (box + 0)) * 4 + 3], 255, "suit bodyO must cover outer x=0");

  // 3) V-neck tshirt must NOT leave a bright contrasting accent bar on the back neck!
  const vneckSpec = sanitize({
    slim: false,
    top: { style: "tshirt", color: "#1c2028", accent: "#f5f5f5", detail: "vneck" },
    bottom: { style: "jeans", color: "#203050", accent: "#203050" },
  });
  const vn = render(vneckSpec, false);
  const [bbx, bby] = rect(P.body, "back");
  const backNeckPx = ((bby + 0) * 64 + (bbx + 3)) * 4;
  assert.ok(vn.pixels[backNeckPx]! < 100, "vneck tshirt must not leave bright white accent bar on back neck");
});

test("Classic<->Slim arm UV converter eliminates stray blue palm overlays and keeps 0 holes/stray", async () => {
  const { detectSkinArmModel, ensureSkinArmModelRgba, enforceSheet, mask } = await import("../shared/param-skin/index.ts");
  // Classic blue long-sleeve shirt over yellow hands: classic rArmO.top has blue at x=47, y=32..35!
  const classicSpec = sanitize({
    slim: false,
    skin: "#ffd000",
    top: { style: "tshirt", color: "#0088ff", accent: "#0088ff" },
    bottom: { style: "jeans", color: "#ffd000", accent: "#ffd000" },
    photo: { waist: "plain", sleeves: "long" },
  });
  const classic = render(classicSpec, false);
  assert.equal(detectSkinArmModel(classic.pixels), "classic");

  // Converting Classic -> Slim must clear classic-only columns and leave Slim rArmO.bottom (47..49, 32..35) transparent!
  const toSlim = ensureSkinArmModelRgba(classic.pixels, "slim");
  assert.equal(toSlim.converted, true);
  assert.equal(detectSkinArmModel(toSlim.data), "slim");
  const slimP = parts(true);
  const [sbx, sby, sbw, sbh] = rect(slimP.rArmO, "bottom");
  for (let y = 0; y < sbh; y++) {
    for (let x = 0; x < sbw; x++) {
      assert.equal(toSlim.data[((sby + y) * 64 + (sbx + x)) * 4 + 3], 0, "slim rArmO.bottom must stay transparent (no leaked blue shoulder strip on palm!)");
    }
  }
  const slimRep = enforceSheet(toSlim.data, slimP, mask(slimP), "#ffd000");
  assert.equal(slimRep.baseHole, 0);
  assert.equal(slimRep.stray, 0);

  // Converting Slim -> Classic fills all 4px arm faces with zero holes and zero stray texels!
  const toClassic = ensureSkinArmModelRgba(toSlim.data, "classic");
  assert.equal(toClassic.converted, true);
  assert.equal(detectSkinArmModel(toClassic.data), "classic");
  const classicP = parts(false);
  const classicRep = enforceSheet(toClassic.data, classicP, mask(classicP), "#ffd000");
  assert.equal(classicRep.baseHole, 0);
  assert.equal(classicRep.stray, 0);
});

test("subject routing isolates Roblox smiley face and prevents contaminating pale human/anime or yellow cartoon faces", () => {
  const smiley = sanitize({
    subject: "roblox",
    slim: false,
    skin: "#ffd000",
    hair: { style: "none", color: "#ffd000" },
    eyes: { style: "round", color: "#141418" },
    mouth: "smile",
    top: { style: "tshirt", color: "#0088ff", accent: "#0088ff" },
    bottom: { style: "jeans", color: "#ffd000", accent: "#ffd000" },
    shoes: { style: "barefoot", color: "#ffd000" },
    photo: { waist: "plain", sleeves: "long" },
  });
  assert.equal(smiley.subject, "roblox");
  const { pixels, rep } = render(smiley, false);
  assert.equal(rep.baseHole, 0);
  assert.equal(rep.stray, 0);
  const P = parts(false);
  const [hx, hy] = rect(P.head, "front");
  // Roblox: crisp dot eyes at (2,3) without heavy brown brow at (1,3), plus wide upturned smile at (1,5)/(2..5,6)!
  const eyeL = ((hy + 3) * 64 + (hx + 2)) * 4;
  const noBrowL = ((hy + 3) * 64 + (hx + 1)) * 4;
  assert.ok(pixels[eyeL]! < 60, "roblox dot eye at (2,3) must be crisp dark");
  assert.ok(pixels[noBrowL]! > 190 && pixels[noBrowL + 1]! > 150, "roblox smiley head must NOT have brown brow at (1,3)");
  const cornerL = ((hy + 5) * 64 + (hx + 1)) * 4;
  const arcMid = ((hy + 6) * 64 + (hx + 3)) * 4;
  assert.ok(pixels[cornerL]! < 90, "roblox upturned smile corner at (1,5) must be dark");
  assert.ok(pixels[arcMid]! < 60, "roblox smile bottom curve at (3,6) must be dark");

  // Non-Roblox pale white human/anime face MUST NOT get contaminated with a dark Roblox smiley curve!
  const paleHuman = sanitize({
    subject: "human",
    slim: true,
    skin: "#f3f4f7",
    hair: { style: "long", color: "#222430" },
    eyes: { style: "round", color: "#1c1d22" },
    mouth: "smile",
  });
  const ph = render(paleHuman, false);
  const phCornerL = ((hy + 5) * 64 + (hx + 1)) * 4;
  const phMouth = ((hy + 6) * 64 + (hx + 3)) * 4;
  assert.ok(ph.pixels[phCornerL]! > 180, "pale human cheek at (1,5) must NOT get a black Roblox smile corner");
  assert.ok(ph.pixels[phMouth]! > 150, "pale human mouth must stay soft rosy/warm, NOT pitch-black Roblox line");

  // Non-Roblox yellow cartoon character MUST NOT get contaminated with Roblox upturned smiley corners!
  const yellowCartoon = sanitize({
    subject: "cartoon",
    slim: false,
    skin: "#ffd000",
    hair: { style: "none", color: "#ffd000" },
    eyes: { style: "round", color: "#141418" },
    mouth: "smile",
  });
  const yc = render(yellowCartoon, false);
  const ycCornerL = ((hy + 5) * 64 + (hx + 1)) * 4;
  assert.ok(yc.pixels[ycCornerL]! > 180, "yellow cartoon cheek at (1,5) must NOT get contaminated by Roblox smiley corners");
});

test("photo mech keeps independent plates, short feet and an unlit console", () => {
  for (const slim of [false, true]) {
    const spec = sanitize({
      slim, photo: {}, shade: "none", texture: "none",
      top: { style: "armor", color: "#cc1122", accent: "#333333", detail: "emblem", extra: "#999999" },
      armor: { arms: "#aaaaaa", forearms: "#888888", thighs: "#111111", panel: "#222222", lowFeet: true },
      bottom: { style: "jeans", color: "#777777", accent: "#555555" },
      shoes: { style: "boot", color: "#dd9922" },
    });
    const { pixels } = render(sanitize(spec));
    const P = parts(slim);
    function front(part: keyof typeof P, x: number, y: number) {
      const [u,v] = rect(P[part], "front");
      const i = ((v+y)*64+u+x)*4;
      return Buffer.from(pixels.slice(i,i+3)).toString("hex");
    }
    assert.equal(front("body",3,3), "e91327");
    assert.equal(front("bodyO",2,2), "222222");
    assert.equal(front("rArm",1,10), "888888");
    assert.equal(front("lLeg",1,2), "111111");
    assert.equal(front("rLeg",1,9), "777777");
    assert.equal(front("rLeg",1,11), "6f4d11");
  }
});

test("roundhat perches cleanly at y=0..1 preserving bangs, closed coat clasps stay dark, and socks keep single top cuff", () => {
  const spec = sanitize({
    subject: "anime",
    slim: true,
    skin: "#f6d7c6",
    hair: { style: "long", color: "#5c3b34" },
    hat: { style: "roundhat", color: "#1c181a", color2: "#e8d28e" },
    top: { style: "jacket", color: "#1f191c", accent: "#a82428", detail: "zipper", extra: "#e2ba58" },
    bottom: { style: "hotpants", color: "#1a171c", accent: "#d4af52" },
    socks: { style: "knee", color: "#f4f2ee", stripe: "#c42c28" },
    shoes: { style: "loafer", color: "#161418" },
  });
  assert.equal(spec.hat.style, "roundhat");

  const { pixels, rep } = render(spec, false);
  assert.equal(rep.baseHole, 0);
  assert.equal(rep.stray, 0);
  assert.equal(rep.partial, 0);

  const P = parts(true);
  // 1) roundhat covers full top crown + y=0..1 with centered gold crest at x=3..4, while y=2 stays bangs (not black hat!)
  const [hox, hoy] = rect(P.headO, "front");
  const hatSide = ((hoy + 0) * 64 + (hox + 1)) * 4;
  assert.ok(pixels[hatSide + 3] === 255 && pixels[hatSide]! < 60, "roundhat left crown at y=0 must be dark hat");
  const hatCrest = ((hoy + 0) * 64 + (hox + 3)) * 4;
  assert.ok(pixels[hatCrest]! > 180 && pixels[hatCrest + 1]! > 150, "roundhat center crest at (3,0) must show gold color2");
  const [hfx, hfy] = rect(P.head, "front");
  const bangsRow2 = ((hfy + 2) * 64 + (hfx + 2)) * 4;
  assert.ok(pixels[bangsRow2]! > 60 && pixels[bangsRow2]! > pixels[bangsRow2 + 2]!, "forehead bangs at y=2 must stay brown hair, not crushed by hat");

  // 2) Closed coat (jacket + zipper) keeps chest center dark at y=4 (NOT wide open red inner strip)
  const [bx, by] = rect(P.body, "front");
  const chestCenter = ((by + 4) * 64 + (bx + 3)) * 4;
  assert.ok(pixels[chestCenter]! < 65, `closed coat chest center y=4 should stay dark, got rgb(${pixels[chestCenter]},${pixels[chestCenter + 1]},${pixels[chestCenter + 2]})`);

  // 3) Knee socks paint 1px red top trim at y=6 and CLEAN white sock body at y=7,8,9 (no extra red candy stripe at y=8!)
  const [lx, ly] = rect(P.rLeg, "front");
  const sockTop = ((ly + 6) * 64 + (lx + 1)) * 4;
  const sockMid = ((ly + 8) * 64 + (lx + 1)) * 4;
  assert.ok(pixels[sockTop]! > 140 && pixels[sockTop + 2]! < 80, "sock top trim at y=6 should be red");
  assert.ok(pixels[sockMid]! > 190 && pixels[sockMid + 1]! > 190 && pixels[sockMid + 2]! > 185, "sock body at y=8 should stay clean white");

  // 4) Image prompt stays < 4800 chars and mentions roundhat + glowing motifs
  const prompt = buildImagePrompt("");
  assert.ok(prompt.length < 4800, `expected buildImagePrompt < 4800 chars, got ${prompt.length}`);
  assert.match(prompt, /roundhat/);
  assert.match(prompt, /glowing motifs/i);
});

test("universal top.hem renders long closed coat, open knee coat, and backtail without holes or front-thigh bleed", () => {
  const P = parts(false);
  const [rfx, rfy] = rect(P.rLegO, "front");
  const [rbx, rby] = rect(P.rLegO, "back");
  const [rlx, rly] = rect(P.rLeg, "front");

  // 1) Long closed coat (e.g. Law / Matrix / wizard coat): black coat on rLegO y=0..8, blue jeans visible at y=9, boots at y=10..11!
  const longCoat = sanitize({
    slim: false,
    skin: "#d8a882",
    hat: { style: "roundhat", color: "#f0f0f2", color2: "#222226" },
    top: { style: "jacket", hem: "long", color: "#1a1a20", accent: "#1a1a20", detail: "zipper", extra: "#e8d670" },
    bottom: { style: "jeans", color: "#5282c4", accent: "#1a1a20" },
    shoes: { style: "loafer", color: "#141418" },
  });
  assert.equal(longCoat.top.hem, "long");
  const lc = render(longCoat, false);
  assert.equal(lc.rep.baseHole, 0);
  assert.equal(lc.rep.stray, 0);
  const coatFrontY7 = ((rfy + 7) * 64 + (rfx + 1)) * 4;
  const coatBelowY9 = ((rfy + 9) * 64 + (rfx + 1)) * 4;
  const jeansPeekY9 = ((rly + 9) * 64 + (rlx + 1)) * 4;
  assert.equal(lc.pixels[coatFrontY7 + 3], 255, "long coat must cover rLegO.front down to y=7..8");
  assert.ok(lc.pixels[coatFrontY7]! < 60, "long coat overlay must be dark coat color");
  const coatSeamY4 = ((rfy + 4) * 64 + (rfx + 3)) * 4;
  assert.ok(lc.pixels[coatSeamY4]! < 55, "gold top.extra must NOT turn the closed coat center seam into a bright vertical spine");
  assert.equal(lc.pixels[coatBelowY9 + 3], 0, "rLegO.front y=9 must stay open so jeans cuff peeks out above shoes");
  assert.ok(lc.pixels[jeansPeekY9 + 2]! > lc.pixels[jeansPeekY9]! + 35, "blue jeans must peek cleanly at rLeg y=9");

  // 2) Open knee coat (jacket + detail plain + distinct accent): outer flaps covered, inner center transparent!
  const openKnee = sanitize({
    slim: false,
    top: { style: "jacket", hem: "knee", color: "#284898", accent: "#f2f0ea", detail: "plain" },
    bottom: { style: "jeans", color: "#22242c", accent: "#22242c" },
    shoes: { style: "loafer", color: "#18181e" },
  });
  const ok = render(openKnee, false);
  assert.equal(ok.rep.baseHole, 0);
  const openFlap = ((rfy + 5) * 64 + (rfx + 0)) * 4;
  const openCenter = ((rfy + 5) * 64 + (rfx + 3)) * 4;
  assert.equal(ok.pixels[openFlap + 3], 255, "open knee coat outer flap at (0,5) must be opaque");
  assert.equal(ok.pixels[openCenter + 3], 0, "open knee coat inner center at (3,5) must stay transparent");

  // 3) Backtail coat (e.g. Hu Tao / Furina): covers rLegO.back y=0..6, leaves rLegO.front 100% transparent!
  const backtail = sanitize({
    slim: false,
    skin: "#f6d7c6",
    top: { style: "jacket", hem: "backtail", color: "#241b1e", accent: "#a82428", detail: "zipper" },
    bottom: { style: "hotpants", color: "#1a171c", accent: "#d4af52" },
    shoes: { style: "loafer", color: "#141418" },
  });
  const bt = render(backtail, false);
  assert.equal(bt.rep.baseHole, 0);
  const btFront = ((rfy + 3) * 64 + (rfx + 0)) * 4;
  const btBack = ((rby + 4) * 64 + (rbx + 1)) * 4;
  assert.equal(bt.pixels[btFront + 3], 0, "backtail must NEVER paint onto rLegO.front over bare thighs");
  assert.equal(bt.pixels[btBack + 3], 255, "backtail must paint coat tail onto rLegO.back");

  // 4) Prompt includes top.hem guidance and stays < 4800 chars
  const imgPrompt = buildImagePrompt("");
  assert.ok(imgPrompt.length < 4800, `expected buildImagePrompt < 4800 chars, got ${imgPrompt.length}`);
  assert.match(imgPrompt, /top\.hem/);
});

test("slit dress mirrors the exposed leg and keeps front hair on both models", () => {
  for (const slim of [true, false]) for (const slitDress of ["left", "right"]) {
    const spec = sanitize({ slim, photo: { slitDress, sleeves: "sleeveless", armBand: "#bf2020" }, eyes: { style: "anime" }, hair: { style: "long" },
      top: { style: "tshirt" }, bottom: { style: "longskirt" } });
    assert.equal(spec.bottom.style, "longskirt");
    const { pixels, rep } = render(spec, false);
    assert.equal(rep.baseHole + rep.stray + rep.partial, 0);
    const P = parts(slim);
    const alpha = (part: keyof typeof P, row: number, col = 0) => {
      const [x, y] = rect(P[part], "front");
      return pixels[4 * ((y + row) * 64 + x + col) + 3];
    };
    assert.equal(alpha("bodyO", 3), 255);
    assert.equal(alpha("rLegO", 4), slitDress === "right" ? 0 : 255);
    assert.equal(alpha("lLegO", 6), slitDress === "left" ? 0 : 255);
    assert.equal(alpha("lLegO", 4, 3), slitDress === "left" ? 0 : 255);
  }
});

test("long anime fringe leaves both irises and eye whites visible", () => {
  const spec = sanitize({ photo: {}, hair: { style: "long" }, hat: { style: "none" },
    eyes: { style: "anime", color: "#a32b32" } });
  const { pixels } = render(spec, false);
  for (const y of [4, 5]) {
    for (const x of [1, 2, 5, 6]) assert.equal(pixels[((8+y)*64+40+x)*4+3], 0);
    const green = (x: number) => pixels[((8+y)*64+8+x)*4+1];
    assert.ok(green(1) > green(2) && green(6) > green(5));
  }
});

test("closed coat renders emblems on bodyO, photo sneakers preserve ankle socks, and coat hems suppress hotpants waist belt", () => {
  const P = parts(false);
  // 1) Closed jacket (detail:"zipper") with star emblem renders gold star ON bodyO.front (not buried under bodyO!)
  const starCoat = sanitize({
    slim: false,
    top: { style: "jacket", color: "#1c2234", accent: "#1c2234", detail: "zipper", emblem: "star", extra: "#f2ca52" },
    bottom: { style: "jeans", color: "#202430", accent: "#202430" },
  });
  const sc = render(starCoat, false);
  const [box, boy] = rect(P.bodyO, "front");
  const starPx = ((boy + 3) * 64 + (box + 3)) * 4;
  assert.ok(sc.pixels[starPx]! > 200 && sc.pixels[starPx + 1]! > 165, "star emblem on closed jacket must render visibly on bodyO.front");

  // 2) Photo mode shorts + ankle socks + sneakers keeps white sock visible at y=9 (not wiped by shoe y=9!)
  const sockSneaker = sanitize({
    slim: false,
    photo: { waist: "plain" },
    bottom: { style: "shorts", color: "#242c3c", accent: "#242c3c" },
    socks: { style: "ankle", color: "#f4f4f6", stripe: "#c42c2c" },
    shoes: { style: "sneaker", color: "#181a22" },
  });
  const ss = render(sockSneaker, false);
  const [rlx, rly] = rect(P.rLeg, "front");
  const sockY9 = ((rly + 9) * 64 + (rlx + 1)) * 4;
  assert.ok(ss.pixels[sockY9]! > 180 && ss.pixels[sockY9 + 1]! > 180, "photo sneakers must not overwrite white ankle sock at y=9");

  // 3) Long coat over hotpants suppresses conflicting bright belt bar on bodyO.front y=9
  const coatOverHotpants = sanitize({
    slim: false,
    top: { style: "jacket", hem: "long", color: "#1a1a22", accent: "#1a1a22", detail: "zipper" },
    bottom: { style: "hotpants", color: "#1a1a22", accent: "#e84040" },
  });
  const ch = render(coatOverHotpants, false);
  const waistY9 = ((boy + 9) * 64 + (box + 1)) * 4;
  assert.ok(ch.pixels[waistY9]! < 70, "long coat over hotpants must not get cut by a bright red belt at bodyO y=9");

  // 4) Prompt warns not to trigger hair.bangs for winking and stays < 4800 chars
  const imgPrompt = buildImagePrompt("");
  assert.ok(imgPrompt.length < 4800, `expected buildImagePrompt < 4800 chars, got ${imgPrompt.length}`);
  assert.match(imgPrompt, /not winking/i);
});

test("armored mech helmet guarantees eye/visor contrast, closes chin, avoids panel ears, and sculpts shin greaves", () => {
  const P = parts(false);
  // 1) Same-color eyes on orange faceplate (unlit mech) must auto-contrast to dark mechanical eyes instead of vanishing!
  const omega = sanitize({
    subject: "armor",
    slim: false,
    photo: {},
    hair: { style: "none", color: "#6e747e" },
    eyes: { style: "slit", color: "#e47824" },
    mouth: "none",
    hat: { style: "helmet", color: "#767c86", color2: "#e47824" },
    top: { style: "armor", color: "#686e78", accent: "#f0c430", detail: "plain", extra: "#8c1e18" },
    armor: {
      arms: "#f0c430",
      forearms: "#707680",
      thighs: "#f0c430",
      panel: "#c42c24",
      luminousEyes: false,
      lowFeet: true,
    },
    bottom: { style: "jeans", color: "#f0c430", accent: "#6e747e" },
    shoes: { style: "boot", color: "#5e646e" },
    shade: "rich",
  });
  const res = render(omega, false);
  assert.equal(res.rep.stray, 0);
  assert.equal(res.rep.partial, 0);
  assert.equal(res.rep.baseHole, 0);

  const [hox, hoy] = rect(P.headO, "front");
  // Eye at headO.front (2, 3) must contrast sharply with orange faceplate at (3, 3)!
  const eyePx = ((hoy + 3) * 64 + (hox + 2)) * 4;
  const platePx = ((hoy + 3) * 64 + (hox + 3)) * 4;
  const eyeDist = Math.hypot(
    res.pixels[eyePx]! - res.pixels[platePx]!,
    res.pixels[eyePx + 1]! - res.pixels[platePx + 1]!,
    res.pixels[eyePx + 2]! - res.pixels[platePx + 2]!,
  );
  assert.ok(eyeDist > 110, `mech helmet eye must contrast with orange faceplate, got dist=${eyeDist.toFixed(1)}`);
  // Chin at headO.front y=7 is closed (alpha=255), eliminating the floating helmet gap.
  const chinPx = ((hoy + 7) * 64 + (hox + 3)) * 4;
  assert.equal(res.pixels[chinPx + 3], 255, "full-face helmet headO.front y=7 chin must be closed");

  // 2) Chest armor panel at x=2..5 has NO stray horizontal nubs at (1, 5) or (6, 5).
  const [box, boy] = rect(P.bodyO, "front");
  const strayEarPx = ((boy + 5) * 64 + (box + 1)) * 4;
  assert.equal(res.pixels[strayEarPx + 3], 0, "armor.panel must not leave stray horizontal bar at bodyO.front (1,5)");

  // 3) Armored legs sculpt a centered kneecap (x=1, y=4) and outer shin greave (x=0, y=7) rather than a full-wrap x=0 y=4 knee garter!
  const [rlox, rloy] = rect(P.rLegO, "front");
  const outerKneeCorner = ((rloy + 4) * 64 + (rlox + 0)) * 4;
  const centerKneecap = ((rloy + 4) * 64 + (rlox + 1)) * 4;
  const outerShinGreave = ((rloy + 7) * 64 + (rlox + 0)) * 4;
  assert.equal(res.pixels[outerKneeCorner + 3], 0, "armor rLegO front (0,4) must stay open for sculpted kneecap");
  assert.equal(res.pixels[centerKneecap + 3], 255, "armor rLegO front (1,4) must have sculpted kneecap");
  assert.equal(res.pixels[outerShinGreave + 3], 255, "armor rLegO front (0,7) must have outer 3D shin greave");

  // 4) Helmet eyes.style="visor" draws a continuous horizontal visor band across x=1..6, y=3.
  const visorMech = sanitize({ ...omega, eyes: { style: "visor", color: "#28c8ff" } });
  const vRes = render(visorMech, false);
  const visorCenter = ((hoy + 3) * 64 + (hox + 3)) * 4;
  assert.ok(vRes.pixels[visorCenter + 2]! > 200 && vRes.pixels[visorCenter]! < 120, "helmet visor must span center (3,3) in cyan");

  // 5) Prompt includes helmet eye contrast and anti-chest-eyes guidance while staying < 4800 chars.
  const imgPrompt = buildImagePrompt("");
  assert.ok(imgPrompt.length < 4800, `expected buildImagePrompt < 4800 chars, got ${imgPrompt.length}`);
  assert.match(imgPrompt, /eyes\.color contrasts hat\.color2/i);
});
