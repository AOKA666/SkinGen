import assert from "node:assert/strict";
import test from "node:test";
import { FAILED_GENERATED_PREFIX, GENERATED_PREFIX } from "../worker/generate-live.ts";
import {
  isAllowedRawModelKey,
  keyLooksLikeUpload,
  rawAssetPath,
  rawModelObjectKeys,
  findRawModelObject,
  rawAssetUrlIfPresent,
} from "../worker/job-raw.ts";

const JOB = "c8bc8308-0d47-4c44-9dbe-2cd96f2f676c";

test("raw model keys are only generated/ or failed-generated/ for a UUID job id", () => {
  const keys = rawModelObjectKeys(JOB);
  assert.deepEqual(keys, [
    `${GENERATED_PREFIX}${JOB}.json`,
    `${GENERATED_PREFIX}${JOB}.png`,
    `${FAILED_GENERATED_PREFIX}${JOB}.png`,
  ]);
  assert.equal(keys![0], `generated/${JOB}.json`);
  assert.equal(keys![1], `generated/${JOB}.png`);
  assert.equal(keys![2], `failed-generated/${JOB}.png`);
  for (const key of keys!) {
    assert.equal(isAllowedRawModelKey(key, JOB), true);
    assert.equal(keyLooksLikeUpload(key), false);
    assert.equal(key.startsWith("uploads/"), false);
    assert.equal(key.startsWith("skins/"), false);
  }
  assert.equal(rawAssetPath(JOB), `/api/jobs/${JOB}/raw`);
  assert.equal(rawAssetPath("job-running"), null);
});

test("raw model keys reject non-UUID ids and never allow uploads/ or skins/", () => {
  assert.equal(rawModelObjectKeys("job-running"), null);
  assert.equal(rawModelObjectKeys("../uploads/secret"), null);
  assert.equal(rawModelObjectKeys("uploads/someone/job"), null);
  assert.equal(rawAssetPath("not-a-uuid"), null);
  assert.equal(isAllowedRawModelKey(`uploads/${JOB}`, JOB), false);
  assert.equal(isAllowedRawModelKey(`uploads/someone/${JOB}`, JOB), false);
  assert.equal(isAllowedRawModelKey(`skins/${JOB}.png`, JOB), false);
  assert.equal(isAllowedRawModelKey(`generated/${JOB}.json`, JOB), true);
  assert.equal(isAllowedRawModelKey(`generated/${JOB}-packed.png`, JOB), false);
  assert.equal(isAllowedRawModelKey(`failed-generated/${JOB}-packed.png`, JOB), false);
  assert.equal(keyLooksLikeUpload(`uploads/${JOB}`), true);
  assert.equal(keyLooksLikeUpload("uploads"), true);
  assert.equal(keyLooksLikeUpload(`generated/${JOB}.png`), false);
});

test("findRawModelObject only reads the allowed keys and prefers generated/ over failed-generated/", async () => {
  const hits: string[] = [];
  const bucket = {
    async get(key: string) {
      hits.push(key);
      if (key.startsWith("uploads/")) throw new Error("must not read uploads/");
      if (key.startsWith("skins/")) throw new Error("must not read skins/");
      if (key === `generated/${JOB}.png`) {
        return { arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
      }
      if (key === `failed-generated/${JOB}.png`) {
        return { arrayBuffer: async () => new Uint8Array([9]).buffer };
      }
      return null;
    },
    async head(key: string) {
      hits.push(`head:${key}`);
      if (key.startsWith("uploads/")) throw new Error("must not head uploads/");
      return key === `generated/${JOB}.png` ? {} : null;
    },
  } as unknown as R2Bucket;

  const found = await findRawModelObject(bucket, JOB);
  assert.ok(found);
  assert.equal(found.key, `generated/${JOB}.png`);
  assert.deepEqual([...found.bytes], [1, 2, 3]);
  assert.equal(hits.some((h) => h.includes("uploads/")), false);
  assert.equal(hits.some((h) => h.includes("skins/")), false);

  const url = await rawAssetUrlIfPresent(bucket, JOB);
  assert.equal(url, `/api/jobs/${JOB}/raw`);

  const missingJob = "11111111-2222-3333-4444-555555555555";
  const none = await findRawModelObject(bucket, missingJob);
  assert.equal(none, null);
  const noUrl = await rawAssetUrlIfPresent(bucket, missingJob);
  assert.equal(noUrl, null);

  const invalid = await findRawModelObject(bucket, "uploads/please-no");
  assert.equal(invalid, null);
});

test("findRawModelObject falls back to failed-generated/ when generated/ is absent", async () => {
  const bucket = {
    async get(key: string) {
      if (key.startsWith("uploads/")) throw new Error("must not read uploads/");
      if (key === `failed-generated/${JOB}.png`) {
        return { arrayBuffer: async () => new Uint8Array([7]).buffer };
      }
      return null;
    },
  } as unknown as R2Bucket;
  const found = await findRawModelObject(bucket, JOB);
  assert.ok(found);
  assert.equal(found.key, `failed-generated/${JOB}.png`);
});

test("findRawModelObject prefers generated parameter JSON over a leftover PNG", async () => {
  const hits: string[] = [];
  const bucket = {
    async get(key: string) {
      hits.push(key);
      if (key.startsWith("uploads/") || key.startsWith("skins/")) throw new Error("must not read " + key);
      if (key === `generated/${JOB}.json`) {
        return { arrayBuffer: async () => new TextEncoder().encode('{"format":"skingen-param-v1"}').buffer };
      }
      if (key === `generated/${JOB}.png`) {
        return { arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
      }
      return null;
    },
  } as unknown as R2Bucket;
  const found = await findRawModelObject(bucket, JOB);
  assert.ok(found);
  assert.equal(found.key, `generated/${JOB}.json`);
  assert.equal(hits.some((h) => h.includes("uploads/")), false);
  assert.equal(hits.some((h) => h.includes("skins/")), false);
});
