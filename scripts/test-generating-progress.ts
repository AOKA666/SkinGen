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
  GENERATING_REFUND_NOTE,
  GENERATING_STAGES_IMAGE,
  GENERATING_STAGES_TEXT,
  GENERATING_TIPS,
  formatElapsed,
  generatingCopyForElapsed,
  generatingStageIndex,
  generatingStatusCopy,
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
  assert.equal(GENERATING_COPY_PREPARING, "Preparing your photo…");
  assert.equal(GENERATING_COPY_WAITING, "Waiting for the image model. This usually takes about a minute.");
  assert.equal(GENERATING_COPY_STILL_WORKING, "Still working on this skin. Stay on this page.");
  assert.equal(GENERATING_COPY_LONGER, "This is taking longer than usual. Stay on this page.");
});

test("staged progress distinguishes text vs image modes and advances monotonically", () => {
  assert.equal(GENERATING_STAGES_TEXT.length, 4);
  assert.equal(GENERATING_STAGES_IMAGE.length, 4);
  assert.equal(generatingStageIndex(0, "text"), 0);
  assert.equal(generatingStageIndex(2, "text"), 1);
  assert.equal(generatingStageIndex(6, "text"), 2);
  assert.equal(generatingStageIndex(10, "text"), 3);
  assert.equal(generatingStageIndex(0, "image"), 0);
  assert.equal(generatingStageIndex(3, "image"), 1);
  assert.equal(generatingStageIndex(25, "image"), 2);
  assert.equal(generatingStageIndex(50, "image"), 3);
  assert.match(generatingStatusCopy(0, "text"), /description/i);
  assert.doesNotMatch(generatingStatusCopy(0, "text"), /photo|image/i);
  assert.match(generatingStatusCopy(5, "text"), /10–20 seconds/);
  assert.match(generatingStatusCopy(0, "image"), /image/i);
  assert.match(generatingStatusCopy(5, "image"), /about a minute/i);
  assert.match(GENERATING_REFUND_NOTE, /refunded/i);
  assert.equal(GENERATING_TIPS.length, 4);
});
