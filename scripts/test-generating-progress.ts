import assert from "node:assert/strict";
import test from "node:test";
import {
  GENERATING_COPY_LONGER,
  GENERATING_COPY_LONGER_AT,
  GENERATING_COPY_PREPARING,
  GENERATING_COPY_STILL_WORKING,
  GENERATING_COPY_STILL_WORKING_AT,
  GENERATING_COPY_WAITING,
  GENERATING_COPY_WAITING_AT,
  formatElapsed,
  generatingCopyForElapsed,
} from "../src/lib/generating-progress.ts";

test("formatElapsed uses unpadded minutes and zero-padded seconds", () => {
  assert.equal(formatElapsed(0), "0:00");
  assert.equal(formatElapsed(12), "0:12");
  assert.equal(formatElapsed(45), "0:45");
  assert.equal(formatElapsed(75), "1:15");
  assert.equal(formatElapsed(120), "2:00");
  assert.equal(formatElapsed(-3), "0:00");
});

test("generating copy changes at 0s, 2s, 45s, and 120s", () => {
  assert.equal(GENERATING_COPY_WAITING_AT, 2);
  assert.equal(GENERATING_COPY_STILL_WORKING_AT, 45);
  assert.equal(GENERATING_COPY_LONGER_AT, 120);
  assert.equal(generatingCopyForElapsed(0), GENERATING_COPY_PREPARING);
  assert.equal(generatingCopyForElapsed(1), GENERATING_COPY_PREPARING);
  assert.equal(generatingCopyForElapsed(2), GENERATING_COPY_WAITING);
  assert.equal(generatingCopyForElapsed(44), GENERATING_COPY_WAITING);
  assert.equal(generatingCopyForElapsed(45), GENERATING_COPY_STILL_WORKING);
  assert.equal(generatingCopyForElapsed(119), GENERATING_COPY_STILL_WORKING);
  assert.equal(generatingCopyForElapsed(120), GENERATING_COPY_LONGER);
  assert.equal(generatingCopyForElapsed(180), GENERATING_COPY_LONGER);
  assert.equal(GENERATING_COPY_PREPARING, "正在准备你的图片…");
  assert.equal(GENERATING_COPY_WAITING, "正在等待模型设计，通常大约需要一分钟。");
  assert.equal(GENERATING_COPY_STILL_WORKING, "仍在生成这张皮肤，请留在本页。");
  assert.equal(GENERATING_COPY_LONGER, "这次比平时更久，请留在本页。");
});
