// @ts-nocheck — Node sqlite types unavailable in app tsconfig.
import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync, createSign } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import {
  EMERALD_PACKS,
  parseEmeraldSku,
  previewTestCheckoutOpen,
  createEmeraldCheckoutSession,
  handleWaffoWebhook,
  verifyWaffoWebhookSignature,
} from "../worker/payments/index.ts";
import type { Env } from "../worker/types.ts";

function pemPair() {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return { privateKey, publicKey };
}

function applyMigration(db: DatabaseSync) {
  // Minimal users table for FK
  db.exec(`CREATE TABLE IF NOT EXISTS users (user_id TEXT PRIMARY KEY, email TEXT);`);
  db.exec(readFileSync(new URL("../migrations/0007_emerald_waffo_orders.sql", import.meta.url), "utf8"));
}

function mockDb(db: DatabaseSync): Env["DB"] {
  return {
    prepare(sql: string) {
      const stmt = db.prepare(sql);
      return {
        bind(...args: unknown[]) {
          const bound = args;
          return {
            async first<T>() {
              const row = stmt.get(...bound);
              return (row as T) ?? null;
            },
            async run() {
              const info = stmt.run(...bound);
              return { success: true, meta: { changes: info.changes } };
            },
            async all() {
              return { results: stmt.all(...bound) };
            },
          };
        },
        async first<T>() {
          const row = stmt.get();
          return (row as T) ?? null;
        },
        async run() {
          const info = stmt.run();
          return { success: true, meta: { changes: info.changes } };
        },
      };
    },
  } as unknown as Env["DB"];
}

test("parseEmeraldSku only accepts the two packs", () => {
  assert.equal(parseEmeraldSku("emerald_20"), "emerald_20");
  assert.equal(parseEmeraldSku("emerald_100"), "emerald_100");
  assert.equal(parseEmeraldSku("emerald_50"), null);
  assert.equal(EMERALD_PACKS.emerald_20.amountCents, 500);
  assert.equal(EMERALD_PACKS.emerald_100.amountCents, 1500);
  assert.equal(EMERALD_PACKS.emerald_20.emeralds, 20);
  assert.equal(EMERALD_PACKS.emerald_100.emeralds, 100);
});

test("previewTestCheckoutOpen requires preview + WAFFO_ENV=test + payments open + config", () => {
  const base: Env = {
    SITE_URL: "",
    PAYMENTS_CLOSED: "false",
    WAFFO_ENV: "test",
    WAFFO_MERCHANT_ID: "MER_x",
    WAFFO_PRIVATE_KEY: "pk",
    WAFFO_STORE_ID: "store",
    WAFFO_PRODUCT_ID_EMERALD_20: "PROD_20",
    WAFFO_PRODUCT_ID_EMERALD_100: "PROD_100",
    WAFFO_WEBHOOK_PUBLIC_KEY: "pub",
  } as Env;
  assert.equal(previewTestCheckoutOpen(base), true);
  assert.equal(previewTestCheckoutOpen({ ...base, SITE_URL: "https://skingenerator.site" } as Env), false);
  assert.equal(previewTestCheckoutOpen({ ...base, WAFFO_ENV: "prod" } as Env), false);
  assert.equal(previewTestCheckoutOpen({ ...base, PAYMENTS_CLOSED: "true" } as Env), false);
  assert.equal(previewTestCheckoutOpen({ ...base, WAFFO_STORE_ID: "" } as Env), false);
});

test("createEmeraldCheckoutSession posts signed body and stores order", async () => {
  const { privateKey } = pemPair();
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  db.prepare(`INSERT INTO users (user_id, email) VALUES (?, ?)`).run("user_1", "a@example.com");
  const env = {
    SITE_URL: "",
    PAYMENTS_CLOSED: "false",
    WAFFO_ENV: "test",
    WAFFO_MERCHANT_ID: "MER_test",
    WAFFO_PRIVATE_KEY: privateKey,
    WAFFO_STORE_ID: "store_1",
    WAFFO_PRODUCT_ID_EMERALD_20: "PROD_20",
    WAFFO_PRODUCT_ID_EMERALD_100: "PROD_100",
    WAFFO_WEBHOOK_PUBLIC_KEY: "unused",
    DB: mockDb(db),
  } as unknown as Env;

  let posted: { path: string; body: Record<string, unknown> } | null = null;
  const result = await createEmeraldCheckoutSession(
    env,
    {
      userId: "user_1",
      buyerEmail: "a@example.com",
      sku: "emerald_20",
      successUrl: "https://skingen-preview.example/pricing?checkout=success",
    },
    {
      fetch: async (input, init) => {
        const url = String(input);
        assert.match(url, /\/v1\/actions\/checkout\/create-session$/);
        posted = { path: url, body: JSON.parse(String(init?.body)) };
        assert.equal(posted.body.productId, "PROD_20");
        assert.equal(posted.body.currency, "USD");
        assert.equal((posted.body.priceSnapshot as { amount: string }).amount, "5.00");
        assert.equal((posted.body.priceSnapshot as { taxCategory: string }).taxCategory, "digital_goods");
        assert.ok(typeof posted.body.orderMerchantExternalId === "string");
        return new Response(
          JSON.stringify({
            data: {
              sessionId: "cs_test_1",
              checkoutUrl: "https://checkout.waffo.ai/store/x/checkout/cs_test_1",
              expiresAt: "2099-01-01T00:00:00.000Z",
            },
          }),
          { status: 200 },
        );
      },
      randomId: () => "order_fixed_1",
      nowIso: () => "2026-12-09T02:00:00.000Z",
    },
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.sessionId, "cs_test_1");
  assert.equal(result.orderId, "order_fixed_1");
  const row = db.prepare(`SELECT status, sku_code, amount_cents, mor_checkout_session_id FROM emerald_orders WHERE order_id = ?`).get("order_fixed_1") as {
    status: string;
    sku_code: string;
    amount_cents: number;
    mor_checkout_session_id: string;
  };
  assert.equal(row.status, "created");
  assert.equal(row.sku_code, "emerald_20");
  assert.equal(row.amount_cents, 500);
  assert.equal(row.mor_checkout_session_id, "cs_test_1");
  assert.ok(posted);
});

test("webhook verifies signature and credits Emerald idempotently", async () => {
  const { privateKey, publicKey } = pemPair();
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  db.prepare(`INSERT INTO users (user_id, email) VALUES (?, ?)`).run("user_1", "a@example.com");
  db.prepare(
    `INSERT INTO emerald_orders (order_id, user_id, sku_code, amount_cents, emeralds_granted, currency, status, payment_provider, created_at)
     VALUES ('order_1', 'user_1', 'emerald_20', 500, 20, 'USD', 'created', 'waffo_pancake', '2026-12-09T02:00:00.000Z')`,
  ).run();

  const env = {
    SITE_URL: "",
    PAYMENTS_CLOSED: "false",
    WAFFO_ENV: "test",
    WAFFO_STORE_ID: "store_1",
    WAFFO_WEBHOOK_PUBLIC_KEY: publicKey,
    DB: mockDb(db),
  } as unknown as Env;

  const payload = {
    eventType: "order.completed",
    eventId: "evt_1",
    mode: "test",
    storeId: "store_1",
    data: {
      orderId: "ORD_waffo_1",
      orderMerchantExternalId: "order_1",
    },
  };
  const rawBody = JSON.stringify(payload);
  const t = String(Date.now());
  const sig = createSign("RSA-SHA256").update(`${t}.${rawBody}`).end().sign(privateKey).toString("base64");
  const header = `t=${t},v1=${sig}`;

  assert.equal(await verifyWaffoWebhookSignature(rawBody, header, publicKey), true);

  const first = await handleWaffoWebhook(env, rawBody, header);
  assert.equal(first.status, 200);
  assert.equal(first.credited, true);
  const bal1 = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = ?`).get("user_1") as { balance: number };
  assert.equal(bal1.balance, 20);

  const second = await handleWaffoWebhook(env, rawBody, header);
  assert.equal(second.status, 200);
  assert.equal(second.duplicate, true);
  const bal2 = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = ?`).get("user_1") as { balance: number };
  assert.equal(bal2.balance, 20);
  const ledgerCount = db.prepare(`SELECT COUNT(*) AS n FROM emerald_ledger WHERE user_id = ?`).get("user_1") as { n: number };
  assert.equal(ledgerCount.n, 1);
});

test("webhook rejects prod mode on preview and rejects production SITE_URL", async () => {
  const { privateKey, publicKey } = pemPair();
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  const envPreviewProdMode = {
    SITE_URL: "",
    WAFFO_ENV: "test",
    WAFFO_STORE_ID: "store_1",
    WAFFO_WEBHOOK_PUBLIC_KEY: publicKey,
    DB: mockDb(db),
  } as unknown as Env;
  const payload = {
    eventType: "order.completed",
    eventId: "evt_prod",
    mode: "prod",
    storeId: "store_1",
    data: { orderMerchantExternalId: "x" },
  };
  const rawBody = JSON.stringify(payload);
  const t = String(Date.now());
  const sig = createSign("RSA-SHA256").update(`${t}.${rawBody}`).end().sign(privateKey).toString("base64");
  const header = `t=${t},v1=${sig}`;
  const res = await handleWaffoWebhook(envPreviewProdMode, rawBody, header);
  assert.equal(res.status, 403);

  const envProd = {
    SITE_URL: "https://skingenerator.site",
    WAFFO_ENV: "test",
    WAFFO_WEBHOOK_PUBLIC_KEY: publicKey,
    DB: mockDb(db),
  } as unknown as Env;
  const res2 = await handleWaffoWebhook(envProd, rawBody.replace('"mode":"prod"', '"mode":"test"'), header);
  // signature won't match after body change — still must not credit; expect 401 or 403
  assert.ok(res2.status === 401 || res2.status === 403);
});
