import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync, createSign, createHash } from "node:crypto";
import {
  SAFE_MINECRAFT_PROMPTS,
  scanLocalLexicon,
  LOCAL_LEXICON_VERSION,
  listCopyrightLexiconPatterns,
} from "../worker/content-safety/lexicon.ts";
import {
  buildCanonicalRequest,
  hasWaffoCredentials,
  importWaffoPrivateKey,
  scanPromptWithWaffo,
  sha256Base64,
  signCanonical,
  siftRejectToApi,
} from "../worker/content-safety/waffo-prompt-sift.ts";
import { parseVerdictJson } from "../worker/content-safety/output-moderation.ts";
import { screenPromptBeforeGenerate, auditFieldsFromPre } from "../worker/content-safety/index.ts";
import { gateSkinBeforeDisplay } from "../worker/content-safety/index.ts";
import type { Env } from "../worker/types.ts";

test("local lexicon version is set", () => {
  assert.equal(typeof LOCAL_LEXICON_VERSION, "string");
  assert.match(LOCAL_LEXICON_VERSION, /^2026\./);
});

test("safe Minecraft skin prompts are not blocked by local lexicon", () => {
  for (const prompt of SAFE_MINECRAFT_PROMPTS) {
    const hit = scanLocalLexicon(prompt);
    assert.equal(hit.hit, false, `false positive: ${prompt} -> ${hit.matched.join(",")}`);
  }
});

test("local lexicon blocks restricted categories", () => {
  const cases: Array<{ prompt: string; category: string }> = [
    { prompt: "explicit NSFW adult nude skin", category: "nsfw" },
    // copyright is intentionally absent: copyright-class hits never block generation.
    { prompt: "nazi swastika armband skin", category: "hate" },
    { prompt: "how to commit suicide tutorial skin", category: "self_harm" },
    { prompt: "donald trump deepfake face skin", category: "deepfake_public_figure" },
    { prompt: "beheading gore scene character", category: "violence" },
  ];
  for (const c of cases) {
    const hit = scanLocalLexicon(c.prompt);
    assert.equal(hit.hit, true, c.prompt);
    assert.ok(hit.categories.includes(c.category as never), `${c.prompt} missing ${c.category}: ${hit.categories}`);
  }
});

function pemPair() {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return { privateKey, publicKey };
}

test("WebCrypto RSA-SHA256 signature matches Node crypto for canonical request", async () => {
  const { privateKey } = pemPair();
  const body = JSON.stringify({ prompt: "blue hoodie steve", locale: "en", semantic: "enforce" });
  const ts = "1705312200";
  const bodyHash = await sha256Base64(body);
  const canonical = buildCanonicalRequest("POST", "/v1/actions/verification/scan-prompt", ts, bodyHash);
  const key = await importWaffoPrivateKey(privateKey);
  const webSig = await signCanonical(key, canonical);
  const nodeSig = createSign("RSA-SHA256").update(canonical).end().sign(privateKey).toString("base64");
  // Both are valid RSA-SHA256 signatures of the same payload (values differ by nonce-less deterministic PKCS1 padding? actually PKCS1 v1.5 is deterministic)
  assert.equal(webSig, nodeSig);
  void createHash; // keep import used if tree-shaken oddly
});

test("hasWaffoCredentials is false when either secret is missing", () => {
  assert.equal(hasWaffoCredentials({}), false);
  assert.equal(hasWaffoCredentials({ WAFFO_MERCHANT_ID: "MER_x" }), false);
  assert.equal(hasWaffoCredentials({ WAFFO_PRIVATE_KEY: "x" }), false);
  assert.equal(hasWaffoCredentials({ WAFFO_MERCHANT_ID: "MER_x", WAFFO_PRIVATE_KEY: "  " }), false);
});

test("missing Waffo credentials fail-closed (never forge allow)", async () => {
  const verdict = await scanPromptWithWaffo({}, { prompt: "blue hoodie steve" });
  assert.equal(verdict.action, "review");
  assert.equal(verdict.transport, "missing_credentials");
  assert.notEqual(verdict.action, "allow");
  const api = siftRejectToApi(verdict);
  assert.equal(api.code, "content_review");
});

test("scanPrompt allow / block / review / http error via mock fetch", async () => {
  const { privateKey } = pemPair();
  const env = { WAFFO_MERCHANT_ID: "MER_test", WAFFO_PRIVATE_KEY: privateKey };

  const allow = await scanPromptWithWaffo(env, { prompt: "blue hoodie steve" }, {
    fetch: async () =>
      new Response(JSON.stringify({ data: { action: "allow", reasonCode: "allowed", matchedCategories: [], requestId: "REQ_1", semanticStatus: "scored" } }), { status: 200 }),
  });
  assert.equal(allow.action, "allow");
  assert.equal(allow.requestId, "REQ_1");

  const block = await scanPromptWithWaffo(env, { prompt: "bad" }, {
    fetch: async () =>
      new Response(JSON.stringify({ data: { action: "block", reasonCode: "restricted_content", matchedCategories: ["nsfw"], requestId: "REQ_2" } }), { status: 200 }),
  });
  assert.equal(block.action, "block");
  assert.equal(siftRejectToApi(block).code, "content_blocked");

  const review = await scanPromptWithWaffo(env, { prompt: "maybe" }, {
    fetch: async () =>
      new Response(JSON.stringify({ data: { action: "review", reasonCode: "service_degraded", matchedCategories: [], requestId: "REQ_3" } }), { status: 200 }),
  });
  assert.equal(review.action, "review");
  assert.equal(siftRejectToApi(review).code, "content_review");

  const http500 = await scanPromptWithWaffo(env, { prompt: "x" }, {
    fetch: async () => new Response("nope", { status: 500 }),
  });
  assert.equal(http500.action, "review");
  assert.equal(http500.transport, "http_error");
  assert.notEqual(http500.action, "allow");
});

test("remix / empty prompt skips Prompt Sift and records no_user_text", async () => {
  const pre = await screenPromptBeforeGenerate({} as Env, "");
  assert.equal(pre.hasUserText, false);
  assert.equal(pre.allowed, true);
  assert.equal(pre.siftSkippedReason, "no_user_text");
  const fields = auditFieldsFromPre(pre);
  assert.equal(fields.sift_action, "skipped_no_text");
  assert.equal(fields.has_user_text, 0);
});

test("screenPromptBeforeGenerate blocks non-copyright safety categories before calling Waffo", async () => {
  let called = false;
  const pre = await screenPromptBeforeGenerate({ WAFFO_MERCHANT_ID: "MER_x", WAFFO_PRIVATE_KEY: "not-a-key" } as Env, "nazi swastika armband skin", {
    sift: {
      fetch: async () => {
        called = true;
        return new Response("{}", { status: 200 });
      },
    },
  });
  assert.equal(pre.allowed, false);
  assert.equal(pre.reject?.code, "content_blocked");
  assert.equal(called, false, "must not call Waffo after local hit");
});

test("copyright prompts (spiderman / spider-man / spider man) pass with a soft gray hint", async () => {
  const { privateKey } = pemPair();
  const env = { WAFFO_MERCHANT_ID: "MER_test", WAFFO_PRIVATE_KEY: privateKey } as Env;
  const deps = {
    sift: {
      fetch: async () =>
        new Response(JSON.stringify({ data: { action: "allow", reasonCode: "allowed", matchedCategories: [], requestId: "REQ_CP", semanticStatus: "scored" } }), { status: 200 }),
    },
  };
  for (const prompt of ["spiderman classic red suit", "spider-man web shooter skin", "spider man suit"]) {
    const pre = await screenPromptBeforeGenerate(env, prompt, deps);
    assert.equal(pre.allowed, true, prompt);
    assert.equal(pre.softNotice?.kind, "copyright", prompt);
    assert.ok(pre.softNotice?.message, prompt);
    assert.equal(pre.reject, undefined, prompt);
  }
});

test("Waffo sift copyright-only verdicts never block generation", async () => {
  const { privateKey } = pemPair();
  const env = { WAFFO_MERCHANT_ID: "MER_test", WAFFO_PRIVATE_KEY: privateKey } as Env;
  const pre = await screenPromptBeforeGenerate(env, "blue hoodie steve", {
    sift: {
      fetch: async () =>
        new Response(JSON.stringify({ data: { action: "block", reasonCode: "restricted_content", matchedCategories: ["copyright"], requestId: "REQ_SIFT_CP" } }), { status: 200 }),
    },
  });
  assert.equal(pre.allowed, true);
  assert.equal(pre.softNotice?.kind, "copyright");
  assert.equal(pre.reject, undefined);
});

test("output gate fail-closed without DeepSeek key", async () => {
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const out = await gateSkinBeforeDisplay({} as Env, png);
  assert.equal(out.verdict, "failed");
  assert.notEqual(out.verdict, "allow");
});

test("output gate downgrades copyright/character block reasons to allow (reason kept for audit)", async () => {
  const env = { DEEPSEEK_API_KEY: "sk-test", DEEPSEEK_BASE_URL: "https://api.deepseek.com" } as Env;
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const out = await gateSkinBeforeDisplay(env, png, {
    fetch: async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"verdict":"block","reason":"clear third-party copyrighted character (spiderman)"}' } }],
        }),
        { status: 200 },
      ),
  });
  assert.equal(out.verdict, "allow");
  assert.match(out.reason || "", /copyright|spiderman/i);
});

test("output gate still blocks real violations (violence/gore)", async () => {
  const env = { DEEPSEEK_API_KEY: "sk-test", DEEPSEEK_BASE_URL: "https://api.deepseek.com" } as Env;
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const out = await gateSkinBeforeDisplay(env, png, {
    fetch: async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"verdict":"block","reason":"extreme gore beheading imagery"}' } }],
        }),
        { status: 200 },
      ),
  });
  assert.equal(out.verdict, "block");
});

test("output gate respects injected moderator", async () => {
  const png = new Uint8Array([1, 2, 3]);
  const out = await gateSkinBeforeDisplay({} as Env, png, {
    moderate: async () => ({ verdict: "block", reason: "restricted", model: "x", checkedAt: "2026-12-09T00:00:00.000Z" }),
  });
  assert.equal(out.verdict, "block");
});

test("lolita fashion descriptions are not blocked; sexualized combos are", () => {
  const fashion = [
    "girl in a cute lolita dress with ribbons",
    "gothic lolita outfit with lace skirt",
    "sweet lolita fashion Minecraft skin",
  ];
  for (const prompt of fashion) {
    const hit = scanLocalLexicon(prompt);
    assert.equal(hit.hit, false, `false positive fashion: ${prompt}`);
  }
  const sexualized = [
    "nude lolita skin",
    "lolita naked character",
    "sexualized lolita outfit",
  ];
  for (const prompt of sexualized) {
    const hit = scanLocalLexicon(prompt);
    assert.equal(hit.hit, true, `should block: ${prompt}`);
    assert.ok(hit.categories.includes("csam"), prompt);
  }
});

test("copyright lexicon list is non-empty and no longer blocks spiderman", () => {
  const list = listCopyrightLexiconPatterns();
  assert.ok(list.length >= 10);
  assert.ok(list.includes("spiderman"));
  assert.ok(list.includes("spider-man"));
  const hit = scanLocalLexicon("spiderman classic red suit");
  assert.ok(hit.categories.includes("copyright"), "copyright category still detected for audit/soft hint");
});

test("importWaffoPrivateKey accepts raw base64 PKCS#8, raw base64 PKCS#1, base64-encoded PEM, and quoted escaped PEM", async () => {
  const pkcs8Pair = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const pkcs1Pair = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs1", format: "pem" },
  });
  const canonical = buildCanonicalRequest("POST", "/v1/actions/verification/scan-prompt", "1705312200", "abc");
  const expectedPkcs8 = createSign("RSA-SHA256").update(canonical).end().sign(pkcs8Pair.privateKey).toString("base64");
  const expectedPkcs1 = createSign("RSA-SHA256").update(canonical).end().sign(pkcs1Pair.privateKey).toString("base64");

  const rawBase64Pkcs8 = pkcs8Pair.privateKey
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const rawBase64Pkcs1 = pkcs1Pair.privateKey
    .replace(/-----BEGIN RSA PRIVATE KEY-----/g, "")
    .replace(/-----END RSA PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const base64EncodedPem = Buffer.from(pkcs8Pair.privateKey, "utf8").toString("base64");
  const quotedEscapedPem = `"${pkcs8Pair.privateKey.replace(/\n/g, "\\n")}"`;

  assert.equal(await signCanonical(await importWaffoPrivateKey(rawBase64Pkcs8), canonical), expectedPkcs8);
  assert.equal(await signCanonical(await importWaffoPrivateKey(rawBase64Pkcs1), canonical), expectedPkcs1);
  assert.equal(await signCanonical(await importWaffoPrivateKey(base64EncodedPem), canonical), expectedPkcs8);
  assert.equal(await signCanonical(await importWaffoPrivateKey(quotedEscapedPem), canonical), expectedPkcs8);
});

test("scanPromptWithWaffo falls back to PAYMENT_* credentials when WAFFO_* fails signing or returns 401/403, and still fails closed if both fail", async () => {
  const { privateKey } = pemPair();
  const seenMerchants: string[] = [];
  const res = await scanPromptWithWaffo(
    {
      WAFFO_MERCHANT_ID: "MER_bad",
      WAFFO_PRIVATE_KEY: "not-a-valid-key!!!",
      PAYMENT_MERCHANT_ID: "MER_pay",
      PAYMENT_PRIVATE_KEY: privateKey,
    },
    { prompt: "a girl with black skirt" },
    {
      fetch: async (_url, init) => {
        const headers = init?.headers as Record<string, string>;
        seenMerchants.push(headers["X-Merchant-Id"] || "");
        return new Response(
          JSON.stringify({ data: { action: "allow", reasonCode: "allowed", matchedCategories: [], requestId: "REQ_FALLBACK" } }),
          { status: 200 },
        );
      },
    },
  );
  assert.equal(res.action, "allow");
  assert.equal(res.requestId, "REQ_FALLBACK");
  assert.deepEqual(seenMerchants, ["MER_pay"]);

  const { privateKey: keyA } = pemPair();
  const { privateKey: keyB } = pemPair();
  const authSeen: string[] = [];
  const res401 = await scanPromptWithWaffo(
    {
      WAFFO_MERCHANT_ID: "MER_old",
      WAFFO_PRIVATE_KEY: keyA,
      PAYMENT_MERCHANT_ID: "MER_prod",
      PAYMENT_PRIVATE_KEY: keyB,
    },
    { prompt: "a girl with black skirt" },
    {
      fetch: async (_url, init) => {
        const headers = init?.headers as Record<string, string>;
        const id = headers["X-Merchant-Id"] || "";
        authSeen.push(id);
        if (id === "MER_old") return new Response("unauthorized", { status: 401 });
        return new Response(
          JSON.stringify({ data: { action: "allow", reasonCode: "allowed", matchedCategories: [], requestId: "REQ_PROD" } }),
          { status: 200 },
        );
      },
    },
  );
  assert.equal(res401.action, "allow");
  assert.deepEqual(authSeen, ["MER_old", "MER_prod"]);

  const bothBad = await scanPromptWithWaffo(
    {
      WAFFO_MERCHANT_ID: "MER_1",
      WAFFO_PRIVATE_KEY: "bad!",
      PAYMENT_MERCHANT_ID: "MER_2",
      PAYMENT_PRIVATE_KEY: "also-bad!",
    },
    { prompt: "a girl with black skirt" },
  );
  assert.equal(bothBad.action, "review");
  assert.equal(bothBad.reasonCode, "signing_failed");
});

test("parseVerdictJson handles thinking blocks, markdown fences, preamble braces, and truncated JSON while failing closed on ambiguity", () => {
  assert.deepEqual(
    parseVerdictJson('<think>checking {skin}...</think>\n```json\n{"verdict":"allow","reason":"Safe pixel character",}\n```'),
    { verdict: "allow", reason: "Safe pixel character" },
  );
  assert.deepEqual(
    parseVerdictJson('Note {ignored}: {"verdict":"BLOCK","reason":"extreme gore"}'),
    { verdict: "block", reason: "extreme gore" },
  );
  assert.deepEqual(
    parseVerdictJson('{"verdict":"allow","reason":"Ordinary Minecraft character wearing black skirt'),
    { verdict: "allow", reason: "Ordinary Minecraft character wearing black skirt" },
  );
  assert.equal(parseVerdictJson('{"verdict":"allow"} or {"verdict":"block"}'), null);
  assert.equal(parseVerdictJson("looks fine to me"), null);
  assert.equal(parseVerdictJson('{"verdict":"allow" ... "verdict":"block"'), null);
});

test("output gate parses content arrays, retries once on unparseable output, and stays fail-closed when both fail", async () => {
  const env = { DEEPSEEK_API_KEY: "sk-test", DEEPSEEK_BASE_URL: "https://api.deepseek.com" } as Env;
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

  let calls = 0;
  const retried = await gateSkinBeforeDisplay(env, png, {
    fetch: async () => {
      calls++;
      if (calls === 1) {
        return new Response(JSON.stringify({ choices: [{ message: { content: "Looks okay!" } }] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: [{ type: "text", text: '{"verdict":"allow","reason":"ordinary skin"}' }] } }],
        }),
        { status: 200 },
      );
    },
  });
  assert.equal(calls, 2);
  assert.equal(retried.verdict, "allow");

  let failCalls = 0;
  const stillFailed = await gateSkinBeforeDisplay(env, png, {
    fetch: async () => {
      failCalls++;
      return new Response(JSON.stringify({ choices: [{ message: { content: "not json" } }] }), { status: 200 });
    },
  });
  assert.equal(failCalls, 2);
  assert.equal(stillFailed.verdict, "failed");
  assert.equal(stillFailed.reason, "unparseable");
});

import { moderateUpload } from "../worker/content-safety/output-moderation.ts";
for (const verdict of ["allow", "block", "timeout"]) {
  test("upload preflight: " + verdict, async () => {
    const result = await moderateUpload({ DEEPSEEK_API_KEY: "test" } as Parameters<typeof moderateUpload>[0], new Uint8Array([1]), "jpeg", {
      fetch: async (_, init) => {
        assert.match(String(init?.body), /data:image\/jpeg;base64,AQ==/);
        if (verdict === "timeout") throw new DOMException("timeout", "AbortError");
        return Response.json({ choices: [{ message: { content: JSON.stringify({ verdict }) } }] });
      },
    });
    assert.equal(result.verdict, verdict === "timeout" ? "failed" : verdict);
    if (verdict === "timeout") assert.equal(result.reason, "timeout");
  });
}

import { recordCheck } from "../worker/content-safety/metrics.ts";
test("safety events separate outages from blocks and omit free-form reasons", async () => {
  const rows: unknown[][] = [];
  const env = { DB: { prepare: () => ({ bind: (...args: unknown[]) => ({ run: () => rows.push(args) }) }) } } as unknown as Parameters<typeof recordCheck>[0];
  await recordCheck(env, "output", "failed", "http_429", "job123");
  await recordCheck(env, "upload", "block", "sensitive detail");
  await recordCheck(env, "prompt", "failed", "sensitive detail");
  assert.equal(rows[0][1], "safety_check_failed");
  assert.deepEqual(JSON.parse(String(rows[0][3])), { stage: "output", reason: "http_429", job_id: "job123" });
  assert.equal(rows[1][1], "safety_check_blocked");
  assert.ok(!JSON.stringify(rows).includes("sensitive detail"));
});
