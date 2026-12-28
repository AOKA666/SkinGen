import assert from "node:assert/strict";
import test from "node:test";
import type { Env } from "../worker/types.ts";
import { backendMode, hasOpenAiImage, hasWorkersAi } from "../worker/types.ts";
import { decodePng, encodePng, isAnimatedWebp, type RgbaImage } from "../worker/image-codec.ts";
import { sniffImage } from "../worker/png.ts";
import { WEBP_ANIMATED_MESSAGE, WEBP_UNREADABLE_MESSAGE } from "../worker/webp-decode.ts";
import {
  COMPAT_IMAGE_QUALITY,
  COMPAT_IMAGE_SIZE,
  COMPAT_OUTPUT_FORMAT,
  DEFAULT_IMAGE_BASE_URL,
  DEFAULT_IMAGE_MODEL,
  IMAGE_REMIX_UNAVAILABLE,
  REF_MAX,
  WEBP_OLD_INPUT_CAP_MESSAGE,
  prepareReference,
  assertSafeHttpsImageUrl,
  buildCompatibleEditsFields,
  buildCompatibleGenerationsBody,
  buildCompatibleImagePrompt,
  buildPrompt,
  GENERATED_PREFIX,
  persistGeneratedModelOutput,
  editsUrl,
  extractImageUsage,
  firstCompatibleImageRef,
  generationsUrl,
  imageBaseUrl,
  imageModel,
  CompatibleImageError,
  OUTPUT_FLAGGED_USER_MESSAGE,
  isCompatibleOutputFlagged,
  isOpenAiBillingError,
  isOpenAiSafetyBlock,
  isOpenAiVerificationOrAuth,
  isTransientOpenAiFailure,
  normalizeCompatibleApiKey,
  persistFailedModelOutput,
  referenceFilename,
  selectImageProvider,
  userFacingGenerateError,
} from "../worker/generate-live.ts";
import { PackingFailure, convertModelImageToSkin } from "../worker/skin-uv.ts";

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

test("edits URL, multipart fields, and image prompt match the documented compatible shape", () => {
  assert.equal(editsUrl(DEFAULT_IMAGE_BASE_URL), "https://zapi.deuo.top/v1/images/edits");
  assert.equal(editsUrl("https://zapi.deuo.top/v1/"), "https://zapi.deuo.top/v1/images/edits");
  assert.notEqual(editsUrl(), generationsUrl());
  assert.equal(referenceFilename("image/jpeg"), "reference.jpg");
  assert.equal(referenceFilename("image/webp"), "reference.webp");
  assert.equal(referenceFilename("image/png"), "reference.png");
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const fields = buildCompatibleEditsFields(DEFAULT_IMAGE_MODEL, "front-view character", {
    bytes,
    type: "image/png",
  });
  assert.deepEqual(fields.map((f) => f.name), ["model", "prompt", "size", "quality", "output_format", "image"]);
  const byName = Object.fromEntries(fields.map((f) => [f.name, f]));
  assert.equal(byName.model.value, "gpt-image-2");
  assert.equal(byName.prompt.value, "front-view character");
  assert.equal(byName.size.value, "auto");
  assert.equal(byName.quality.value, "auto");
  assert.equal(byName.output_format.value, "png");
  assert.equal(byName.image.filename, "reference.png");
  assert.equal(byName.image.type, "image/png");
  assert.equal(byName.image.value, bytes);
  assert.equal(fields.filter((f) => f.filename || f.value instanceof Uint8Array).length, 1);
  assert.equal(fields.some((f) => f.name === "input_image_0" || f.name === "image[]"), false);

  const emptyPrompt = buildCompatibleImagePrompt({ model: "classic", prompt: "   " });
  assert.match(emptyPrompt, /official 64x64 UV layout/i);
  assert.match(emptyPrompt, /unfolded game texture map/i);
  assert.match(emptyPrompt, /attached image/i);
  assert.match(emptyPrompt, /UV islands/i);
  assert.doesNotMatch(emptyPrompt, /front view only/i);
  assert.doesNotMatch(emptyPrompt, /do not draw an unfolded UV chart/i);
  assert.doesNotMatch(emptyPrompt, /根据图片生成一个MC皮肤效果/);
  assert.doesNotMatch(emptyPrompt, /Reference image 0/);
  assert.match(emptyPrompt, /Classic 4-pixel-wide sleeves/);
  assert.match(emptyPrompt, /head-and-shoulders|complete body/i);
  assert.match(emptyPrompt, /selfie|close-up/i);
  const withNote = buildCompatibleImagePrompt({ model: "slim", prompt: "a red scarf" });
  assert.match(withNote, /Character note from the user: a red scarf/);
  assert.match(withNote, /Slim 3-pixel-wide sleeves/);
  assert.match(withNote, /official 64x64 UV layout/i);
  assert.doesNotMatch(withNote, /根据图片生成一个MC皮肤效果/);
  const textPrompt = buildPrompt({ source: "text", model: "classic", prompt: "a red apple" });
  assert.match(textPrompt, /official 64x64 UV layout/i);
  assert.match(textPrompt, /unfolded game texture map/i);
  assert.match(textPrompt, /Paint this character onto those UV islands: a red apple/);
  assert.doesNotMatch(textPrompt, /front view only/i);
});

function solidPng(width: number, height: number, r: number, g: number, b: number): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 255;
  }
  return encodePng({ width, height, data } as RgbaImage);
}

/** Packable front-view figure on a light square, used as a fake model result. */
function frontViewPng(size = 128): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = 248;
    data[i * 4 + 1] = 244;
    data[i * 4 + 2] = 234;
    data[i * 4 + 3] = 255;
  }
  const fill = (x: number, y: number, w: number, h: number, r: number, g: number, b: number) => {
    for (let yy = 0; yy < h; yy++) {
      for (let xx = 0; xx < w; xx++) {
        const i = ((y + yy) * size + (x + xx)) * 4;
        data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
      }
    }
  };
  const cx = Math.floor(size / 2);
  const charH = Math.floor(size * 0.86);
  const charW = Math.floor(charH / 2);
  const x0 = cx - Math.floor(charW / 2);
  const y0 = Math.floor((size - charH) / 2);
  const unit = charW / 16;
  const rct = (sx: number, sy: number, sw: number, sh: number, r: number, g: number, b: number) => {
    fill(Math.round(x0 + sx * unit), Math.round(y0 + sy * unit), Math.max(1, Math.round(sw * unit)), Math.max(1, Math.round(sh * unit)), r, g, b);
  };
  rct(4, 0, 8, 3, 200, 32, 32); // hat
  rct(4, 3, 8, 5, 220, 176, 128); // face
  rct(5, 4, 2, 2, 30, 20, 16);
  rct(9, 4, 2, 2, 30, 20, 16);
  rct(4, 8, 8, 12, 36, 90, 160); // shirt
  rct(0, 8, 4, 12, 220, 176, 128); // arms
  rct(12, 8, 4, 12, 220, 176, 128);
  rct(4, 20, 4, 12, 50, 50, 70);
  rct(8, 20, 4, 12, 50, 50, 70);
  return encodePng({ width: size, height: size, data } as RgbaImage);
}

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

test("source=image posts DeepSeek vision Chat Completions for the same parameter schema, not zapi /responses or /images/edits", async () => {
  const { generateLiveSkin } = await import("../worker/generate-live.ts");
  const upload = solidPng(32, 48, 200, 160, 120);
  const seen: Array<{ url: string; contentType: string; body: string; headerNames: string[] }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = init?.body;
    const body = typeof raw === "string" ? raw : raw instanceof Uint8Array ? new TextDecoder().decode(raw) : "";
    const headers = new Headers(init?.headers);
    seen.push({
      url: String(input),
      contentType: headers.get("content-type") || "",
      body,
      headerNames: [...headers.keys()].map((k) => k.toLowerCase()).sort(),
    });
    return new Response(
      JSON.stringify({
        model: "deepseek-flash",
        choices: [{
          message: {
            content: JSON.stringify({
              slim: true,
              skin: "#f6d3bd",
              top: { style: "sailor", color: "#eef0f8", accent: "#1f4d9a", extra: "#c62d2d" },
              bottom: { style: "skirt", color: "#1f4d9a" },
            }),
          },
        }],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;
  try {
    const env = envOf({
      OPENAI_API_KEY: "test-openai-key",
      DEEPSEEK_API_KEY: "test-deepseek-key",
      DEEPSEEK_VISION_MODEL: "deepseek-flash",
    });
    const result = await generateLiveSkin(env, { source: "image", prompt: "sailor look", model: "classic", upload });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, "https://api.deepseek.com/chat/completions");
    assert.match(seen[0].contentType, /application\/json/);
    assert.doesNotMatch(seen[0].url, /zapi\.deuo\.top|\/responses|images\/edits|images\/generations|api\.openai\.com/);
    assert.deepEqual(seen[0].headerNames, ["authorization", "content-type"]);
    const payload = JSON.parse(seen[0].body) as {
      model: string;
      messages: Array<{ role: string; content: unknown }>;
      store?: unknown;
      input?: unknown;
    };
    assert.equal(payload.model, "deepseek-flash");
    assert.equal(payload.messages[0].role, "user");
    assert.equal(Array.isArray(payload.messages[0].content), true);
    const parts = payload.messages[0].content as Array<{ type: string; text?: string; image_url?: { url: string } }>;
    assert.equal(parts[0].type, "text");
    assert.match(String(parts[0].text), /JSON object/);
    assert.equal(parts[1].type, "image_url");
    assert.match(String(parts[1].image_url?.url), /^data:image\/png;base64,/);
    assert.equal("store" in payload, false);
    assert.equal("input" in payload, false);
    assert.equal(result.method, "param");
    // The requested arm width overrides the model's slim guess.
    assert.equal(result.skin_model, "classic");
    assert.equal(decodePng(result.png).data[(18 * 64 + 51) * 4 + 3], 255);
    assert.ok(result.png.byteLength > 0);
    assert.equal(result.fallback, undefined);
    assert.equal(result.relay?.endpoint, "POST /chat/completions");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("compatible remix stays unavailable; text uses DeepSeek POST /chat/completions", async () => {
  const { generateLiveSkin } = await import("../worker/generate-live.ts");
  const env = envOf({
    OPENAI_API_KEY: "test-openai-key",
    DEEPSEEK_API_KEY: "test-deepseek-key",
    AI: { run: async () => ({}) },
  });
  await assert.rejects(
    generateLiveSkin(env, { source: "remix", prompt: "a variation", model: "classic", remixSkin: new Uint8Array([1, 2, 3]) }),
    (err: unknown) => err instanceof Error && err.message === IMAGE_REMIX_UNAVAILABLE,
  );
  const seen: Array<{ url: string; body: string; headerNames: string[] }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = typeof init?.body === "string" ? init.body : "";
    const headers = new Headers(init?.headers);
    seen.push({ url: String(input), body, headerNames: [...headers.keys()].map((k) => k.toLowerCase()).sort() });
    return new Response(JSON.stringify({
      model: "deepseek-chat",
      choices: [{ message: { content: JSON.stringify({ slim: false, skin: "#c98f66", top: { style: "jacket", color: "#7a4a2a", accent: "#e8dcc0" }, bottom: { style: "jeans", color: "#3a4a63" }, shoes: { style: "boot", color: "#3a2a1e" } }) } }],
    }), { status: 200 });
  }) as typeof fetch;
  try {
    const result = await generateLiveSkin(env, { source: "text", prompt: "a red apple", model: "classic" });
    assert.deepEqual(seen.map((s) => s.url), ["https://api.deepseek.com/chat/completions"]);
    const payload = JSON.parse(seen[0]!.body) as { model: string; messages: Array<{ role: string; content: string }>; store?: unknown; input?: unknown };
    assert.equal(payload.model, "deepseek-chat");
    assert.equal(payload.messages[0].role, "user");
    assert.match(payload.messages[0].content, /只输出一个 JSON 对象/);
    assert.doesNotMatch(payload.messages[0].content, /unfolded game texture map/i);
    assert.equal("store" in payload, false);
    assert.equal("input" in payload, false);
    assert.deepEqual(seen[0]!.headerNames, ["authorization", "content-type"]);
    assert.equal(result.method, "param");
    assert.ok(result.png.byteLength > 0);
    assert.equal(result.skin_model, "classic");
  } finally {
    globalThis.fetch = originalFetch;
  }
});



import { mkdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const WEB_P_FIXTURE_DIR = join(tmpdir(), "skingen-webp-fixtures-2026-11-26");

function buildWebpFixtures(): {
  largeWebp: Uint8Array;
  phoneWebp: Uint8Array;
  smallWebp: Uint8Array;
  largePng: Uint8Array;
  largeJpeg: Uint8Array;
  tallJpeg: Uint8Array;
  animatedWebp: Uint8Array;
  garbageWebp: Uint8Array;
} {
  mkdirSync(WEB_P_FIXTURE_DIR, { recursive: true });
  const script = join(dirname(fileURLToPath(import.meta.url)), "make-webp-fixtures.py");
  const run = spawnSync("python3", [script, WEB_P_FIXTURE_DIR], { encoding: "utf8" });
  if (run.status !== 0) {
    throw new Error(`fixture script failed: ${run.stderr || run.stdout}`);
  }
  // RIFF/WEBP sniffable but not a decodable still image.
  const garbage = new Uint8Array(64);
  garbage.set(new TextEncoder().encode("RIFF"), 0);
  garbage[4] = 56;
  garbage.set(new TextEncoder().encode("WEBPVP8 "), 8);
  return {
    largeWebp: new Uint8Array(readFileSync(join(WEB_P_FIXTURE_DIR, "large-still.webp"))),
    phoneWebp: new Uint8Array(readFileSync(join(WEB_P_FIXTURE_DIR, "phone-still.webp"))),
    smallWebp: new Uint8Array(readFileSync(join(WEB_P_FIXTURE_DIR, "small-still.webp"))),
    largePng: new Uint8Array(readFileSync(join(WEB_P_FIXTURE_DIR, "large.png"))),
    largeJpeg: new Uint8Array(readFileSync(join(WEB_P_FIXTURE_DIR, "large.jpeg"))),
    tallJpeg: new Uint8Array(readFileSync(join(WEB_P_FIXTURE_DIR, "tall-still.jpeg"))),
    animatedWebp: new Uint8Array(readFileSync(join(WEB_P_FIXTURE_DIR, "animated.webp"))),
    garbageWebp: garbage,
  };
}

function fittedSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, REF_MAX / width, REF_MAX / height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

test("WebP wider than 512px is decoded, fitted to REF_MAX, and re-encoded as PNG", async () => {
  const fixtures = buildWebpFixtures();
  assert.equal(sniffImage(fixtures.largeWebp), "webp");
  assert.ok(fixtures.largeWebp.byteLength < 8_388_608, "fixture stays under the 8MB upload cap");
  assert.ok(fixtures.largeWebp.byteLength > 20_000);
  const out = await prepareReference(fixtures.largeWebp);
  assert.equal(out.type, "image/png");
  const png = decodePng(out.bytes);
  const expected = fittedSize(1024, 768);
  assert.equal(png.width, expected.width);
  assert.equal(png.height, expected.height);
  assert.ok(png.width <= REF_MAX && png.height <= REF_MAX);
  assert.ok(png.width < 512 && png.height < 512);
  const at = (img: typeof png, x: number, y: number) => img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 3);
  const marker = at(png, 8, 8);
  assert.ok(marker[0] > 180 && marker[1] < 80 && marker[2] < 80, `marker was ${[...marker]}`);
});

test("already-small WebP is still decoded and re-encoded as PNG without the old cap error", async () => {
  const fixtures = buildWebpFixtures();
  const out = await prepareReference(fixtures.smallWebp);
  assert.equal(out.type, "image/png");
  const png = decodePng(out.bytes);
  assert.equal(png.width, 200);
  assert.equal(png.height, 180);
  const i = (8 * png.width + 8) * 4;
  assert.ok(png.data[i] > 180 && png.data[i + 1] < 80 && png.data[i + 2] < 80, `small marker was ${[png.data[i], png.data[i + 1], png.data[i + 2]]}`);
});

test("PNG and JPEG still fit to REF_MAX and re-encode as PNG", async () => {
  const fixtures = buildWebpFixtures();
  const expected = fittedSize(1024, 768);
  const pngOut = await prepareReference(fixtures.largePng);
  assert.equal(pngOut.type, "image/png");
  const fromPng = decodePng(pngOut.bytes);
  assert.equal(fromPng.width, expected.width);
  assert.equal(fromPng.height, expected.height);
  const jpegOut = await prepareReference(fixtures.largeJpeg);
  assert.equal(jpegOut.type, "image/png");
  const fromJpeg = decodePng(jpegOut.bytes);
  assert.equal(fromJpeg.width, expected.width);
  assert.equal(fromJpeg.height, expected.height);
});

test("animated and undecodable WebP fail with an honest message, not the old cap wording", async () => {
  const fixtures = buildWebpFixtures();
  assert.equal(isAnimatedWebp(fixtures.animatedWebp), true);
  assert.equal(isAnimatedWebp(fixtures.largeWebp), false);
  assert.equal(isAnimatedWebp(fixtures.smallWebp), false);
  await assert.rejects(() => prepareReference(fixtures.animatedWebp), (err: unknown) => {
    assert.ok(err instanceof Error);
    assert.equal(err.message, WEBP_ANIMATED_MESSAGE);
    assert.ok(!err.message.includes("model input cap"));
    assert.notEqual(err.message, WEBP_OLD_INPUT_CAP_MESSAGE);
    return true;
  });
  await assert.rejects(() => prepareReference(fixtures.garbageWebp), (err: unknown) => {
    assert.ok(err instanceof Error);
    assert.equal(err.message, WEBP_UNREADABLE_MESSAGE);
    assert.ok(!err.message.includes("model input cap"));
    assert.notEqual(err.message, WEBP_OLD_INPUT_CAP_MESSAGE);
    return true;
  });
});


test("synthetic still VP8 at 1192x1323 shrinks to REF_MAX on the long side and encodes PNG", async () => {
  const fixtures = buildWebpFixtures();
  assert.equal(sniffImage(fixtures.phoneWebp), "webp");
  const fourcc = String.fromCharCode(...fixtures.phoneWebp.subarray(12, 16));
  assert.equal(fourcc, "VP8 ");
  assert.equal(isAnimatedWebp(fixtures.phoneWebp), false);
  assert.ok(fixtures.phoneWebp.byteLength < 8_388_608);
  const out = await prepareReference(fixtures.phoneWebp);
  assert.equal(out.type, "image/png");
  const png = decodePng(out.bytes);
  const expected = fittedSize(1192, 1323);
  assert.equal(expected.height, REF_MAX);
  assert.equal(png.width, expected.width);
  assert.equal(png.height, expected.height);
  assert.ok(png.width <= REF_MAX && png.height <= REF_MAX);
  const i = (8 * png.width + 8) * 4;
  assert.ok(png.data[i] > 180 && png.data[i + 1] < 80 && png.data[i + 2] < 80, `phone marker was ${[png.data[i], png.data[i + 1], png.data[i + 2]]}`);
});

test("Worker webp init source does not construct WebAssembly.Module or Instance", async () => {
  const { readFileSync } = await import("node:fs");
  const { dirname, join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const workerDir = join(dirname(fileURLToPath(import.meta.url)), "../worker");
  for (const name of ["webp-decode.ts", "jpeg-decode.ts", "index.ts", "generate-live.ts"]) {
    const src = readFileSync(join(workerDir, name), "utf8");
    assert.doesNotMatch(src, /new\s+WebAssembly\.Module\s*\(/);
    assert.doesNotMatch(src, /new\s+WebAssembly\.Instance\s*\(/);
  }
});


test("1440x2677-class JPEG is decoded with wasm, fitted to REF_MAX, and re-encoded as PNG", async () => {
  const fixtures = buildWebpFixtures();
  assert.equal(sniffImage(fixtures.tallJpeg), "jpeg");
  assert.ok(fixtures.tallJpeg.byteLength < 8_388_608);
  assert.ok(fixtures.tallJpeg.byteLength > 100_000);
  const out = await prepareReference(fixtures.tallJpeg);
  assert.equal(out.type, "image/png");
  const png = decodePng(out.bytes);
  const expected = fittedSize(1440, 2677);
  assert.equal(expected.height, REF_MAX);
  assert.equal(png.width, expected.width);
  assert.equal(png.height, expected.height);
  assert.ok(png.width <= REF_MAX && png.height <= REF_MAX);
  const i = (8 * png.width + 8) * 4;
  assert.ok(png.data[i] > 180 && png.data[i + 1] < 80 && png.data[i + 2] < 80, `tall jpeg marker was ${[png.data[i], png.data[i + 1], png.data[i + 2]]}`);
});

test("tryDecodeImage does not use jpeg-js for JPEG uploads", async () => {
  const { tryDecodeImage } = await import("../worker/image-codec.ts");
  const fixtures = buildWebpFixtures();
  assert.equal(tryDecodeImage(fixtures.tallJpeg), null);
  assert.equal(tryDecodeImage(fixtures.largeJpeg), null);
});

test("persistFailedModelOutput writes model output under the job id, not an upload key", async () => {
  const stored = new Map<string, Uint8Array>();
  const bucket = {
    put: async (key: string, data: Uint8Array) => {
      stored.set(key, data instanceof Uint8Array ? data : new Uint8Array(data as ArrayBuffer));
    },
  } as unknown as R2Bucket;
  const jobId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  const flat: RgbaImage = { width: 64, height: 64, data: new Uint8Array(64 * 64 * 4) };
  for (let i = 0; i < 64 * 64; i++) {
    flat.data[i * 4] = 180;
    flat.data[i * 4 + 1] = 180;
    flat.data[i * 4 + 2] = 180;
    flat.data[i * 4 + 3] = 255;
  }
  let thrown: unknown;
  try {
    convertModelImageToSkin(flat, "classic", null, { preferPack: true });
  } catch (err) {
    thrown = err;
  }
  assert.ok(thrown instanceof PackingFailure);
  await persistFailedModelOutput(bucket, jobId, flat, thrown);
  assert.equal(stored.has(`failed-generated/${jobId}.png`), true);
  assert.equal(stored.has(`failed-generated/${jobId}-packed.png`), true);
  assert.equal([...stored.keys()].some((k) => k.startsWith("uploads/")), false);
  assert.equal([...stored.keys()].every((k) => k.startsWith("failed-generated/")), true);

  const ignored = new Map<string, Uint8Array>();
  const ignoredBucket = {
    put: async (key: string, data: Uint8Array) => {
      ignored.set(key, data);
    },
  } as unknown as R2Bucket;
  await persistFailedModelOutput(ignoredBucket, "not-a-job-id", flat, thrown);
  await persistFailedModelOutput(ignoredBucket, undefined, flat, thrown);
  assert.equal(ignored.size, 0);
});

const FLAGGED_3030 = "3030: Your output has been flagged. Please choose another prompt / input image combination";

test("3030 flagged output maps to a stable message without the raw provider text", () => {
  assert.equal(isCompatibleOutputFlagged(FLAGGED_3030), true);
  assert.equal(isCompatibleOutputFlagged("Your output has been flagged."), true);
  assert.equal(isCompatibleOutputFlagged("Please choose another prompt / input image combination"), true);
  assert.equal(isCompatibleOutputFlagged("Please choose another prompt or input image"), true);
  assert.equal(isCompatibleOutputFlagged("3030 prompt is required"), false);
  assert.equal(isCompatibleOutputFlagged("Workers AI error 3030 prompt is required"), false);
  assert.equal(isCompatibleOutputFlagged("The image model could not finish this request. Try again in a moment."), false);
  assert.equal(isTransientOpenAiFailure(400, FLAGGED_3030), false);
  assert.equal(isTransientOpenAiFailure(500, FLAGGED_3030), false);

  const fromRaw = userFacingGenerateError(new CompatibleImageError(FLAGGED_3030, 400));
  assert.equal(fromRaw, OUTPUT_FLAGGED_USER_MESSAGE);
  assert.equal(fromRaw.includes("3030"), false);
  assert.doesNotMatch(fromRaw, /flagged/i);
  assert.equal(
    fromRaw,
    "The image model blocked this result. Try a different photo, or add a short description of the character.",
  );

  const alreadyAppended = userFacingGenerateError(
    new Error(`The image model could not finish this request. Try again in a moment. (${FLAGGED_3030})`),
  );
  assert.equal(alreadyAppended, OUTPUT_FLAGGED_USER_MESSAGE);
  assert.equal(alreadyAppended.includes("3030"), false);
});


test("success-path raw parameter JSON is persisted under generated/<job_id>.json and not as an upload", async () => {
  const { generateLiveSkin, persistGeneratedModelOutput } = await import("../worker/generate-live.ts");
  const stored = new Map<string, Uint8Array>();
  const bucket = {
    put: async (key: string, data: Uint8Array) => {
      stored.set(key, data instanceof Uint8Array ? data : new Uint8Array(data as ArrayBuffer));
    },
  } as unknown as R2Bucket;
  const jobId = "12345678-aaaa-bbbb-cccc-ddddeeeeffff";
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    return new Response(JSON.stringify({ model: "deepseek-chat", choices: [{ message: { content: JSON.stringify({ slim: false, skin: "#c98f66", top: { style: "jacket", color: "#7a4a2a", accent: "#e8dcc0" }, bottom: { style: "jeans", color: "#3a4a63" }, shoes: { style: "boot", color: "#3a2a1e" } }) } }] }), { status: 200 });
  }) as typeof fetch;
  try {
    const env = envOf({ OPENAI_API_KEY: "test-openai-key", DEEPSEEK_API_KEY: "test-deepseek-key", BUCKET: bucket });
    const result = await generateLiveSkin(env, { source: "text", prompt: "a red apple", model: "classic", jobId });
    assert.equal(result.method, "param");
    assert.equal(stored.has(`${GENERATED_PREFIX}${jobId}.json`), true);
    assert.equal(stored.has(`${GENERATED_PREFIX}${jobId}.png`), false);
    assert.equal([...stored.keys()].some((k) => k.startsWith("uploads/")), false);
    assert.equal([...stored.keys()].every((k) => k === `${GENERATED_PREFIX}${jobId}.json`), true);
    const persisted = JSON.parse(new TextDecoder().decode(stored.get(`${GENERATED_PREFIX}${jobId}.json`)!)) as { format: string; spec: { slim: boolean } };
    assert.equal(persisted.format, "skingen-param-v1");
    assert.equal(persisted.spec.slim, false);
    // Legacy PNG helper still refuses a non-UUID key.
    await persistGeneratedModelOutput(bucket, "not-a-job-id", { width: 2, height: 2, data: new Uint8Array(16) });
    assert.equal(stored.has("generated/not-a-job-id.png"), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("live text and image atlas builders require hat-crown and full garment coverage", () => {
  const coverage = [
    /head-top island \(8,0\) 8x8/,
    /Do not leave the crown as bare skin or hair/,
    /official hat overlay layer/,
    /overlay top \(40,0\)/,
    /not a single stripe or belt in place of a skirt/,
    /not a small patch in place of a hat/,
    /Hair, shirts, skirts, pants, shoes/,
    /Leave body and limb overlays empty unless they are a true outer layer/,
    /Hats still go on the hat overlay/,
  ];
  const textPrompt = buildPrompt({ source: "text", model: "classic", prompt: "a girl with red hat and blue skirt" });
  const imagePrompt = buildCompatibleImagePrompt({ model: "classic", prompt: "a girl with red hat and blue skirt" });
  const fluxImagePrompt = buildPrompt({ source: "image", model: "slim", prompt: "a red scarf" });
  for (const prompt of [textPrompt, imagePrompt, fluxImagePrompt]) {
    assert.match(prompt, /official 64x64 UV layout/i);
    assert.match(prompt, /unfolded game texture map/i);
    assert.doesNotMatch(prompt, /front view only/i);
    for (const re of coverage) assert.match(prompt, re);
  }
  assert.match(textPrompt, /Paint this character onto those UV islands: a girl with red hat and blue skirt/);
  assert.match(textPrompt, /Classic 4-pixel-wide sleeves/);
  assert.match(imagePrompt, /attached image/i);
  assert.match(fluxImagePrompt, /Slim 3-pixel-wide sleeves/);
});

test("transient DeepSeek Chat Completions failure does not fall back to Flux or the retired atlas path", async () => {
  const { generateLiveSkin } = await import("../worker/generate-live.ts");
  const { PARAM_MODEL_UNAVAILABLE } = await import("../worker/generate-params.ts");
  const captured: string[] = [];
  const env = envOf({
    OPENAI_API_KEY: "test-openai-key",
    DEEPSEEK_API_KEY: "test-deepseek-key",
    AI: {
      run: async (_model: string, input: { multipart: { body: ReadableStream; contentType: string } }) => {
        const buf = new Uint8Array(await new Response(input.multipart.body).arrayBuffer());
        captured.push(new TextDecoder().decode(buf));
        return frontViewPng(128);
      },
    },
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ error: { message: "Bad gateway" } }), { status: 502 })) as typeof fetch;
  try {
    await assert.rejects(
      generateLiveSkin(env, { source: "text", prompt: "a red apple", model: "classic" }),
      (err: unknown) => err instanceof Error && err.message === PARAM_MODEL_UNAVAILABLE,
    );
    assert.equal(captured.length, 0, "Workers AI Flux must not be invoked");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

