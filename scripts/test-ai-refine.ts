import assert from "node:assert/strict";
import test from "node:test";
import {
  applyRefineDelta,
  buildRefinePrompt,
  mergePixelDesigns,
  render,
  renderSkinPreviewSheet,
  sanitize,
  parts,
  rect,
} from "../shared/param-skin/index.ts";
import { refineParamSkin } from "../worker/generate-params.ts";
import { decodePng, encodePng } from "../worker/image-codec.ts";
import type { Env } from "../worker/types.ts";

test("renderSkinPreviewSheet renders Front (left), Side (middle), and Back (right) views cleanly", () => {
  const spec = sanitize({
    slim: true,
    skin: "#f4d8c8",
    hair: { style: "long", color: "#8018a8" },
    top: { style: "jacket", color: "#1c243a", accent: "#f0e8d8" },
    bottom: { style: "jeans", color: "#20283d", accent: "#b8963e" },
    shoes: { style: "loafer", color: "#14161e" },
  });
  const { pixels } = render(spec, false);
  const sheet = renderSkinPreviewSheet(pixels, true);
  assert.equal(sheet.width, 196);
  assert.equal(sheet.height, 144);
  // Front jacket side (body x=1 -> 8 + 5*4 = 28) is dark navy; center (x=40) is ivory inner shirt!
  const frontJacket = (60 * sheet.width + 29) * 4;
  assert.ok(sheet.data[frontJacket]! < 100, "front jacket side should be dark navy");
  const frontInner = (60 * sheet.width + 41) * 4;
  assert.ok(sheet.data[frontInner]! > 180, "front jacket center should be ivory inner shirt");
  // Middle side view head (sx = 8+64+10 = 82, head 8x8 -> x=82..114, y=8..40) shows purple hair!
  const sideHair = (16 * sheet.width + 96) * 4;
  assert.ok(sheet.data[sideHair + 2]! > sheet.data[sideHair + 1]! + 25, "side head should show purple hair");
  // Back long hair (right third) should show purple hair (b > g + 25).
  const backHair = (55 * sheet.width + (sheet.width - 40)) * 4;
  assert.ok(sheet.data[backHair + 2]! > sheet.data[backHair + 1]! + 25, "back upper torso should show purple long hair");
});

test("mergePixelDesigns remaps colliding palette keys and preserves existing patches", () => {
  const base = {
    palette: { A: "#d8b25c" },
    patches: [{ part: "bodyO" as const, face: "front" as const, x: 2, y: 3, rows: ["AAAA"] }],
  };
  const incoming = {
    palette: { A: "#d62839" },
    patches: [{ part: "bodyO" as const, face: "back" as const, x: 0, y: 5, rows: ["AAAA"] }],
  };
  const merged = mergePixelDesigns(base, incoming, false);
  assert.ok(merged);
  assert.equal(merged.patches.length, 2);
  assert.equal(merged.palette.A, "#d8b25c");
  const newKey = merged.patches[1]!.rows[0]![0]!;
  assert.notEqual(newKey, "A");
  assert.equal(merged.palette[newKey], "#d62839");

  const replaced = mergePixelDesigns(base, incoming, true);
  assert.equal(replaced?.patches.length, 1);
  assert.equal(replaced?.palette.A, "#d62839");
});

test("applyRefineDelta updates whitelisted fields + layers patches without breaking slim/face/UV", () => {
  const base = sanitize({
    slim: true,
    skin: "#f4d8c8",
    hair: { style: "long", color: "#8018a8" },
    eyes: { style: "anime", color: "#9c2258" },
    top: { style: "jacket", color: "#1c243a", accent: "#1c243a" },
    bottom: { style: "jeans", color: "#20283d", accent: "#b8963e" },
    shoes: { style: "boot", color: "#14161e" },
    design: {
      palette: { G: "#d8b25c" },
      patches: [{ part: "bodyO", face: "front", x: 2, y: 4, rows: ["GGGG"] }],
    },
  });

  const refined = applyRefineDelta(base, {
    summary: "Added ivory neck cravat and red lower back-hair gradient, switched to low shoes.",
    specPatch: {
      slim: false, // must be ignored — user's slim model stays locked!
      shoes: { style: "loafer" },
    },
    design: {
      palette: { W: "#f4ecd8", R: "#d62839" },
      patches: [
        { part: "bodyO", face: "front", x: 3, y: 0, rows: "WW/WW" },
        { part: "bodyO", face: "back", x: 0, y: 5, rows: "RRRRRRRR/RRRRRRRR" },
      ],
    },
  });

  assert.equal(refined.changed, true);
  assert.equal(refined.spec.slim, true, "slim must remain locked to user model");
  assert.equal(refined.spec.shoes.style, "loafer");
  assert.equal(refined.spec.hair.color, "#8018a8");
  assert.equal(refined.spec.design?.patches.length, 3);

  const { pixels, rep } = render(refined.spec, false);
  assert.equal(rep.stray, 0);
  assert.equal(rep.partial, 0);
  assert.equal(rep.baseHole, 0);

  // Verify both original gold chest bar AND newly added ivory cravat & red back hair rendered!
  const P = parts(true);
  const [box, boy] = rect(P.bodyO, "front");
  const cravatPx = ((boy + 0) * 64 + (box + 3)) * 4;
  assert.ok(pixels[cravatPx]! > 220 && pixels[cravatPx + 1]! > 210, "ivory cravat should be painted on bodyO.front");
  const goldPx = ((boy + 4) * 64 + (box + 3)) * 4;
  assert.ok(pixels[goldPx]! > 170 && pixels[goldPx + 2]! < 120, "original gold chest bar must be preserved");
  const [bbx, bby] = rect(P.bodyO, "back");
  const redHairPx = ((bby + 5) * 64 + (bbx + 3)) * 4;
  assert.ok(pixels[redHairPx]! > 170 && pixels[redHairPx]! > pixels[redHairPx + 2]! + 80, "red lower back hair should be painted");
});

test("refineParamSkin sends both reference image and Front+Back skin preview to GPT vision model", async () => {
  const origFetch = globalThis.fetch;
  let capturedParts: unknown[] = [];
  let capturedEffort: unknown;
  let capturedUrl = "";
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    capturedUrl = String(input);
    const body = JSON.parse(String(init?.body ?? "{}")) as {
      reasoning_effort?: unknown;
      messages?: Array<{ content?: unknown[] }>;
    };
    capturedEffort = body.reasoning_effort;
    capturedParts = body.messages?.[0]?.content ?? [];
    return new Response(
      JSON.stringify({
        model: "gpt-6.2-sol",
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: "Added ivory collar bow.",
                specPatch: {},
                design: {
                  palette: { W: "#f5efe0" },
                  patches: [{ part: "bodyO", face: "front", x: 3, y: 0, rows: "WW/WW" }],
                },
              }),
            },
          },
        ],
      }),
      { status: 200 },
    );
  }) as typeof fetch;

  try {
    const spec = sanitize({
      slim: true,
      hair: { style: "long", color: "#8018a8" },
      top: { style: "jacket", color: "#1c243a", accent: "#1c243a" },
      bottom: { style: "jeans", color: "#20283d", accent: "#b8963e" },
    });
    const refPng = encodePng({ width: 2, height: 2, data: new Uint8Array(16).fill(200) });
    const env = { OPENAI_API_KEY: "test-key", IMAGE_BASE_URL: "https://zapi.deuo.top/v1" } as Env;

    const stages: string[] = [];
    const out = await refineParamSkin(env, {
      currentSpec: spec,
      referenceImage: refPng,
      instruction: "add a white neck bow",
      onProgress: (s) => stages.push(s),
    });

    assert.deepEqual(stages, ["comparing", "rendering"]);
    assert.equal(capturedUrl, "https://zapi.deuo.top/v1/chat/completions");
    assert.equal(capturedEffort, "low", "GPT Vision refine should use fast low reasoning_effort");

    assert.equal(capturedParts.length, 3, "should send text prompt + reference image + current skin preview");
    const promptPart = capturedParts[0] as { type: string; text: string };
    assert.match(promptPart.text, /add a white neck bow/);
    assert.equal((capturedParts[1] as { type: string }).type, "image_url");
    assert.equal((capturedParts[2] as { type: string }).type, "image_url");
    assert.equal(out.summary, "Added ivory collar bow.");
    assert.equal(out.changed, true);

    const decoded = decodePng(out.png);
    assert.equal(decoded.width, 64);
    assert.equal(decoded.height, 64);
    const promptText = buildRefinePrompt(spec, { hasReferenceImage: true });
    assert.match(promptText, /Front, Side, Back/);
    assert.match(promptText, /rLegO/);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("applyRefineDelta supports full coat silhouette redraw with design.clear + rLegO mirror without base holes", () => {
  const base = sanitize({
    slim: false,
    skin: "#f2ccb0",
    hair: { style: "short", color: "#2a201c" },
    top: { style: "jacket", color: "#3b2c22", accent: "#e8e2d8" },
    bottom: { style: "jeans", color: "#1d2330", accent: "#1d2330" },
    shoes: { style: "boot", color: "#161414" },
  });

  const refined = applyRefineDelta(base, {
    summary: "Extended brown trench coat down to knees across front, sides, and back.",
    replaceDesign: true,
    specPatch: { photo: { sleeves: "long", waist: "plain" } },
    design: {
      clear: ["bodyO", "rLegO", "lLegO", "body"], // non-overlay 'body' must be ignored!
      palette: { C: "#6e472b", D: "#4c2f1c", G: "#d8b460" },
      patches: [
        { part: "rLegO", face: "front", x: 0, y: 0, mirror: true, rows: "CD../CD../CD../CD../CD../CD../GG.." },
        { part: "rLegO", face: "right", x: 0, y: 0, mirror: true, rows: "CCCD/CCCD/CCCD/CCCD/CCCD/CCCD/GGGG" },
        { part: "rLegO", face: "back", x: 0, y: 0, mirror: true, rows: "CCCD/CCCD/CCCD/CCCD/CCCD/CCCD/GGGG" },
      ],
    },
  });

  assert.deepEqual(refined.spec.design?.clear, ["bodyO", "rLegO", "lLegO"]);
  const { pixels, rep } = render(refined.spec, false);
  assert.equal(rep.baseHole, 0);
  assert.equal(rep.stray, 0);
  assert.equal(rep.partial, 0);

  // Verify coat hem extends down to y=6 on BOTH right and left leg overlays (front + back + side)
  const P = parts(false);
  const [rfx, rfy] = rect(P.rLegO, "front");
  const [lfx, lfy] = rect(P.lLegO, "front");
  const rCoat = ((rfy + 6) * 64 + (rfx + 0)) * 4;
  const lCoat = ((lfy + 6) * 64 + (lfx + 3)) * 4;
  assert.equal(pixels[rCoat + 3], 255, "right leg front coat hem at y=6 should be opaque");
  assert.equal(pixels[lCoat + 3], 255, "mirrored left leg front coat hem at y=6 should be opaque");
  assert.ok(pixels[rCoat]! > 190 && pixels[rCoat + 1]! > 150, "gold coat hem trim rendered on rLegO");
  // Inner front leg column (x=3 on rLegO) stays transparent so pants show through open coat!
  const rInnerOpen = ((rfy + 3) * 64 + (rfx + 3)) * 4;
  assert.equal(pixels[rInnerOpen + 3], 0, "open-front center stays transparent on rLegO");
});

test("applyRefineDelta blocks headO hair wipes, ASCII face corruption, and noisy base limb overwrites", () => {
  const base = sanitize({
    subject: "roblox",
    slim: false,
    skin: "#d8dadf",
    hair: { style: "spiky", color: "#6e4024" },
    eyes: { style: "normal", color: "#1c1d22" },
    mouth: "flat",
    top: { style: "jacket", color: "#1c1f26", accent: "#1270e0" },
    bottom: { style: "jeans", color: "#1b1e24", accent: "#1b1e24" },
    shoes: { style: "sneaker", color: "#f2f4f8" },
  });

  // Simulate a destructive refine output like the Roblox Bacon Hair regression:
  // tries to clear headO (wiping spiky hair bangs), hand-draw an ASCII face on head.front,
  // and scribble grey/dark noise over base rArm (hands) and base rLeg (pants),
  // alongside legitimate specPatch + bodyO chest print improvements.
  const refined = applyRefineDelta(base, {
    summary: "Brighter skin, smiling face, blue graphic tee.",
    replaceDesign: true,
    specPatch: {
      skin: "#f3f4f7",
      mouth: "smile",
    },
    design: {
      clear: ["headO", "rArmO"],
      palette: { K: "#101010", G: "#999999", B: "#1068d8" },
      patches: [
        { part: "head", face: "front", x: 1, y: 3, rows: "KK..KK/.KKKK./K....K" },
        { part: "rArm", face: "front", x: 0, y: 8, mirror: true, rows: "GGGG/GGGG/GGGG/GGGG" },
        { part: "rLeg", face: "front", x: 0, y: 0, mirror: true, rows: "K.K./.K.K/K.K." },
        { part: "bodyO", face: "front", x: 3, y: 3, rows: "KB/BK" },
      ],
    },
  });

  // headO must NOT be cleared without >=24 replacement headO pixels
  assert.ok(!(refined.spec.design?.clear ?? []).includes("headO"), "headO clear must be blocked to preserve 3D hair bangs");
  // Destructive head.front face patch and base rArm/rLeg patches must be stripped
  assert.equal(refined.spec.design?.patches.length, 1, "only valid bodyO chest graphic patch should remain");
  assert.equal(refined.spec.design?.patches[0]?.part, "bodyO");
  assert.equal(refined.spec.skin, "#f3f4f7");
  assert.equal(refined.spec.mouth, "smile");

  const { pixels, rep } = render(refined.spec, false);
  assert.equal(rep.baseHole, 0);
  assert.equal(rep.stray, 0);

  const P = parts(false);
  // 1) Spiky brown hair bangs on headO.front y=1 remain opaque & brown (not wiped bald!)
  const [hox, hoy] = rect(P.headO, "front");
  let opaqueHairBangs = 0;
  for (let x = 0; x < 8; x++) {
    const o = ((hoy + 1) * 64 + (hox + x)) * 4;
    if (pixels[o + 3] === 255 && pixels[o]! > pixels[o + 2]!) opaqueHairBangs++;
  }
  assert.ok(opaqueHairBangs >= 4, `expected >=4 brown spiky hair bang pixels on headO.front y=1, got ${opaqueHairBangs}`);

  // 2) Unmasked face corners at y=6, x=1 and x=6 remain bright white skin (no black clown dots!)
  const [hfx, hfy] = rect(P.head, "front");
  const cornerL = ((hfy + 6) * 64 + (hfx + 1)) * 4;
  const cornerR = ((hfy + 6) * 64 + (hfx + 6)) * 4;
  assert.ok(pixels[cornerL]! > 190 && pixels[cornerR]! > 190, "face cheeks at y=6 x=1,6 must remain bright skin");

  // 3) Neutral-white head smile at y=6, x=3..4 renders crisp dark charcoal (not washed-out pink)
  const smilePx = ((hfy + 6) * 64 + (hfx + 3)) * 4;
  assert.ok(pixels[smilePx]! < 90 && pixels[smilePx + 1]! < 90, "neutral-white head smile should render crisp dark charcoal");

  // 4) Bare right hand on rArm.front y=10 stays bright white skin (not overwritten by grey GGGG box!)
  const [rax, ray] = rect(P.rArm, "front");
  const handPx = ((ray + 10) * 64 + (rax + 1)) * 4;
  assert.ok(pixels[handPx]! > 195, `bare hand should remain bright skin (>195), got ${pixels[handPx]}`);

  // 5) buildRefinePrompt exposes skin & mouth in compactSpec and forbids headO clear / head.front face painting
  const promptText = buildRefinePrompt(base, { hasReferenceImage: true });
  assert.match(promptText, /"skin":"#d8dadf"/);
  assert.match(promptText, /"mouth":"flat"/);
  assert.match(promptText, /NEVER paint face\/eyes\/mouth/);
  assert.match(promptText, /NEVER put "headO" in design\.clear/);
});

test("refineParamSkin uses REFINE_VISION_MODEL (gpt-6.2-sol) on IMAGE_BASE_URL without ever calling DeepSeek", async () => {
  const origFetch = globalThis.fetch;
  const calls: Array<{ url: string; model: unknown; effort: unknown }> = [];
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? "{}")) as { model?: unknown; reasoning_effort?: unknown };
    calls.push({ url, model: body.model, effort: body.reasoning_effort });
    if (calls.length === 1) {
      return new Response(
        JSON.stringify({
          model: "gpt-6.2-sol",
          choices: [{ message: { content: JSON.stringify({ summary: "Sharpened sleeves.", specPatch: { photo: { sleeves: "long" } } }) } }],
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ error: { message: "upstream busy" } }), { status: 502 });
  }) as typeof fetch;

  try {
    const spec = sanitize({
      slim: false,
      top: { style: "jacket", color: "#30343c", accent: "#c82020" },
      bottom: { style: "jeans", color: "#204080", accent: "#204080" },
      photo: { sleeves: "elbow", waist: "plain" },
    });
    const env = {
      IMAGE_BASE_URL: "https://zapi.deuo.top/v1",
      OPENAI_API_KEY: "test-openai-key",
      REFINE_VISION_MODEL: "gpt-6.2-sol",
    } as Env;

    const okPrimary = await refineParamSkin(env, { currentSpec: spec });
    assert.equal(okPrimary.model_id, "gpt-6.2-sol");
    assert.equal(okPrimary.spec.photo?.sleeves, "long");
    assert.equal(calls[0]?.url, "https://zapi.deuo.top/v1/chat/completions");
    assert.equal(calls[0]?.model, "gpt-6.2-sol");
    assert.equal(calls[0]?.effort, "low");

    await assert.rejects(refineParamSkin(env, { currentSpec: spec }));
    assert.equal(calls.length, 2, "must not fall back to DeepSeek when GPT returns 502");
    assert.equal(calls[1]?.model, "gpt-6.2-sol");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("multi-pass iterative refineParamSkin builds pass #2 on top of pass #1 without losing earlier edits", async () => {
  const origFetch = globalThis.fetch;
  let pass = 0;
  let secondPromptText = "";
  globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
    pass += 1;
    const body = JSON.parse(String(init?.body ?? "{}")) as {
      messages?: Array<{ content?: Array<{ type: string; text?: string }> }>;
    };
    const textPart = body.messages?.[0]?.content?.find((p) => p.type === "text")?.text ?? "";
    if (pass === 1) {
      return new Response(
        JSON.stringify({
          model: "gpt-6.2-sol",
          choices: [
            {
              message: {
                content: JSON.stringify({
                  summary: "Pass 1: added gold chest badge.",
                  specPatch: { shoes: { style: "boot" } },
                  design: {
                    palette: { G: "#e0b840" },
                    patches: [{ part: "bodyO", face: "front", x: 5, y: 2, rows: "GG/GG" }],
                  },
                }),
              },
            },
          ],
        }),
        { status: 200 },
      );
    }
    secondPromptText = textPart;
    return new Response(
      JSON.stringify({
        model: "gpt-6.2-sol",
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: "Pass 2: added white leg bandage.",
                specPatch: { mouth: "open" },
                design: {
                  palette: { W: "#f4f6fa" },
                  patches: [{ part: "lLegO", face: "front", x: 0, y: 3, rows: "WWWW/WWWW" }],
                },
              }),
            },
          },
        ],
      }),
      { status: 200 },
    );
  }) as typeof fetch;

  try {
    const initial = sanitize({
      subject: "roblox",
      slim: false,
      skin: "#f8d43c",
      mouth: "flat",
      top: { style: "jacket", color: "#d63038", accent: "#1c1e24" },
      bottom: { style: "jeans", color: "#1c202a", accent: "#1c202a" },
      shoes: { style: "sneaker", color: "#14161c" },
    });
    const env = {
      IMAGE_BASE_URL: "https://zapi.deuo.top/v1",
      OPENAI_API_KEY: "test-openai-key",
      REFINE_VISION_MODEL: "gpt-6.2-sol",
    } as Env;

    const pass1 = await refineParamSkin(env, { currentSpec: initial, instruction: "add gold badge" });
    assert.equal(pass1.spec.shoes.style, "boot");
    assert.equal(pass1.spec.design?.patches.length, 1);

    // Pass #2 starts from pass1.spec with currentPng: null (re-renders latest refined spec for preview sheet)
    const pass2 = await refineParamSkin(env, {
      currentSpec: pass1.spec,
      currentPng: null,
      instruction: "open laughing mouth and white leg bandage",
    });
    assert.match(secondPromptText, /"style":"boot"/, "pass #2 prompt must see pass #1 spec updates");
    assert.equal(pass2.spec.shoes.style, "boot", "pass #1 shoe change preserved");
    assert.equal(pass2.spec.mouth, "open", "pass #2 mouth change applied");
    assert.equal(pass2.spec.design?.patches.length, 2, "both pass #1 and pass #2 patches accumulated");
    const { rep } = render(pass2.spec, false);
    assert.equal(rep.baseHole, 0);
    assert.equal(rep.stray, 0);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("conservative auto-audit supports noChange:true and shields bare front thighs on shorts/hotpants", () => {
  const huTaoBase = sanitize({
    subject: "anime",
    slim: true,
    skin: "#f6d7c6",
    hair: { style: "long", color: "#5c3b34" },
    top: { style: "jacket", color: "#3d2824", accent: "#c4302b" },
    bottom: { style: "hotpants", color: "#221d24", accent: "#b8963e" },
    socks: { style: "ankle", color: "#f2f0ec", stripe: "#c4302b" },
    shoes: { style: "loafer", color: "#1d1a1f" },
  });

  // 1) Explicit noChange:true returns unchanged baseSpec cleanly (so API skips charging Emerald)
  const kept = applyRefineDelta(
    huTaoBase,
    {
      noChange: true,
      summary: "Skin already matches cleanly — no changes needed.",
      specPatch: { hair: { color: "#000000" } },
    },
    { autoMode: true },
  );
  assert.equal(kept.changed, false);
  assert.equal(kept.spec.hair.color, "#5c3b34");

  // 2) Auto-audit mode protects bare front thighs on rLegO.front (y=1..5) while keeping back/side coat tails!
  const autoCoat = applyRefineDelta(
    huTaoBase,
    {
      summary: "Add shaded split coat tails behind the shorts.",
      design: {
        palette: { C: "#3a2521", D: "#261715" },
        patches: [
          { part: "rLegO", face: "front", x: 0, y: 1, mirror: true, rows: "CD../CD../CD../C..." },
          { part: "rLegO", face: "back", x: 0, y: 1, mirror: true, rows: "CCCD/CCCD/CCCD/CCCD" },
          { part: "rLegO", face: "right", x: 2, y: 1, mirror: true, rows: "CD/CD/CD/CD" },
        ],
      },
    },
    { autoMode: true },
  );
  assert.equal(autoCoat.changed, true);
  const { pixels, rep } = render(autoCoat.spec, false);
  assert.equal(rep.baseHole, 0);
  const P = parts(true);
  const [rfx, rfy] = rect(P.rLegO, "front");
  const frontThighOverlay = ((rfy + 2) * 64 + (rfx + 0)) * 4;
  assert.equal(pixels[frontThighOverlay + 3], 0, "auto-audit must NOT cover bare front thighs on rLegO.front");
  const [rbx, rby] = rect(P.rLegO, "back");
  const backTailOverlay = ((rby + 2) * 64 + (rbx + 1)) * 4;
  assert.equal(pixels[backTailOverlay + 3], 255, "back coat tails on rLegO.back must be preserved");

  // 3) Prompt switches cleanly between Conservative Auto-Audit (blank) and Guided Scope-Lock (with focus)
  const autoPrompt = buildRefinePrompt(huTaoBase, { hasReferenceImage: true });
  assert.match(autoPrompt, /CONSERVATIVE AUTO-AUDIT MODE/);
  assert.match(autoPrompt, /"noChange":true/);
  assert.match(autoPrompt, /up to 6 patches/);
  const guidedPrompt = buildRefinePrompt(huTaoBase, {
    hasReferenceImage: true,
    instruction: "Fix hat, headwear, and hair silhouette",
  });
  assert.match(guidedPrompt, /GUIDED REFINE/);
  assert.match(guidedPrompt, /SCOPE LOCK/);
  assert.match(guidedPrompt, /up to 16 patches/);
});
