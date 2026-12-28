// @ts-nocheck — Node sqlite types unavailable in app tsconfig.
import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import {
  generateShareId,
  handleCreateShare,
  handleGetShareCard,
  handleGetShareMcpack,
  handleGetShareMeta,
  handleGetShareSkin,
  injectShareMetaIntoHtml,
  loadShareOgMeta,
  sanitizeShareTitle,
  SHARE_ID_RE,
} from "../worker/share.ts";
import { encodePng, type RgbaImage } from "../worker/image-codec.ts";
import type { Env } from "../worker/types.ts";

function makePng(width: number, height: number): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = 40;
    data[i * 4 + 1] = 140;
    data[i * 4 + 2] = 60;
    data[i * 4 + 3] = 255;
  }
  return encodePng({ width, height, data } as RgbaImage);
}

function toB64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

function makeEnv() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../migrations/0001_init.sql", import.meta.url), "utf8"));
  db.exec(readFileSync(new URL("../migrations/0017_shared_skins.sql", import.meta.url), "utf8"));
  const objects = new Map<string, Uint8Array>();

  const makeStmt = (sql: string, args: unknown[] = []): any => ({
    bind(...next: unknown[]) {
      return makeStmt(sql, next);
    },
    async first() {
      return db.prepare(sql).get(...(args as never[])) ?? null;
    },
    async run() {
      const info = db.prepare(sql).run(...(args as never[]));
      return { success: true, meta: { changes: Number(info.changes) } };
    },
    async all() {
      return { results: db.prepare(sql).all(...(args as never[])) };
    },
  });

  const env = {
    SITE_URL: "https://skingenerator.site",
    APP_GUEST_COOKIE: "skingen_guest",
    APP_SESSION_COOKIE: "skingen_session",
    DB: {
      prepare(sql: string) {
        return makeStmt(sql);
      },
      async batch(stmts: any[]) {
        return Promise.all(stmts.map((s) => s.run()));
      },
    },
    BUCKET: {
      async put(key: string, data: Uint8Array) {
        objects.set(key, new Uint8Array(data));
      },
      async get(key: string) {
        const hit = objects.get(key);
        if (!hit) return null;
        return {
          async arrayBuffer() {
            return hit.buffer.slice(hit.byteOffset, hit.byteOffset + hit.byteLength);
          },
        };
      },
    },
  } as unknown as Env;

  return { env, db, objects };
}

test("generateShareId and sanitizeShareTitle", () => {
  const id = generateShareId();
  assert.match(id, SHARE_ID_RE);
  assert.equal(sanitizeShareTitle("  Cozy\n\tKnight  "), "Cozy Knight");
  assert.equal(sanitizeShareTitle("   "), null);
  assert.equal(sanitizeShareTitle("a".repeat(100))?.length, 60);
});

test("injectShareMetaIntoHtml escapes title and sets noindex, follow with OG tags", () => {
  const html = `<!doctype html><html><head><title>Old</title><meta name="description" content="old" /><meta name="robots" content="index, follow" /></head><body></body></html>`;
  const out = injectShareMetaIntoHtml(html, "https://skingenerator.site", {
    id: "AbCd1234",
    title: 'Hero "A" <B>',
    model: "slim",
    hasCard: true,
  });
  assert.match(out, /<title>Hero &quot;A&quot; &lt;B&gt; — Minecraft Skin \| SkinGen<\/title>/);
  assert.match(out, /<meta name="robots" content="noindex, follow" \/>/);
  assert.match(out, /<meta property="og:image" content="https:\/\/skingenerator\.site\/api\/share\/AbCd1234\/card\.png" \/>/);
  assert.match(out, /<meta property="og:url" content="https:\/\/skingenerator\.site\/s\/AbCd1234" \/>/);
  assert.match(out, /<meta name="twitter:card" content="summary_large_image" \/>/);
});

test("share API creates, retrieves, counts views/downloads, serves card & mcpack, and rejects bad PNGs", async () => {
  const { env, objects } = makeEnv();
  const skinPng = makePng(64, 64);
  const cardPng = makePng(120, 64);

  // Reject wrong dimensions
  const badRes = await handleCreateShare(
    new Request("https://skingenerator.site/api/share", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "classic", png_base64: toB64(makePng(32, 32)) }),
    }),
    env,
  );
  assert.equal(badRes.status, 400);

  // Create valid share
  const createRes = await handleCreateShare(
    new Request("https://skingenerator.site/api/share", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: "slim",
        title: "Forest Explorer",
        png_base64: toB64(skinPng),
        card_base64: toB64(cardPng),
      }),
    }),
    env,
  );
  assert.equal(createRes.status, 200);
  const created = (await createRes.json()) as any;
  assert.equal(created.ok, true);
  const id = created.share.id;
  assert.match(id, SHARE_ID_RE);
  assert.equal(created.share.url, `https://skingenerator.site/s/${id}`);
  assert.ok(objects.has(`shared/${id}.png`));
  assert.ok(objects.has(`shared/${id}-card.png`));

  // OG lookup
  const og = await loadShareOgMeta(env, id);
  assert.deepEqual(og, { id, title: "Forest Explorer", model: "slim", hasCard: true });

  // Meta fetch increments view_count
  const metaRes = await handleGetShareMeta(env, id, new Request(`https://skingenerator.site/api/share/${id}`));
  assert.equal(metaRes.status, 200);
  const metaJson = (await metaRes.json()) as any;
  assert.equal(metaJson.share.view_count, 1);

  // Inline skin fetch does not count as download
  const inlineRes = await handleGetShareSkin(env, id, new URL(`https://skingenerator.site/api/share/${id}/skin.png`));
  assert.equal(inlineRes.status, 200);
  assert.equal(inlineRes.headers.get("content-disposition"), null);

  // Download skin fetch increments download_count
  const dlRes = await handleGetShareSkin(env, id, new URL(`https://skingenerator.site/api/share/${id}/skin.png?download=1`));
  assert.equal(dlRes.status, 200);
  assert.match(dlRes.headers.get("content-disposition") || "", /attachment/);

  // Card fetch returns preview image
  const cardRes = await handleGetShareCard(env, id);
  assert.equal(cardRes.status, 200);
  assert.equal(cardRes.headers.get("content-type"), "image/png");

  // Mcpack fetch returns zip and increments download_count again
  const mcpackRes = await handleGetShareMcpack(env, id);
  assert.equal(mcpackRes.status, 200);
  assert.equal(mcpackRes.headers.get("content-type"), "application/zip");
  const mcpackBytes = new Uint8Array(await mcpackRes.arrayBuffer());
  assert.equal(mcpackBytes[0], 0x50); // 'P'
  assert.equal(mcpackBytes[1], 0x4b); // 'K'

  // Final counts check
  const metaRes2 = await handleGetShareMeta(env, id, new Request(`https://skingenerator.site/api/share/${id}`));
  const metaJson2 = (await metaRes2.json()) as any;
  assert.equal(metaJson2.share.view_count, 2);
  assert.equal(metaJson2.share.download_count, 2);
});
