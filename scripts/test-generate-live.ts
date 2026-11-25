import assert from "node:assert/strict";
import test from "node:test";
import type { Env } from "../worker/types.ts";
import { backendMode, hasOpenAiImage, hasWorkersAi } from "../worker/types.ts";
import {
  COMPAT_IMAGE_QUALITY,
  COMPAT_IMAGE_SIZE,
  COMPAT_OUTPUT_FORMAT,
  DEFAULT_IMAGE_BASE_URL,
  DEFAULT_IMAGE_MODEL,
  IMAGE_REMIX_UNAVAILABLE,
  assertSafeHttpsImageUrl,
  buildCompatibleGenerationsBody,
  extractImageUsage,
  firstCompatibleImageRef,
  generationsUrl,
  imageBaseUrl,
  imageModel,
  isOpenAiBillingError,
  isOpenAiSafetyBlock,
  isOpenAiVerificationOrAuth,
  isTransientOpenAiFailure,
  normalizeCompatibleApiKey,
  selectImageProvider,
} from "../worker/generate-live.ts";

function envOf(partial: Record<string, unknown> = {}): Env {
  return { ASSETS: {}, DB: {}, ...partial } as Env;
}

test("compatible secret present selects the gateway over Workers AI Flux", () => {
  const both = envOf({ OPENAI_API_KEY: "test-openai-key", AI: { run: async () => ({}) } });
  assert.equal(hasOpenAiImage(both), true);
  assert.equal(hasWorkersAi(both), true);
  assert.equal(selectImageProvider(both), "compatible");
  assert.equal(backendMode(both), "live");
});

test("IMAGE_GEN_API_KEY aliases OPENAI_API_KEY for the live switch", () => {
  const aliased = envOf({ IMAGE_GEN_API_KEY: "test-openai-alias" });
  assert.equal(hasOpenAiImage(aliased), true);
  assert.equal(selectImageProvider(aliased), "compatible");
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

test("default base, model, generations URL, and request body match the reference", () => {
  assert.equal(imageBaseUrl({}), DEFAULT_IMAGE_BASE_URL);
  assert.equal(imageBaseUrl({ IMAGE_BASE_URL: " https://example.invalid/v1/ " }), "https://example.invalid/v1");
  assert.equal(imageModel({}), DEFAULT_IMAGE_MODEL);
  assert.equal(imageModel({ IMAGE_MODEL: " gpt-image-2 " }), "gpt-image-2");
  assert.equal(DEFAULT_IMAGE_BASE_URL, "https://zapi.deuo.top/v1");
  assert.equal(DEFAULT_IMAGE_MODEL, "gpt-image-2");
  assert.equal(generationsUrl(DEFAULT_IMAGE_BASE_URL), "https://zapi.deuo.top/v1/images/generations");
  assert.equal(generationsUrl("https://zapi.deuo.top/v1/"), "https://zapi.deuo.top/v1/images/generations");
  const body = buildCompatibleGenerationsBody(DEFAULT_IMAGE_MODEL, "a red apple");
  assert.deepEqual(body, {
    model: "gpt-image-2",
    prompt: "a red apple",
    size: "auto",
    quality: "auto",
    output_format: "png",
  });
  assert.equal(body.size, COMPAT_IMAGE_SIZE);
  assert.equal(body.quality, COMPAT_IMAGE_QUALITY);
  assert.equal(body.output_format, COMPAT_OUTPUT_FORMAT);
  assert.equal("safety_identifier" in body, false);
  assert.equal("n" in body, false);
  assert.notEqual(body.model, "gpt-image-2.5-flare");
  assert.notEqual(body.model, "gpt-image-2.5-sunburst");
  assert.notEqual(body.model, "gpt-image-2.6-flare");
});

test("normalizeCompatibleApiKey strips Bearer and rejects whitespace or non-ASCII", () => {
  assert.equal(normalizeCompatibleApiKey("  Bearer test-openai-key  "), "test-openai-key");
  assert.throws(() => normalizeCompatibleApiKey(""), /invalid_api_key/);
  assert.throws(() => normalizeCompatibleApiKey("test openai key"), /invalid_api_key/);
  assert.throws(() => normalizeCompatibleApiKey("test-openai-key\textra"), /invalid_api_key/);
});

test("transient 5xx/timeout can fall back; auth, region, billing, and safety cannot", () => {
  assert.equal(isTransientOpenAiFailure(502, "Bad gateway"), true);
  assert.equal(isTransientOpenAiFailure(503, "unavailable"), true);
  assert.equal(isTransientOpenAiFailure(undefined, "timeout"), true);
  assert.equal(isTransientOpenAiFailure(401, "Unauthorized"), false);
  assert.equal(isTransientOpenAiFailure(403, "unsupported_country_region_territory"), false);
  assert.equal(isTransientOpenAiFailure(403, "Country, region, or territory not supported"), false);
  assert.equal(isTransientOpenAiFailure(429, "insufficient_quota"), false);
  assert.equal(isOpenAiVerificationOrAuth(401, "invalid api key"), true);
  assert.equal(isOpenAiVerificationOrAuth(403, "request_forbidden"), true);
  assert.equal(isOpenAiBillingError(429, "You exceeded your current quota"), true);
  assert.equal(isOpenAiSafetyBlock("Your request was rejected as a result of our safety system"), true);
});

test("SSRF guard allows public HTTPS and rejects private, metadata, and http URLs", () => {
  const ok = assertSafeHttpsImageUrl("https://cdn.example.com/images/a.png");
  assert.equal(ok.protocol, "https:");
  assert.equal(ok.hostname, "cdn.example.com");
  const blocked = [
    "http://cdn.example.com/a.png",
    "https://localhost/a.png",
    "https://127.0.0.1/a.png",
    "https://10.0.0.5/a.png",
    "https://192.168.1.10/a.png",
    "https://169.254.169.254/latest/meta-data/",
    "https://metadata.google.internal/",
    "https://user:pass@cdn.example.com/a.png",
    "https://[::1]/a.png",
  ];
  for (const url of blocked) {
    assert.throws(() => assertSafeHttpsImageUrl(url), /Only HTTPS image URLs/);
  }
});

test("compatible response prefers b64_json and otherwise accepts a url", () => {
  assert.deepEqual(firstCompatibleImageRef({ data: [{ b64_json: "YWJj", url: "https://cdn.example.com/a.png" }] }), {
    kind: "b64",
    value: "YWJj",
  });
  assert.deepEqual(firstCompatibleImageRef({ data: [{ url: "https://cdn.example.com/a.png" }] }), {
    kind: "url",
    value: "https://cdn.example.com/a.png",
  });
  assert.throws(() => firstCompatibleImageRef({ data: [{}] }), /unexpected_model_result/);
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

test("image/remix are unavailable on the compatible path while the secret is present", async () => {
  const { generateLiveSkin } = await import("../worker/generate-live.ts");
  const env = envOf({ OPENAI_API_KEY: "test-openai-key", AI: { run: async () => ({}) } });
  await assert.rejects(
    generateLiveSkin(env, { source: "image", prompt: "a character", model: "classic", upload: new Uint8Array([1, 2, 3]) }),
    (err: unknown) => err instanceof Error && err.message === IMAGE_REMIX_UNAVAILABLE,
  );
  await assert.rejects(
    generateLiveSkin(env, { source: "remix", prompt: "a variation", model: "classic", remixSkin: new Uint8Array([1, 2, 3]) }),
    (err: unknown) => err instanceof Error && err.message === IMAGE_REMIX_UNAVAILABLE,
  );
});
