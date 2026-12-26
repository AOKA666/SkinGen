import assert from "node:assert/strict";
import test from "node:test";
import { parts, rect } from "../shared/param-skin/uv.ts";
import {
  floodFillFace,
  mirrorTexelHit,
  overlayToBaseTexel,
  uvToTexelHit,
} from "../src/lib/skin-editor-math.ts";

test("uvToTexelHit maps head front and slim arm coordinates cleanly without edge bleed", () => {
  const headHit = uvToTexelHit("head", (8 + 2.5) / 64, 1 - (8 + 3.5) / 64, false);
  assert.equal(headHit.face, "front");
  assert.equal(headHit.lx, 2);
  assert.equal(headHit.ly, 3);
  assert.equal(headHit.tx, 10);
  assert.equal(headHit.ty, 11);

  const edgeHit = uvToTexelHit("head", (8 + 7.999) / 64, 1 - (8 + 7.999) / 64, false);
  assert.equal(edgeHit.face, "front");
  assert.equal(edgeHit.lx, 7);
  assert.equal(edgeHit.ly, 7);

  const slimArm = uvToTexelHit("rArm", (44 + 2.2) / 64, 1 - (20 + 5.1) / 64, true);
  assert.equal(slimArm.face, "front");
  assert.equal(slimArm.rw, 3);
  assert.equal(slimArm.lx, 2);
  assert.equal(slimArm.ly, 5);
});

test("mirrorTexelHit mirrors head across center and rightArm onto leftArm", () => {
  const headHit = uvToTexelHit("head", (8 + 1.5) / 64, 1 - (8 + 4.5) / 64, false);
  const headMirror = mirrorTexelHit(headHit, false);
  assert.equal(headMirror.partKey, "head");
  assert.equal(headMirror.face, "front");
  assert.equal(headMirror.lx, 6);
  assert.equal(headMirror.ly, 4);

  const rArmFront = uvToTexelHit("rArm", (44 + 0.5) / 64, 1 - (20 + 6.5) / 64, false);
  const lArmMirror = mirrorTexelHit(rArmFront, false);
  assert.equal(lArmMirror.partKey, "lArm");
  assert.equal(lArmMirror.face, "front");
  assert.equal(lArmMirror.lx, 3);
  assert.equal(lArmMirror.ly, 6);

  const P = parts(false);
  const [rx, ry] = rect(P.rArm, "right");
  const rArmOuter = uvToTexelHit("rArm", (rx + 0.5) / 64, 1 - (ry + 2.5) / 64, false);
  assert.equal(rArmOuter.face, "right");
  const lArmOuter = mirrorTexelHit(rArmOuter, false);
  assert.equal(lArmOuter.partKey, "lArm");
  assert.equal(lArmOuter.face, "left");
});

test("floodFillFace stays strictly inside the clicked face rectangle", () => {
  const buf = new Uint8ClampedArray(64 * 64 * 4);
  for (let i = 0; i < 64 * 64; i++) {
    buf[i * 4] = 20;
    buf[i * 4 + 1] = 80;
    buf[i * 4 + 2] = 200;
    buf[i * 4 + 3] = 255;
  }
  const bodyFront = uvToTexelHit("body", (20 + 3.5) / 64, 1 - (20 + 4.5) / 64, false);
  assert.equal(floodFillFace(buf, bodyFront, [220, 30, 30, 255]), true);
  assert.equal(buf[(24 * 64 + 23) * 4], 220);
  assert.equal(buf[(24 * 64 + 19) * 4], 20);
  assert.equal(buf[(24 * 64 + 19) * 4 + 2], 200);
});

test("overlayToBaseTexel maps headOverlay pixel to matching head base pixel", () => {
  const ovHit = uvToTexelHit("headO", (40 + 2.5) / 64, 1 - (8 + 4.5) / 64, false);
  assert.equal(ovHit.face, "front");
  const base = overlayToBaseTexel(ovHit, false);
  assert.equal(base.tx, 10);
  assert.equal(base.ty, 12);
});
