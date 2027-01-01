// @ts-nocheck — Node sqlite types unavailable in app tsconfig.
import assert from "node:assert/strict";
import test from "node:test";
import { createSign, generateKeyPairSync } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import type { Env } from "../worker/types.ts";

// ---------------------------------------------------------------------------
// @waffo/pancake-ts SDK substitution for tests.
//
// worker/payments/webhook.ts verifies every receipt through the official
// SDK's verifyWebhook(), which checks the `t=<ms>,v1=<base64 RSA-SHA256 of
// "${t}.${rawBody}">` header against the SDK built-in per-environment
// (test/prod) public keys. Tests cannot sign receipts the real built-in keys
// accept, so the SDK module is substituted — before any worker module loads,
// via node:module customization hooks (no extra flags, no production code
// change) — with a stub that keeps the full RSA verification contract: same
// header format, one key per environment, boolean result, fail closed. Its
// "built-in" keys are the locally generated pairs below, so a receipt only
// verifies in the environment it was signed for and nothing ever skips
// verification.
// ---------------------------------------------------------------------------

function pemPair() {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return { privateKey, publicKey };
}

const testKeys = pemPair(); // built-in key stand-in for the WAFFO_ENV=test environment
const prodKeys = pemPair(); // built-in key stand-in for the WAFFO_ENV=prod environment

const sdkStubSource = `
import { verify } from "node:crypto";
const BUILT_IN_KEYS = {
  test: ${JSON.stringify(testKeys.publicKey)},
  prod: ${JSON.stringify(prodKeys.publicKey)},
};
export function verifyWebhook(rawBody, signatureHeader, options) {
  const directKey = options && typeof options === "object" && typeof options.publicKey === "string" ? options.publicKey.trim() : "";
  const environment = typeof options === "string" ? options : options && typeof options === "object" ? options.environment : undefined;
  const publicKey =
    directKey || (environment === "test" ? BUILT_IN_KEYS.test : environment === "prod" ? BUILT_IN_KEYS.prod : "");
  if (!publicKey) throw new Error("invalid_environment");
  if (typeof rawBody !== "string" || typeof signatureHeader !== "string") throw new Error("invalid_args");
  const header = signatureHeader.trim();
  const marker = ",v1=";
  const markerAt = header.indexOf(marker);
  if (!header.startsWith("t=") || markerAt < 0) throw new Error("malformed_header");
  const t = header.slice(2, markerAt);
  const v1 = header.slice(markerAt + marker.length);
  if (!/^[0-9]+$/.test(t) || v1.length === 0) throw new Error("malformed_header");
  if (Math.abs(Date.now() - Number(t)) > 5 * 60 * 1000) throw new Error("expired_signature");
  const ok = verify("RSA-SHA256", Buffer.from(t + "." + rawBody, "utf8"), publicKey, Buffer.from(v1, "base64"));
  if (!ok) throw new Error("invalid_signature");
  return JSON.parse(rawBody);
}
`;

const hooksSource = `
const STUB_URL = "mock:@waffo/pancake-ts";
const STUB_SOURCE = ${JSON.stringify(sdkStubSource)};
export function resolve(specifier, context, nextResolve) {
  if (specifier === "@waffo/pancake-ts") return { url: STUB_URL, shortCircuit: true };
  return nextResolve(specifier, context);
}
export async function load(url, context, nextLoad) {
  if (url === STUB_URL) return { format: "module", source: STUB_SOURCE, shortCircuit: true };
  return nextLoad(url, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(hooksSource)}`, import.meta.url);

// Worker modules import the (stubbed) SDK, so they are only loaded after the
// hooks above are registered.
const {
  EMERALD_PACKS,
  parseEmeraldSku,
  hasWaffoPaymentConfig,
  previewTestCheckoutOpen,
  createEmeraldCheckoutSession,
  handleWaffoWebhook,
  reconcileEmeraldOrderFromWaffo,
  verifyWaffoWebhookSignature,
} = await import("../worker/payments/index.ts");
const { paymentMerchantId, paymentPrivateKey } = await import("../worker/payments/config.ts");

function applyMigration(db: DatabaseSync) {
  db.exec(readFileSync(new URL("../migrations/0009_shipsite_events.sql", import.meta.url), "utf8"));
  // Minimal users table for FK
  db.exec(`CREATE TABLE IF NOT EXISTS users (user_id TEXT PRIMARY KEY, email TEXT);`);
  db.exec(readFileSync(new URL("../migrations/0007_emerald_waffo_orders.sql", import.meta.url), "utf8"));
  db.exec(readFileSync(new URL("../migrations/0019_starter_pack.sql", import.meta.url), "utf8"));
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
  // Receipt-verification keys are SDK built-ins now and are not part of
  // payment config completeness, so the production gate passes without any
  // receipt-verification binding.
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
    WAFFO_STORE_ID: prod.WAFFO_STORE_ID,
    WAFFO_PRODUCT_ID_EMERALD_20: prod.WAFFO_PRODUCT_ID_EMERALD_20,
    WAFFO_PRODUCT_ID_EMERALD_100: prod.WAFFO_PRODUCT_ID_EMERALD_100,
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
  const privateKey = testKeys.privateKey;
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

test("webhook verifies the receipt via SDK verifyWebhook() (test env) and credits Emerald idempotently", async () => {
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
  const sig = createSign("RSA-SHA256").update(`${t}.${rawBody}`).end().sign(testKeys.privateKey).toString("base64");
  const header = `t=${t},v1=${sig}`;

  // verifyWebhook() path under WAFFO_ENV=test: the receipt verifies with the
  // matching environment key and never with the other environment's key.
  assert.equal(await verifyWaffoWebhookSignature(rawBody, header, "test"), true);
  assert.equal(await verifyWaffoWebhookSignature(rawBody, header, "prod"), false);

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
  const sig = createSign("RSA-SHA256").update(`${t}.${rawBody}`).end().sign(testKeys.privateKey).toString("base64");
  const header = `t=${t},v1=${sig}`;
  // Preview (WAFFO_ENV=test) verifies the receipt, then refuses the prod-mode
  // payload before any local write.
  const res = await handleWaffoWebhook(envPreviewProdMode, rawBody, header);
  assert.equal(res.status, 403);

  const envProd = {
    SITE_URL: "https://skingenerator.site",
    WAFFO_ENV: "test",
    DB: mockDb(db),
  } as unknown as Env;
  // Production never accepts a WAFFO_ENV=test delivery; refused before
  // verification. Nothing is credited or recorded either way.
  const res2 = await handleWaffoWebhook(envProd, rawBody, header);
  assert.equal(res2.status, 403);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM waffo_webhook_events`), 0);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 0);
});

function seedOrder(db: DatabaseSync, orderId = "order_1", userId = "user_1", sku = "emerald_20", emeralds = 20) {
  db.prepare(`INSERT OR IGNORE INTO users (user_id, email) VALUES (?, ?)`).run(userId, "a@example.com");
  db.prepare(
    `INSERT INTO emerald_orders (order_id, user_id, sku_code, amount_cents, emeralds_granted, currency, status, payment_provider, created_at)
     VALUES (?, ?, ?, 500, ?, 'USD', 'created', 'waffo_pancake', '2026-12-09T02:00:00.000Z')`,
  ).run(orderId, userId, sku, emeralds);
}

function signedEvent(eventId: string, orderId: string, privateKey: string = testKeys.privateKey) {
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
  const ev = signedEvent("evt_fail_1", "order_1");

  const first = await handleWaffoWebhook(failing, ev.rawBody, ev.header);
  assert.ok(first.status >= 500, `expected non-2xx, got ${first.status}`);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM waffo_webhook_events`), 0, "event must not be recorded on failure");
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 0, "ledger rolled back");
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_wallets WHERE balance > 0`), 0);
  const st1 = db.prepare(`SELECT status FROM emerald_orders WHERE order_id = 'order_1'`).get() as { status: string };
  assert.equal(st1.status, "created");

  const retry = await handleWaffoWebhook(healthy, ev.rawBody, ev.header);
  assert.equal(retry.status, 200);
  assert.equal(retry.credited, true);
  const bal = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = 'user_1'`).get() as { balance: number };
  assert.equal(bal.balance, 20);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM waffo_webhook_events`), 1);

  const again = await handleWaffoWebhook(healthy, ev.rawBody, ev.header);
  assert.equal(again.status, 200);
  assert.equal(again.duplicate, true);
  const bal2 = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = 'user_1'`).get() as { balance: number };
  assert.equal(bal2.balance, 20);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 1);
});

test("webhook: same order with different eventIds credits only once", async () => {
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  seedOrder(db, "order_2", "user_2", "emerald_100", 100);
  const env = {
    SITE_URL: "",
    WAFFO_ENV: "test",
    WAFFO_STORE_ID: "store_1",
    DB: mockDb(db),
  } as unknown as Env;

  const a = signedEvent("evt_A", "order_2");
  const b = signedEvent("evt_B", "order_2");
  const ra = await handleWaffoWebhook(env, a.rawBody, a.header);
  const rb = await handleWaffoWebhook(env, b.rawBody, b.header);
  assert.equal(ra.credited, true);
  assert.equal(rb.status, 200);
  assert.equal(rb.duplicate, true);
  const bal = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = 'user_2'`).get() as { balance: number };
  assert.equal(bal.balance, 100);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 1);
});

test("webhook: concurrent different eventIds for one order credit only once (conditional claim)", async () => {
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  seedOrder(db, "order_3", "user_3");
  const env = {
    SITE_URL: "",
    WAFFO_ENV: "test",
    WAFFO_STORE_ID: "store_1",
    DB: mockDb(db),
  } as unknown as Env;
  const a = signedEvent("evt_C", "order_3");
  const b = signedEvent("evt_D", "order_3");
  const [ra, rb] = await Promise.all([
    handleWaffoWebhook(env, a.rawBody, a.header),
    handleWaffoWebhook(env, b.rawBody, b.header),
  ]);
  assert.equal([ra, rb].filter((r) => r.credited).length, 1);
  const bal = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = 'user_3'`).get() as { balance: number };
  assert.equal(bal.balance, 20);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 1);
});

test("webhook: order.completed on failed/refunded order → 200, recorded for manual review, not credited, idempotent", async () => {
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

    const ev = signedEvent(`evt_${st}`, orderId);
    const r1 = await handleWaffoWebhook(env, ev.rawBody, ev.header);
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
    const r2 = await handleWaffoWebhook(env, ev.rawBody, ev.header);
    assert.equal(r2.status, 200, st);
    // a different event id for the same terminal order
    const ev2 = signedEvent(`evt_${st}_2`, orderId);
    const r3 = await handleWaffoWebhook(env, ev2.rawBody, ev2.header);
    assert.equal(r3.status, 200, st);

    assert.equal(count(db, `SELECT COUNT(*) AS n FROM waffo_webhook_events`), 2, st);
    assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 0, st);
    assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_wallets WHERE balance > 0`), 0, st);
    const after = db.prepare(`SELECT status FROM emerald_orders WHERE order_id = ?`).get(orderId) as { status: string };
    assert.equal(after.status, st);
  }
});

test("webhook: order.completed with no local order → 500 (race with local write), nothing recorded", async () => {
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  const env = {
    SITE_URL: "",
    WAFFO_ENV: "test",
    WAFFO_STORE_ID: "store_1",
    DB: mockDb(db),
  } as unknown as Env;
  const ev = signedEvent("evt_missing", "order_not_written_yet");
  const r = await handleWaffoWebhook(env, ev.rawBody, ev.header);
  assert.equal(r.status, 500);
  assert.equal(r.body, "order_unmatched");
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM waffo_webhook_events`), 0);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 0);

  // Local order row appears later → retry credits once.
  seedOrder(db, "order_not_written_yet", "user_late");
  const r2 = await handleWaffoWebhook(env, ev.rawBody, ev.header);
  assert.equal(r2.status, 200);
  assert.equal(r2.credited, true);
  const bal = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = 'user_late'`).get() as { balance: number };
  assert.equal(bal.balance, 20);
});

test("webhook: verified receipt from a different store is rejected (403), nothing recorded", async () => {
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  seedOrder(db, "order_store_mismatch", "user_store_mismatch");
  const env = {
    SITE_URL: "",
    WAFFO_ENV: "test",
    WAFFO_STORE_ID: "store_1",
    DB: mockDb(db),
  } as unknown as Env;
  const rawBody = JSON.stringify({
    eventType: "order.completed",
    eventId: "evt_store_mismatch",
    mode: "test",
    storeId: "store_other",
    data: { orderId: "ORD_evt_store_mismatch", orderMerchantExternalId: "order_store_mismatch" },
  });
  const t = String(Date.now());
  const sig = createSign("RSA-SHA256").update(`${t}.${rawBody}`).end().sign(testKeys.privateKey).toString("base64");
  const res = await handleWaffoWebhook(env, rawBody, `t=${t},v1=${sig}`);
  assert.equal(res.status, 403);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM waffo_webhook_events`), 0);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 0);
  const order = db.prepare(`SELECT status FROM emerald_orders WHERE order_id = 'order_store_mismatch'`).get() as { status: string };
  assert.equal(order.status, "created");
});

test("webhook: missing, malformed and invalid signatures are always 401, nothing recorded", async () => {
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  seedOrder(db, "order_bad_sig", "user_bad_sig");
  const env = {
    SITE_URL: "",
    WAFFO_ENV: "test",
    WAFFO_STORE_ID: "store_1",
    DB: mockDb(db),
  } as unknown as Env;
  const ev = signedEvent("evt_bad_sig", "order_bad_sig");

  // SDK verifyWebhook() refuses malformed headers outright.
  assert.equal(await verifyWaffoWebhookSignature(ev.rawBody, "", "test"), false);
  assert.equal(await verifyWaffoWebhookSignature(ev.rawBody, "not-a-signature", "test"), false);
  assert.equal(await verifyWaffoWebhookSignature(ev.rawBody, "t=abc,v1=!!!", "test"), false);

  // Tampered payload never re-signed → invalid signature → 401.
  const tampered = ev.rawBody.replace("order_bad_sig", "order_tampered");
  const tamperedRes = await handleWaffoWebhook(env, tampered, ev.header);
  assert.equal(tamperedRes.status, 401);

  // Malformed signature header → 401.
  const malformedRes = await handleWaffoWebhook(env, ev.rawBody, "garbage");
  assert.equal(malformedRes.status, 401);

  // Missing signature header → 401.
  const missingRes = await handleWaffoWebhook(env, ev.rawBody, null);
  assert.equal(missingRes.status, 401);

  assert.equal(count(db, `SELECT COUNT(*) AS n FROM waffo_webhook_events`), 0);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 0);
  const wallet = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = 'user_bad_sig'`).get();
  assert.ok(!wallet, "no wallet may be created without a verified receipt");
  const order = db.prepare(`SELECT status FROM emerald_orders WHERE order_id = 'order_bad_sig'`).get() as { status: string };
  assert.equal(order.status, "created");
});

function prodEnv(db: DatabaseSync): Env {
  return {
    SITE_URL: "https://skingenerator.site",
    PAYMENTS_CLOSED: "false",
    WAFFO_ENV: "prod",
    PAYMENT_MERCHANT_ID: "MER_prod",
    PAYMENT_PRIVATE_KEY: prodKeys.privateKey,
    WAFFO_STORE_ID: "store_prod",
    WAFFO_PRODUCT_ID_EMERALD_20: "PROD_20",
    WAFFO_PRODUCT_ID_EMERALD_100: "PROD_100",
    DB: mockDb(db),
  } as unknown as Env;
}

function signedProdEvent(eventId: string, orderId: string, privateKey: string = prodKeys.privateKey) {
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
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  seedOrder(db, "order_prod_1", "user_prod_1", "emerald_100", 100);
  const env = prodEnv(db);
  const ev = signedProdEvent("evt_prod_1", "order_prod_1");

  // verifyWebhook() path under WAFFO_ENV=prod: matching environment key
  // verifies; the same receipt against the test environment key does not.
  assert.equal(await verifyWaffoWebhookSignature(ev.rawBody, ev.header, "prod"), true);
  assert.equal(await verifyWaffoWebhookSignature(ev.rawBody, ev.header, "test"), false);

  const first = await handleWaffoWebhook(env, ev.rawBody, ev.header);
  assert.equal(first.status, 200);
  assert.equal(first.credited, true);
  const bal1 = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = 'user_prod_1'`).get() as { balance: number };
  assert.equal(bal1.balance, 100);

  // Same order re-delivered → duplicate receipt, no second credit.
  const second = await handleWaffoWebhook(env, ev.rawBody, ev.header);
  assert.equal(second.status, 200);
  assert.equal(second.duplicate, true);
  const bal2 = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = 'user_prod_1'`).get() as { balance: number };
  assert.equal(bal2.balance, 100);
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM shipsite_events WHERE name='purchase'"), 1);
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM shipsite_events WHERE name='checkout_completed'"), 1);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger WHERE user_id = 'user_prod_1'`), 1);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM waffo_webhook_events`), 1);

  // Tampered payload never re-signed → verification fails → 401, nothing recorded.
  const tampered = ev.rawBody.replace("ORD_evt_prod_1", "ORD_tampered");
  const bad = await handleWaffoWebhook(env, tampered, ev.header);
  assert.equal(bad.status, 401);
  const bal3 = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = 'user_prod_1'`).get() as { balance: number };
  assert.equal(bal3.balance, 100);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM waffo_webhook_events`), 1);
});

test("production webhook: prod-key-signed test-mode receipt is 403; test-key-signed receipt never verifies (401)", async () => {
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  seedOrder(db, "order_prod_2", "user_prod_2");
  const env = prodEnv(db);

  // Valid prod-environment signature but test-mode payload → mode gate
  // refuses with 403 before any local write.
  const ev = signedEvent("evt_prod_testmode", "order_prod_2", prodKeys.privateKey);
  const res = await handleWaffoWebhook(env, ev.rawBody, ev.header);
  assert.equal(res.status, 403);

  // A receipt signed with the test-environment key never verifies against
  // the prod environment's built-in key → 401.
  const evWrongKey = signedEvent("evt_prod_wrongkey", "order_prod_2", testKeys.privateKey);
  const resWrongKey = await handleWaffoWebhook(env, evWrongKey.rawBody, evWrongKey.header);
  assert.equal(resWrongKey.status, 401);

  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger`), 0);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM waffo_webhook_events`), 0);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_wallets WHERE balance > 0`), 0);
});

test("guest quota ignores legacy cost flags, preserves usage across days and resets monthly (confirmed 1/month default)", async () => {
  const { checkGuestGenerateQuota } = await import("../worker/guest-quota");
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../migrations/0013_guest_quota.sql", import.meta.url), "utf8"));
  const env = { DB: mockDb(db) } as Env;
  const now = new Date().toISOString();
  const initial = await checkGuestGenerateQuota(env, "guest", now);
  assert.equal(initial.allowed, true);
  assert.equal(initial.limit, 1);
  // Legacy per-row cost flags are ignored; 0 used stays allowed even with old ai_paused=1.
  db.exec("UPDATE guest_quota SET day='2000-01-01', ai_paused=1, ai_cost_cents=9999, gen_success_used=0");
  const result = await checkGuestGenerateQuota(env, "guest", now);
  assert.equal(result.allowed, true);
  assert.equal(result.used, 0);
  // Reaching the confirmed 1/month limit blocks the next generation.
  db.exec("UPDATE guest_quota SET gen_success_used=1");
  const blocked = await checkGuestGenerateQuota(env, "guest", now);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.used, 1);
  // Crossing into a new UTC month resets usage to 0.
  db.exec("UPDATE guest_quota SET month_start='2000-01-01'");
  const reset = await checkGuestGenerateQuota(env, "guest", now);
  assert.equal(reset.allowed, true);
  assert.equal(reset.used, 0);
  db.close();
});

test("P0 webhook: WAFFO_WEBHOOK_PUBLIC_KEY Worker env override supports key rotation", async () => {
  const rotatedKeys = pemPair();
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  seedOrder(db, "order_rotated", "user_rotated", "emerald_20", 20);
  const env = {
    ...prodEnv(db),
    WAFFO_WEBHOOK_PUBLIC_KEY: rotatedKeys.publicKey,
  } as Env;

  const ev = signedProdEvent("evt_rotated", "order_rotated", rotatedKeys.privateKey);
  // Without override key, built-in prod key rejects it.
  assert.equal(await verifyWaffoWebhookSignature(ev.rawBody, ev.header, "prod"), false);
  // With explicit Worker env override, webhook verifies and credits once.
  const res = await handleWaffoWebhook(env, ev.rawBody, ev.header);
  assert.equal(res.status, 200);
  assert.equal(res.credited, true);
  const bal = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = 'user_rotated'`).get() as { balance: number };
  assert.equal(bal.balance, 20);
  db.close();
});

test("P0 webhook: refund.succeeded marks order refunded and records refund analytics once", async () => {
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  seedOrder(db, "order_ref_1", "user_ref_1", "emerald_20", 20);
  db.prepare(`UPDATE emerald_orders SET status = 'paid' WHERE order_id = 'order_ref_1'`).run();
  const env = prodEnv(db);

  const rawBody = JSON.stringify({
    eventType: "refund.succeeded",
    eventId: "evt_ref_1",
    mode: "prod",
    storeId: "store_prod",
    data: { orderId: "ORD_ref_1", orderMerchantExternalId: "order_ref_1" },
  });
  const t = String(Date.now());
  const sig = createSign("RSA-SHA256").update(`${t}.${rawBody}`).end().sign(prodKeys.privateKey).toString("base64");
  const header = `t=${t},v1=${sig}`;

  const first = await handleWaffoWebhook(env, rawBody, header);
  assert.equal(first.status, 200);
  assert.equal(first.refunded, true);
  const st = db.prepare(`SELECT status FROM emerald_orders WHERE order_id = 'order_ref_1'`).get() as { status: string };
  assert.equal(st.status, "refunded");
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM shipsite_events WHERE name='refund'"), 1);

  const second = await handleWaffoWebhook(env, rawBody, header);
  assert.equal(second.status, 200);
  assert.equal(second.duplicate, true);
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM shipsite_events WHERE name='refund'"), 1);
  db.close();
});

test("P0 reconciliation: GraphQL fallback credits once and subsequent webhook is an idempotent duplicate", async () => {
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  seedOrder(db, "order_rec_1", "user_rec_1", "emerald_20", 20);
  const env = prodEnv(db);

  // Wrong store or wrong testMode must NEVER credit.
  const wrongStore = await reconcileEmeraldOrderFromWaffo(env, "order_rec_1", {
    fetch: async () =>
      new Response(
        JSON.stringify({
          data: {
            payments: [
              {
                id: "PAY_wrong",
                orderId: "ORD_wrong",
                status: "succeeded",
                orderMerchantExternalId: "order_rec_1",
                onetimeOrder: { id: "ORD_wrong", status: "completed", testMode: false, store: { id: "store_other" } },
              },
            ],
          },
        }),
        { status: 200 },
      ),
  });
  assert.equal(wrongStore.reconciled, false);
  const wrongMode = await reconcileEmeraldOrderFromWaffo(env, "order_rec_1", {
    fetch: async () =>
      new Response(
        JSON.stringify({
          data: {
            payments: [
              {
                id: "PAY_test",
                orderId: "ORD_test",
                status: "succeeded",
                orderMerchantExternalId: "order_rec_1",
                onetimeOrder: { id: "ORD_test", status: "completed", testMode: true, store: { id: "store_prod" } },
              },
            ],
          },
        }),
        { status: 200 },
      ),
  });
  assert.equal(wrongMode.reconciled, false);

  // Matching prod payment succeeds -> credits once.
  const ok = await reconcileEmeraldOrderFromWaffo(env, "order_rec_1", {
    fetch: async (input) => {
      assert.match(String(input), /\/v1\/graphql$/);
      return new Response(
        JSON.stringify({
          data: {
            payments: [
              {
                id: "PAY_prod_1",
                orderId: "ORD_prod_1",
                status: "succeeded",
                orderMerchantExternalId: "order_rec_1",
                onetimeOrder: { id: "ORD_prod_1", status: "completed", testMode: false, store: { id: "store_prod" } },
              },
            ],
          },
        }),
        { status: 200 },
      );
    },
  });
  assert.equal(ok.reconciled, true);
  if (!ok.reconciled) return;
  assert.equal(ok.credited, 20);
  assert.equal(ok.duplicate, false);

  const bal1 = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = 'user_rec_1'`).get() as { balance: number };
  assert.equal(bal1.balance, 20);
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM shipsite_events WHERE name='purchase'"), 1);

  // Late webhook arrives for the same order -> duplicate, no double credit, no double analytics.
  const lateWebhook = signedProdEvent("evt_late_1", "order_rec_1");
  const wh = await handleWaffoWebhook(env, lateWebhook.rawBody, lateWebhook.header);
  assert.equal(wh.status, 200);
  assert.equal(wh.duplicate, true);
  const bal2 = db.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = 'user_rec_1'`).get() as { balance: number };
  assert.equal(bal2.balance, 20);
  assert.equal(count(db, `SELECT COUNT(*) AS n FROM emerald_ledger WHERE user_id = 'user_rec_1'`), 1);
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM shipsite_events WHERE name='purchase'"), 1);

  // Network errors fail soft.
  const netErr = await reconcileEmeraldOrderFromWaffo(env, "order_missing", {
    fetch: async () => {
      throw new Error("network down");
    },
  });
  assert.equal(netErr.reconciled, false);
  db.close();
});

test("P1 entitlement: gen_success_limit defaults to 1 and gen_success_limit_pending is false", async () => {
  const { loadEntitlement } = await import("../worker/session.ts");
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../migrations/0001_init.sql", import.meta.url), "utf8"));
  const env = { DB: mockDb(db) } as Env;
  const ent = await loadEntitlement(env, "guest-p1");
  assert.equal(ent.gen_success_limit, 1);
  assert.equal(ent.gen_success_limit_pending, false);
  assert.equal(ent.gen_remaining, 1);
  db.close();
});

test("P2 guest daily budget guardrail: warns once at ¥3, pauses at ¥5, counts failures/retries, resets next UTC day", async () => {
  const { checkAndRecordGuestAiBudget } = await import("../worker/guest-budget.ts");
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../migrations/0009_shipsite_events.sql", import.meta.url), "utf8"));
  db.exec(readFileSync(new URL("../migrations/0018_guest_daily_budget.sql", import.meta.url), "utf8"));
  const env = {
    DB: mockDb(db),
    GUEST_AI_DAILY_WARN_CENTS: "300",
    GUEST_AI_DAILY_PAUSE_CENTS: "500",
    GUEST_AI_COST_CENTS_TEXT: "100",
    GUEST_AI_COST_CENTS_IMAGE: "200",
  } as unknown as Env;

  // Attempt 1 (image = 200 fen): allowed, not warned yet
  const r1 = await checkAndRecordGuestAiBudget(env, "image", "2026-12-31T01:00:00.000Z");
  assert.equal(r1.allowed, true);
  if (!r1.allowed) return;
  assert.equal(r1.dailyCostCents, 200);
  assert.equal(r1.justWarned, false);

  // Attempt 2 (text = 100 fen -> 300 fen): hits ¥3 warn threshold once
  const r2 = await checkAndRecordGuestAiBudget(env, "text", "2026-12-31T02:00:00.000Z");
  assert.equal(r2.allowed, true);
  if (!r2.allowed) return;
  assert.equal(r2.dailyCostCents, 300);
  assert.equal(r2.warned, true);
  assert.equal(r2.justWarned, true);
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM shipsite_events WHERE name='guest_budget_warn'"), 1);

  // Attempt 3 (image = 200 fen -> 500 fen): hits ¥5 pause threshold; warn not duplicated
  const r3 = await checkAndRecordGuestAiBudget(env, "image", "2026-12-31T03:00:00.000Z");
  assert.equal(r3.allowed, true);
  if (!r3.allowed) return;
  assert.equal(r3.dailyCostCents, 500);
  assert.equal(r3.justWarned, false);
  assert.equal(r3.justPausedAfterAttempt, true);
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM shipsite_events WHERE name='guest_budget_warn'"), 1);
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM shipsite_events WHERE name='guest_budget_paused'"), 1);

  // Attempt 4 same day: blocked BEFORE calling model!
  const r4 = await checkAndRecordGuestAiBudget(env, "text", "2026-12-31T04:00:00.000Z");
  assert.equal(r4.allowed, false);
  if (r4.allowed) return;
  assert.equal(r4.reason, "guest_ai_budget_paused");
  assert.equal(r4.resetsAt, "2027-01-01T00:00:00.000Z");
  assert.equal(r4.dailyCostCents, 500);

  // Next UTC day: automatically resets and allows again.
  const r5 = await checkAndRecordGuestAiBudget(env, "text", "2027-01-01T00:00:01.000Z");
  assert.equal(r5.allowed, true);
  if (!r5.allowed) return;
  assert.equal(r5.dailyCostCents, 100);
  assert.equal(r5.attempts, 1);

  // Pause threshold = 0 disables guardrail.
  const disabled = await checkAndRecordGuestAiBudget(
    { ...env, GUEST_AI_DAILY_PAUSE_CENTS: "0" } as Env,
    "text",
    "2026-12-31T05:00:00.000Z",
  );
  assert.equal(disabled.allowed, true);
  db.close();

  // Fail-soft when migration 0018 table does not exist yet.
  const emptyDb = new DatabaseSync(":memory:");
  const soft = await checkAndRecordGuestAiBudget({ ...env, DB: mockDb(emptyDb) } as Env, "text", "2026-12-31T06:00:00.000Z");
  assert.equal(soft.allowed, true);
  emptyDb.close();
});

test("Starter uses the dedicated 99-cent product, resumes pending sessions and rejects a second purchase", async () => {
  const db = new DatabaseSync(":memory:");
  applyMigration(db);
  db.exec("INSERT INTO users(user_id) VALUES ('first'),('regular')");
  db.exec("INSERT INTO emerald_orders(order_id,user_id,sku_code,amount_cents,emeralds_granted,status,created_at) VALUES ('other','regular','emerald_20',500,20,'paid','2026-12-15')");
  const env = {DB:mockDb(db), SITE_URL:"", PAYMENTS_CLOSED:"false", WAFFO_ENV:"test",
    PAYMENT_MERCHANT_ID:"MER_test", PAYMENT_PRIVATE_KEY:testKeys.privateKey, WAFFO_STORE_ID:"store_1",
    WAFFO_PRODUCT_ID_EMERALD_20:"PROD_20", WAFFO_PRODUCT_ID_EMERALD_100:"PROD_100", WAFFO_PRODUCT_ID_EMERALD_10:"PROD_10"};
  let calls = 0;
  const buy = (userId="first") => createEmeraldCheckoutSession(env, {
    userId, sku:"emerald_10", successUrl:"https://example.org/pricing"
  }, {fetch:async (_,init) => {
    calls++;
    const body = JSON.parse(String(init.body));
    assert.equal(body.productId,"PROD_10");
    assert.equal(body.priceSnapshot.amount,"0.99");
    return Response.json({data:{sessionId:"test",checkoutUrl:"https://checkout.waffo.ai/test",expiresAt:"2099-01-01T00:00:00Z"}});
  }});
  assert.equal((await buy("regular")).code,"starter_used");
  const order = await buy();
  assert.equal(order.ok,true);
  assert.equal((await buy()).orderId,order.orderId);
  assert.equal(db.prepare("SELECT emeralds_granted FROM emerald_orders WHERE amount_cents=99").get().emeralds_granted,10);
  db.exec("UPDATE emerald_orders SET status='paid' WHERE user_id='first'");
  assert.equal((await buy()).code,"starter_used");
  assert.equal(calls,1);
});
