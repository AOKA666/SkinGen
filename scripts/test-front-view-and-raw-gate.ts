import assert from "node:assert/strict";
import test from "node:test";
import { encodePng, decodePng, type RgbaImage } from "../worker/image-codec.ts";
import { renderFrontViewPngFromUv } from "../worker/content-safety/front-view.ts";
import { canServeRawModelBytes } from "../worker/job-raw.ts";

function blank(w: number, h: number, rgba: [number, number, number, number] = [0, 0, 0, 0]): RgbaImage {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = rgba[0];
    data[i * 4 + 1] = rgba[1];
    data[i * 4 + 2] = rgba[2];
    data[i * 4 + 3] = rgba[3];
  }
  return { width: w, height: h, data };
}

test("renderFrontViewPngFromUv produces larger front sprite from 64x64 UV", () => {
  const uv = blank(64, 64);
  // paint head front [8,8] 8x8 opaque red
  for (let y = 8; y < 16; y++) {
    for (let x = 8; x < 16; x++) {
      const i = (y * 64 + x) * 4;
      uv.data[i] = 220;
      uv.data[i + 1] = 40;
      uv.data[i + 2] = 40;
      uv.data[i + 3] = 255;
    }
  }
  const out = renderFrontViewPngFromUv(encodePng(uv));
  const img = decodePng(out);
  assert.equal(img.width, 128);
  assert.equal(img.height, 256);
  // head region after 8x upscale starts at (4*8, 0) = (32,0)
  const sample = (img.data[(0 * 128 + 40) * 4 + 0] ?? 0);
  assert.ok(sample > 100, `expected red head pixels, got ${sample}`);
});

test("canServeRawModelBytes gates PNG on output moderation", () => {
  // Param JSON (generated/<job_id>.json, reassemblable into a skin) uses the same gate as PNG.
  assert.equal(
    canServeRawModelBytes({ key: "generated/j1.json", outputModerationVerdict: "block", jobStatus: "failed" }),
    false,
  );
  assert.equal(
    canServeRawModelBytes({ key: "generated/j1.json", outputModerationVerdict: "failed", jobStatus: "succeeded" }),
    false,
  );
  assert.equal(
    canServeRawModelBytes({ key: "generated/j1.json", outputModerationVerdict: null, jobStatus: "running" }),
    false,
  );
  assert.equal(
    canServeRawModelBytes({ key: "generated/j1.json", outputModerationVerdict: "allow", jobStatus: "succeeded" }),
    true,
  );
  assert.equal(
    canServeRawModelBytes({ key: "generated/j1.png", outputModerationVerdict: "block", jobStatus: "failed" }),
    false,
  );
  assert.equal(
    canServeRawModelBytes({ key: "generated/j1.png", outputModerationVerdict: "failed", jobStatus: "failed" }),
    false,
  );
  assert.equal(
    canServeRawModelBytes({ key: "generated/j1.png", outputModerationVerdict: "allow", jobStatus: "succeeded" }),
    true,
  );
  assert.equal(
    canServeRawModelBytes({ key: "generated/j1.png", outputModerationVerdict: null, jobStatus: "running" }),
    false,
  );
  assert.equal(
    canServeRawModelBytes({ key: "generated/j1.png", outputModerationVerdict: null, jobStatus: "succeeded" }),
    true,
  );
});
