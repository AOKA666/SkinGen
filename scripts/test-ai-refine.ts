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

test("renderSkinPreviewSheet renders both Front (left) and Back (right) views cleanly", () => {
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
  assert.ok(sheet.width >= 140 && sheet.height >= 130);
  // Front jacket side (body x=1 -> 8 + 5*4 = 28) is dark navy; center (x=40) is ivory inner shirt!
  const frontJacket = (60 * sheet.width + 29) * 4;
  assert.ok(sheet.data[frontJacket]! < 100, "front jacket side should be dark navy");
  const frontInner = (60 * sheet.width + 41) * 4;
  assert.ok(sheet.data[frontInner]! > 180, "front jacket center should be ivory inner shirt");
  // Back long hair (right half) should show purple hair (b > g + 25).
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

test("refineParamSkin sends both reference image and Front+Back skin preview to vision model", async () => {
  const origFetch = globalThis.fetch;
  let capturedParts: unknown[] = [];
  globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as {
      messages?: Array<{ content?: unknown[] }>;
    };
    capturedParts = body.messages?.[0]?.content ?? [];
    return new Response(
      JSON.stringify({
        model: "deepseek-flash",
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
    const env = { DEEPSEEK_API_KEY: "test-key" } as Env;

    const stages: string[] = [];
    const out = await refineParamSkin(env, {
      currentSpec: spec,
      referenceImage: refPng,
      instruction: "add a white neck bow",
      onProgress: (s) => stages.push(s),
    });

    assert.deepEqual(stages, ["comparing", "rendering"]);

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
    assert.match(buildRefinePrompt(spec, { hasReferenceImage: true }), /Front & Back/);
  } finally {
    globalThis.fetch = origFetch;
  }
});
