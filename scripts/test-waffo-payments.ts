// @ts-nocheck — Node sqlite types unavailable in app tsconfig.
import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync, createSign } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import {
  EMERALD_PACKS,
  parseEmeraldSku,
  hasWaffoPaymentConfig,
  previewTestCheckoutOpen,
  createEmeraldCheckoutSession,
  handleWaffoWebhook,
  verifyWaffoWebhookSignature,
} from "../worker/payments/index.ts";
import { paymentMerchantId, paymentPrivateKey } from "../worker/payments/config.ts";
import type { Env } from "../worker/types.ts";

/**
 * Webhook verification goes through the @waffo/pancake-ts SDK verifyWebhook()
 * facade in worker/payments/webhook.ts. Offline tests inject a locally
 * generated RSA key pair via the test-only publicKeyOverride /
 * webhookPublicKeyOverride wiring so the same full RSA-SHA256 path is
 * exercised. No test sets a webhook verification key in the environment:
 * cases that omit the override prove the production path (SDK built-in
 * per-environment test/prod key) fails closed with 401, so nothing is ever
 * credited without a verified signature.
 */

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
  db.exec(readFileSync(new URL("../migrations/0008_waffo_webhook_manual_review.sql", import.meta.url), "utf8"));
}

type Stmt = { sql: string; args: unknown[] };

function makeStmt(db: DatabaseSync, sql: string, args: unknown[] = []): any {
  return {
    __stmt: { sql, args } as Stmt,
    bind(...next: unknown[]) {
      return makeStmt(db, sql, next);
    },
    async first<T>() {
      return (db.prepare(sql).get(...(args as never[])) as T) ?? null;
    },
    async run() {
      const info = db.prepare(sql).run(...(args as never[]));
      return { success: true, meta: { changes: Number(info.changes) } };
    },
    async all() {
      return { results: db.prepare(sql).all(...(args as never[])) };
    },
  };
}

/** failOn: throw (and roll back) when a batched statement contains this substring. */
function mockDb(db: DatabaseSync, opts: { failOn?: string } = {}): Env["DB"] {
  return {
    prepare(sql: string) {
      return makeStmt(db, sql);
    },
    // D1 batch = one transaction: all statements commit or none.
    async batch(statements: Array<{ __stmt: Stmt }>) {
      db.exec("BEGIN");
      try {
        const out = [];
        for (const s of statements) {
          const { sql, args } = s.__stmt;
          if (opts.failOn && sql.includes(opts.failOn)) throw new Error("simulated_d1_failure");
          const info = db.prepare(sql).run(...(args as never[]));
          out.push({ success: true, meta: { changes: Number(info.changes) } });
        }
        db.exec("COMMIT");
        return out;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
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
  } as Env;
  assert.equal(previewTestCheckoutOpen(base), true);
  assert.equal(previewTestCheckoutOpen({ ...base, SITE_URL: "https://skingenerator.site" } as Env), false);
  assert.equal(previewTestCheckoutOpen({ ...base, WAFFO_ENV: "prod" } as Env), false);
  assert.equal(previewTestCheckoutOpen({ ...base, PAYMENTS_CLOSED: "true" } as Env), false);
  assert.equal(previewTestCheckoutOpen({ ...base, WAFFO_STORE_ID: "" } as Env), false);
});

test("production checkout gate: PAYMENT_* secrets + WAFFO_ENV=prod + PAYMENTS_CLOSED=false (WAFFO_* fallback)", () => {
  const prod = {
    SITE_URL: "https://skingenerator.site",
    PAYMENTS_CLOSED: "false",
    WAFFO_ENV: "prod",
    PAYMENT_MERCHANT_ID: "MER_prod",
    PAYMENT_PRIVATE_KEY: "prod-signing-key",
    WAFFO_STORE_ID: "store_prod",
    WAFFO_PRODUCT_ID_EMERALD_20: "PROD_20",
    WAFFO_PRODUCT_ID_EMERALD_100: "PROD_100",
  } as unknown as Env;
  assert.equal(previewTestCheckoutOpen(prod), true);
  assert.equal(hasWaffoPaymentConfig(prod), true);
  assert.equal(paymentMerchantId(prod), "MER_prod");
  assert.equal(paymentPrivateKey(prod), "prod-signing-key");

  assert.equal(previewTestCheckoutOpen({ ...prod, PAYMENTS_CLOSED: "true" } as Env), false);
  assert.equal(previewTestCheckoutOpen({ ...prod, WAFFO_ENV: "test" } as Env), false);
  assert.equal(previewTestCheckoutOpen({ ...prod, WAFFO_STORE_ID: "" } as Env), false);
  assert.equal(
    previewTestCheckoutOpen({ ...prod, PAYMENT_MERCHANT_ID: "", PAYMENT_PRIVATE_KEY: "" } as Env),
    false,
  );

  // Legacy WAFFO_MERCHANT_ID / WAFFO_PRIVATE_KEY bindings still satisfy the gate.
  const legacy = {
    SITE_URL: "https://skingenerator.site",
    PAYMENTS_CLOSED: "false",
    WAFFO_ENV: "prod",
    WAFFO_MERCHANT_ID: "MER_legacy",
    WAFFO_PRIVATE_KEY: "legacy-signing-key",
  } as Env;
  assert.equal(previewTestCheckoutOpen(legacy), true);
  assert.equal(paymentMerchantId(legacy), "MER_legacy");
  assert.equal(paymentPrivateKey(legacy), "legacy-signing-key");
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
    PAYMENT_MERCHANT_ID: "MER_test",
    PAYMENT_PRIVATE_KEY: privateKey,
    WAFFO_STORE_ID: "store_1",
    WAFFO_PRODUCT_ID_EMERALD_20: "PROD_20",
    WAFFO_PRODUCT_ID_EMERALD_100: "PROD_100",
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

  // SDK verifyWebhook() facade: full RSA check against the offline key under
  // the environment selected by waffoEnvMode() (test here).
  assert.equal(await verifyWaffoWebhookSignature(rawBody, header, "test", publicKey), true);

  const first = await handleWaffoWebhook(env, rawBody, header, { webhookPublicKeyOverride: publicKey });
  assert.equal(first.status, 200);
  assert.equal(first.credited, true);
  const bal1 = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = ?`).get("user_1") as { balance: number };
  assert.equal(bal1.balance, 20);

  const second = await handleWaffoWebhook(env, rawBody, header, { webhookPublicKeyOverride: publicKey });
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
  const res = await handleWaffoWebhook(envPreviewProdMode, rawBody, header, { webhookPublicKeyOverride: publicKey });
  assert.equal(res.status, 403);

  // Production Worker with WAFFO_ENV=test must never accept receipts (env gate
  // fires before parsing), so a test-mode event is always rejected.
  const envProd = {
    SITE_URL: "https://skingenerator.site",
    WAFFO_ENV: "test",
    DB: mockDb(db),
  } as unknown as Env;
  const res2 = await handleWaffoWebhook(envProd, rawBody, header, { webhookPublicKeyOverride: publicKey });
  assert.equal(res2.status, 403);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 0);
});

test("webhook rejects an invalid signature with 401 and credits nothing", async () => {
  const { privateKey, publicKey } = pemPair();
  const { privateKey: otherPrivate } = pemPair();
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  seedOrder(db, "order_badsig", "user_badsig");
  const env = {
    SITE_URL: "",
    WAFFO_ENV: "test",
    WAFFO_STORE_ID: "store_1",
    DB: mockDb(db),
  } as unknown as Env;

  // Payload signed by a key that does not match the verifier key.
  const ev = signedEvent(otherPrivate, "evt_badsig", "order_badsig");
  assert.equal(await verifyWaffoWebhookSignature(ev.rawBody, ev.header, "test", publicKey), false);
  const res = await handleWaffoWebhook(env, ev.rawBody, ev.header, { webhookPublicKeyOverride: publicKey });
  assert.equal(res.status, 401);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM waffo_webhook_events`), 0);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 0);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_wallets WHERE balance > 0`), 0);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_orders WHERE order_id = 'order_badsig' AND status = 'paid'`), 0);
});

test("webhook rejects malformed signature headers with 401", async () => {
  const { privateKey, publicKey } = pemPair();
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  seedOrder(db, "order_badhdr", "user_badhdr");
  const env = {
    SITE_URL: "",
    WAFFO_ENV: "test",
    WAFFO_STORE_ID: "store_1",
    DB: mockDb(db),
  } as unknown as Env;

  const ev = signedEvent(privateKey, "evt_badhdr", "order_badhdr");
  for (const header of ["", "   ", "garbage", "t=notanumber,v1=notbase64"]) {
    const res = await handleWaffoWebhook(env, ev.rawBody, header, { webhookPublicKeyOverride: publicKey });
    assert.equal(res.status, 401, `header=${JSON.stringify(header)}`);
  }
  const resNull = await handleWaffoWebhook(env, ev.rawBody, null, { webhookPublicKeyOverride: publicKey });
  assert.equal(resNull.status, 401);

  assert.equal(count(db, `SELECT COUNT(*) AS n FROM waffo_webhook_events`), 0);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 0);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_wallets WHERE balance > 0`), 0);
});

test("webhook rejects receipts from another store with 403 (never credited)", async () => {
  const { privateKey, publicKey } = pemPair();
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  seedOrder(db, "order_otherstore", "user_otherstore");
  const env = {
    SITE_URL: "",
    WAFFO_ENV: "test",
    WAFFO_STORE_ID: "store_1",
    DB: mockDb(db),
  } as unknown as Env;

  const rawBody = JSON.stringify({
    eventType: "order.completed",
    eventId: "evt_otherstore",
    mode: "test",
    storeId: "store_other",
    data: { orderId: "ORD_otherstore", orderMerchantExternalId: "order_otherstore" },
  });
  const t = String(Date.now());
  const sig = createSign("RSA-SHA256").update(`${t}.${rawBody}`).end().sign(privateKey).toString("base64");
  const res = await handleWaffoWebhook(env, rawBody, `t=${t},v1=${sig}`, { webhookPublicKeyOverride: publicKey });
  assert.equal(res.status, 403);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM waffo_webhook_events`), 0);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 0);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_orders WHERE order_id = 'order_otherstore' AND status = 'paid'`), 0);
});

test("webhook with no override (SDK built-in per-environment key) rejects a foreign signature with 401", async () => {
  const { privateKey } = pemPair();
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  seedOrder(db, "order_builtin", "user_builtin");
  const env = {
    SITE_URL: "",
    WAFFO_ENV: "test",
    WAFFO_STORE_ID: "store_1",
    DB: mockDb(db),
  } as unknown as Env;

  // Server code never passes an override: the SDK verifies against its
  // built-in per-environment key, which cannot match this locally generated
  // key, so verification fails closed and nothing is credited.
  const ev = signedEvent(privateKey, "evt_builtin", "order_builtin");
  const res = await handleWaffoWebhook(env, ev.rawBody, ev.header);
  assert.equal(res.status, 401);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM waffo_webhook_events`), 0);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 0);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_wallets WHERE balance > 0`), 0);
});

function seedOrder(db: DatabaseSync, orderId = "order_1", userId = "user_1", sku = "emerald_20", emeralds = 20) {
  db.prepare(`INSERT OR IGNORE INTO users (user_id, email) VALUES (?, ?)`).run(userId, "a@example.com");
  db.prepare(
    `INSERT INTO emerald_orders (order_id, user_id, sku_code, amount_cents, emeralds_granted, currency, status, payment_provider, created_at)
     VALUES (?, ?, ?, 500, ?, 'USD', 'created', 'waffo_pancake', '2026-12-09T02:00:00.000Z')`,
  ).run(orderId, userId, sku, emeralds);
}

function signedEvent(privateKey: string, eventId: string, orderId: string) {
  const rawBody = JSON.stringify({
    eventType: "order.completed",
    eventId,
    mode: "test",
    storeId: "store_1",
    data: { orderId: `ORD_${eventId}`, orderMerchantExternalId: orderId },
  });
  const t = String(Date.now());
  const sig = createSign("RSA-SHA256").update(`${t}.${rawBody}`).end().sign(privateKey).toString("base64");
  return { rawBody, header: `t=${t},v1=${sig}` };
}

function count(db: DatabaseSync, sql: string): number {
  return Number((db.prepare(sql).get() as { n: number }).n);
}

test("webhook: credit fails mid-batch → non-2xx, nothing recorded; retry credits exactly once", async () => {
  const { privateKey, publicKey } = pemPair();
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  seedOrder(db);
  const base = {
    SITE_URL: "",
    WAFFO_ENV: "test",
    WAFFO_STORE_ID: "store_1",
  };
  const failing = { ...base, DB: mockDb(db, { failOn: "UPDATE emerald_wallets SET balance" }) } as unknown as Env;
  const healthy = { ...base, DB: mockDb(db) } as unknown as Env;
  const ev = signedEvent(privateKey, "evt_fail_1", "order_1");

  const first = await handleWaffoWebhook(failing, ev.rawBody, ev.header, { webhookPublicKeyOverride: publicKey });
  assert.ok(first.status >= 500, `expected non-2xx, got ${first.status}`);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM waffo_webhook_events`), 0, "event must not be recorded on failure");
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 0, "ledger rolled back");
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_wallets WHERE balance > 0`), 0);
  const st1 = db.prepare(`SELECT status FROM emerald_orders WHERE order_id = 'order_1'`).get() as { status: string };
  assert.equal(st1.status, "created");

  const retry = await handleWaffoWebhook(healthy, ev.rawBody, ev.header, { webhookPublicKeyOverride: publicKey });
  assert.equal(retry.status, 200);
  assert.equal(retry.credited, true);
  const bal = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = 'user_1'`).get() as { balance: number };
  assert.equal(bal.balance, 20);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM waffo_webhook_events`), 1);

  const again = await handleWaffoWebhook(healthy, ev.rawBody, ev.header, { webhookPublicKeyOverride: publicKey });
  assert.equal(again.status, 200);
  assert.equal(again.duplicate, true);
  const bal2 = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = 'user_1'`).get() as { balance: number };
  assert.equal(bal2.balance, 20);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 1);
});

test("webhook: same order with different eventIds credits only once", async () => {
  const { privateKey, publicKey } = pemPair();
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  seedOrder(db, "order_2", "user_2", "emerald_100", 100);
  const env = {
    SITE_URL: "",
    WAFFO_ENV: "test",
    WAFFO_STORE_ID: "store_1",
    DB: mockDb(db),
  } as unknown as Env;

  const a = signedEvent(privateKey, "evt_A", "order_2");
  const b = signedEvent(privateKey, "evt_B", "order_2");
  const ra = await handleWaffoWebhook(env, a.rawBody, a.header, { webhookPublicKeyOverride: publicKey });
  const rb = await handleWaffoWebhook(env, b.rawBody, b.header, { webhookPublicKeyOverride: publicKey });
  assert.equal(ra.credited, true);
  assert.equal(rb.status, 200);
  assert.equal(rb.duplicate, true);
  const bal = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = 'user_2'`).get() as { balance: number };
  assert.equal(bal.balance, 100);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 1);
});

test("webhook: concurrent different eventIds for one order credit only once (conditional claim)", async () => {
  const { privateKey, publicKey } = pemPair();
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  seedOrder(db, "order_3", "user_3");
  const env = {
    SITE_URL: "",
    WAFFO_ENV: "test",
    WAFFO_STORE_ID: "store_1",
    DB: mockDb(db),
  } as unknown as Env;
  const a = signedEvent(privateKey, "evt_C", "order_3");
  const b = signedEvent(privateKey, "evt_D", "order_3");
  const [ra, rb] = await Promise.all([
    handleWaffoWebhook(env, a.rawBody, a.header, { webhookPublicKeyOverride: publicKey }),
    handleWaffoWebhook(env, b.rawBody, b.header, { webhookPublicKeyOverride: publicKey }),
  ]);
  assert.equal([ra, rb].filter((r) => r.credited).length, 1);
  const bal = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = 'user_3'`).get() as { balance: number };
  assert.equal(bal.balance, 20);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 1);
});

test("webhook: order.completed on failed/refunded order → 200, recorded for manual review, not credited, idempotent", async () => {
  const { privateKey, publicKey } = pemPair();
  for (const st of ["failed", "refunded"]) {
    const db = new DatabaseSync(":memory:");
    applyMigration(db);
    const orderId = `order_${st}`;
    const userId = `user_${st}`;
    seedOrder(db, orderId, userId);
    db.prepare(`UPDATE emerald_orders SET status = ? WHERE order_id = ?`).run(st, orderId);
    const env = {
      SITE_URL: "",
      WAFFO_ENV: "test",
      WAFFO_STORE_ID: "store_1",
      DB: mockDb(db),
    } as unknown as Env;

    const ev = signedEvent(privateKey, `evt_${st}`, orderId);
    const r1 = await handleWaffoWebhook(env, ev.rawBody, ev.header, { webhookPublicKeyOverride: publicKey });
    assert.equal(r1.status, 200, st);
    assert.equal(r1.manualReview, true, st);
    assert.notEqual(r1.credited, true, st);

    const row = db.prepare(
      `SELECT outcome, review_reason, order_id FROM waffo_webhook_events WHERE event_type = 'order.completed' AND event_id = ?`,
    ).get(`evt_${st}`) as { outcome: string; review_reason: string; order_id: string };
    assert.equal(row.outcome, "manual_review", st);
    assert.equal(row.review_reason, `order_status_${st}`, st);
    assert.equal(row.order_id, orderId, st);

    // repeat delivery of the same event
    const r2 = await handleWaffoWebhook(env, ev.rawBody, ev.header, { webhookPublicKeyOverride: publicKey });
    assert.equal(r2.status, 200, st);
    // a different event id for the same terminal order
    const ev2 = signedEvent(privateKey, `evt_${st}_2`, orderId);
    const r3 = await handleWaffoWebhook(env, ev2.rawBody, ev2.header, { webhookPublicKeyOverride: publicKey });
    assert.equal(r3.status, 200, st);

    assert.equal(count(db, `SELECT COUNT(*) AS n FROM waffo_webhook_events`), 2, st);
    assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 0, st);
    assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_wallets WHERE balance > 0`), 0, st);
    const after = db.prepare(`SELECT status FROM emerald_orders WHERE order_id = ?`).get(orderId) as { status: string };
    assert.equal(after.status, st);
  }
});

test("webhook: order.completed with no local order → 500 (race with local write), nothing recorded", async () => {
  const { privateKey, publicKey } = pemPair();
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  const env = {
    SITE_URL: "",
    WAFFO_ENV: "test",
    WAFFO_STORE_ID: "store_1",
    DB: mockDb(db),
  } as unknown as Env;
  const ev = signedEvent(privateKey, "evt_missing", "order_not_written_yet");
  const r = await handleWaffoWebhook(env, ev.rawBody, ev.header, { webhookPublicKeyOverride: publicKey });
  assert.equal(r.status, 500);
  assert.equal(r.body, "order_unmatched");
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM waffo_webhook_events`), 0);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 0);

  // Local order row appears later → retry credits once.
  seedOrder(db, "order_not_written_yet", "user_late");
  const r2 = await handleWaffoWebhook(env, ev.rawBody, ev.header, { webhookPublicKeyOverride: publicKey });
  assert.equal(r2.status, 200);
  assert.equal(r2.credited, true);
  const bal = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = 'user_late'`).get() as { balance: number };
  assert.equal(bal.balance, 20);
});

function prodEnv(db: DatabaseSync, privateKey: string): Env {
  return {
    SITE_URL: "https://skingenerator.site",
    PAYMENTS_CLOSED: "false",
    WAFFO_ENV: "prod",
    PAYMENT_MERCHANT_ID: "MER_prod",
    PAYMENT_PRIVATE_KEY: privateKey,
    WAFFO_STORE_ID: "store_prod",
    WAFFO_PRODUCT_ID_EMERALD_20: "PROD_20",
    WAFFO_PRODUCT_ID_EMERALD_100: "PROD_100",
    DB: mockDb(db),
  } as unknown as Env;
}

function signedProdEvent(privateKey: string, eventId: string, orderId: string) {
  const rawBody = JSON.stringify({
    eventType: "order.completed",
    eventId,
    mode: "prod",
    storeId: "store_prod",
    data: { orderId: `ORD_${eventId}`, orderMerchantExternalId: orderId },
  });
  const t = String(Date.now());
  const sig = createSign("RSA-SHA256").update(`${t}.${rawBody}`).end().sign(privateKey).toString("base64");
  return { rawBody, header: `t=${t},v1=${sig}` };
}

test("production webhook: verified prod receipt credits once, duplicate is idempotent, tampered body 401", async () => {
  const { privateKey, publicKey } = pemPair();
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  seedOrder(db, "order_prod_1", "user_prod_1", "emerald_100", 100);
  const env = prodEnv(db, privateKey);
  const ev = signedProdEvent(privateKey, "evt_prod_1", "order_prod_1");

  // SDK verifyWebhook() facade under the prod environment from waffoEnvMode().
  assert.equal(await verifyWaffoWebhookSignature(ev.rawBody, ev.header, "prod", publicKey), true);
  const first = await handleWaffoWebhook(env, ev.rawBody, ev.header, { webhookPublicKeyOverride: publicKey });
  assert.equal(first.status, 200);
  assert.equal(first.credited, true);
  const bal1 = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = 'user_prod_1'`).get() as { balance: number };
  assert.equal(bal1.balance, 100);

  // Same order re-delivered → duplicate receipt, no second credit.
  const second = await handleWaffoWebhook(env, ev.rawBody, ev.header, { webhookPublicKeyOverride: publicKey });
  assert.equal(second.status, 200);
  assert.equal(second.duplicate, true);
  const bal2 = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = 'user_prod_1'`).get() as { balance: number };
  assert.equal(bal2.balance, 100);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger WHERE user_id = 'user_prod_1'`), 1);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM waffo_webhook_events`), 1);

  // Tampered payload never re-signed → RSA verification fails → 401, nothing recorded.
  const tampered = ev.rawBody.replace("ORD_evt_prod_1", "ORD_tampered");
  const bad = await handleWaffoWebhook(env, tampered, ev.header, { webhookPublicKeyOverride: publicKey });
  assert.equal(bad.status, 401);
  const bal3 = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = 'user_prod_1'`).get() as { balance: number };
  assert.equal(bal3.balance, 100);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM waffo_webhook_events`), 1);
});

test("production webhook: test-mode receipts are rejected (403) on prod", async () => {
  const { privateKey, publicKey } = pemPair();
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  seedOrder(db, "order_prod_2", "user_prod_2");
  const env = prodEnv(db, privateKey);
  // signedEvent emits mode:"test" payloads.
  const ev = signedEvent(privateKey, "evt_prod_testmode", "order_prod_2");
  const res = await handleWaffoWebhook(env, ev.rawBody, ev.header, { webhookPublicKeyOverride: publicKey });
  assert.equal(res.status, 403);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 0);
});
