import assert from "node:assert/strict";
import test from "node:test";
import type { Env } from "../worker/types.ts";
import { backendMode, hasOpenAiImage, hasWorkersAi } from "../worker/types.ts";
import {
  OPENAI_EDIT_MODEL,
  OPENAI_EDIT_MODEL_SIBLING,
  OPENAI_TEXT_MODEL,
  OPENAI_TEXT_MODEL_SIBLING,
  SHUTDOWN_OPENAI_IMAGE_MODELS,
  extractImageUsage,
  isOpenAiBillingError,
  isOpenAiSafetyBlock,
  isOpenAiUnknownModel,
  isOpenAiVerificationOrAuth,
  isShutdownOpenAiModel,
  isTransientOpenAiFailure,
  preferredOpenAiModels,
  safetyIdentifierForSubject,
  selectImageProvider,
} from "../worker/generate-live.ts";

function envOf(partial: Record<string, unknown> = {}): Env {
  return { ASSETS: {}, DB: {}, ...partial } as Env;
}

test("OpenAI secret present selects openai over Workers AI Flux", () => {
  const both = envOf({ OPENAI_API_KEY: "test-openai-key", AI: { run: async () => ({}) } });
  assert.equal(hasOpenAiImage(both), true);
  assert.equal(hasWorkersAi(both), true);
  assert.equal(selectImageProvider(both), "openai");
  assert.equal(backendMode(both), "live");
});

test("IMAGE_GEN_API_KEY aliases OPENAI_API_KEY for the live switch", () => {
  const aliased = envOf({ IMAGE_GEN_API_KEY: "test-openai-alias" });
  assert.equal(hasOpenAiImage(aliased), true);
  assert.equal(selectImageProvider(aliased), "openai");
  assert.equal(backendMode(aliased), "live");
});

test("Workers AI alone stays live on Flux; neither binding is stub", () => {
  const fluxOnly = envOf({ AI: { run: async () => ({}) } });
  assert.equal(hasOpenAiImage(fluxOnly), false);
  assert.equal(selectImageProvider(fluxOnly), "workers_ai");
  assert.equal(backendMode(fluxOnly), "live");

  const empty = envOf({ OPENAI_API_KEY: "  ", IMAGE_GEN_API_KEY: "" });
  assert.equal(hasOpenAiImage(empty), false);
  assert.equal(selectImageProvider(empty), "none");
  assert.equal(backendMode(empty), "stub");
});

test("preferred models are 2.5 Flare/Sunburst with 2.6 siblings, never shutdown ids", () => {
  const text = preferredOpenAiModels("text");
  const image = preferredOpenAiModels("image");
  const remix = preferredOpenAiModels("remix");
  assert.equal(text.primary, OPENAI_TEXT_MODEL);
  assert.equal(text.sibling, OPENAI_TEXT_MODEL_SIBLING);
  assert.equal(image.primary, OPENAI_EDIT_MODEL);
  assert.equal(image.sibling, OPENAI_EDIT_MODEL_SIBLING);
  assert.deepEqual(remix, image);
  assert.equal(text.primary, "gpt-image-2.5-flare");
  assert.equal(image.primary, "gpt-image-2.5-sunburst");
  for (const id of [text.primary, text.sibling, image.primary, image.sibling]) {
    assert.equal(isShutdownOpenAiModel(id), false);
  }
  for (const banned of SHUTDOWN_OPENAI_IMAGE_MODELS) {
    assert.equal(isShutdownOpenAiModel(banned), true);
  }
});

test("transient 5xx/timeout can fall back; auth, billing, and safety cannot", () => {
  assert.equal(isTransientOpenAiFailure(502, "Bad gateway"), true);
  assert.equal(isTransientOpenAiFailure(503, "unavailable"), true);
  assert.equal(isTransientOpenAiFailure(undefined, "timeout"), true);
  assert.equal(isTransientOpenAiFailure(401, "Unauthorized"), false);
  assert.equal(isTransientOpenAiFailure(403, "organization verification required"), false);
  assert.equal(isTransientOpenAiFailure(429, "insufficient_quota"), false);
  assert.equal(isOpenAiVerificationOrAuth(401, "invalid api key"), true);
  assert.equal(isOpenAiVerificationOrAuth(403, "Verify your organization to use this model"), true);
  assert.equal(isOpenAiBillingError(429, "You exceeded your current quota"), true);
  assert.equal(isOpenAiSafetyBlock("Your request was rejected as a result of our safety system"), true);
  assert.equal(isOpenAiUnknownModel(404, "model_not_found"), true);
  assert.equal(isOpenAiUnknownModel(400, "Hello"), false);
});

test("safety_identifier is a 64-char hash and does not contain the subject or an email", async () => {
  const subject = "guest-subject-12345";
  const email = "person@example.com";
  const hashed = await safetyIdentifierForSubject(subject);
  assert.equal(hashed.length, 64);
  assert.match(hashed, /^[a-f0-9]{64}$/);
  assert.equal(hashed.includes(subject), false);
  assert.equal(hashed.includes(email), false);
  const other = await safetyIdentifierForSubject("someone-else");
  assert.notEqual(hashed, other);
  assert.equal(await safetyIdentifierForSubject(subject), hashed);
});

test("extractImageUsage copies numeric token fields only", () => {
  const usage = extractImageUsage({
    usage: {
      input_tokens: 12,
      output_tokens: 1050,
      total_tokens: 1062,
      input_tokens_details: { text_tokens: 12, image_tokens: 0 },
      output_tokens_details: { image_tokens: 1050 },
      ignored: "nope",
    },
  });
  assert.deepEqual(usage, {
    input_tokens: 12,
    output_tokens: 1050,
    total_tokens: 1062,
    input_tokens_details: { text_tokens: 12, image_tokens: 0 },
    output_tokens_details: { image_tokens: 1050 },
  });
  assert.equal(extractImageUsage({}), undefined);
});
