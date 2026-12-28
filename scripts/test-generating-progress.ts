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
  generatingStageFromServer,
  generatingStageIndex,
  generatingStatusCopy,
  resolveGeneratingStageIndex,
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
  assert.equal(generatingStageIndex(1, "text"), 1);
  assert.equal(generatingStageIndex(3, "text"), 2);
  assert.equal(generatingStageIndex(6, "text"), 3);
  assert.equal(generatingStageIndex(0, "image"), 0);
  assert.equal(generatingStageIndex(2, "image"), 1);
  assert.equal(generatingStageIndex(10, "image"), 2);
  assert.equal(generatingStageIndex(18, "image"), 3);
  assert.match(generatingStatusCopy(0, "text"), /description/i);
  assert.doesNotMatch(generatingStatusCopy(0, "text"), /photo|image/i);
  assert.match(generatingStatusCopy(5, "text"), /5–10 seconds/);
  assert.match(generatingStatusCopy(0, "image"), /image/i);
  assert.match(generatingStatusCopy(5, "image"), /15–25 seconds/i);
  assert.match(GENERATING_REFUND_NOTE, /refunded/i);
  assert.equal(GENERATING_TIPS.length, 4);
});

test("real server progress overrides timer and never falsely jumps to Final review", () => {
  assert.equal(generatingStageFromServer("preparing"), 0);
  assert.equal(generatingStageFromServer("analyzing"), 1);
  assert.equal(generatingStageFromServer("rendering"), 2);
  assert.equal(generatingStageFromServer("reviewing"), 3);
  assert.equal(generatingStageFromServer(null), null);

  // Without server confirmation, elapsed 40s must stay capped at Step 2 (index 1), never jumping to Final review (3).
  assert.equal(resolveGeneratingStageIndex(40, "image", null), 1);
  // With server confirmation, stays honestly on Step 2 while analyzing at 40s, then jumps to 2/3 when server advances.
  assert.equal(resolveGeneratingStageIndex(40, "image", "analyzing"), 1);
  assert.equal(resolveGeneratingStageIndex(41, "image", "rendering"), 2);
  assert.equal(resolveGeneratingStageIndex(42, "image", "reviewing"), 3);
  assert.match(generatingStatusCopy(30, "image", "analyzing"), /45 seconds/i);
  assert.match(generatingStatusCopy(30, "image", "rendering"), /64×64/i);
  assert.match(generatingStatusCopy(30, "image", "reviewing"), /quality/i);
});
