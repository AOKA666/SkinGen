// @ts-nocheck — Worker types live in tsconfig.worker.json; this test exercises worker/analytics-events.ts directly.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  handleSiteEventPost,
  reportCheckoutFailedFromResponse,
  reportCheckoutStartedFromResponse,
} from "../worker/analytics-events.ts";
import type { Env } from "../worker/types.ts";

const SCRIPT_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = existsSync(join(SCRIPT_ROOT, "src/components/ErrorBanner.tsx")) ? SCRIPT_ROOT : process.cwd();

type StoredEvent = {
  id: string;
  name: string;
  path: string;
  props: Record<string, string | number | boolean> | null;
  occurredAt: string;
  sid: string;
};

function makeFakeEnv(opts: { failInsert?: boolean } = {}) {
  const rows: StoredEvent[] = [];
  const env = {
    DB: {
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            return {
              async run() {
                if (opts.failInsert) throw new Error("simulated_db_failure");
                if (sql.includes("INSERT INTO shipsite_events")) {
                  rows.push({
                    id: String(args[0]),
                    name: String(args[1]),
                    path: String(args[2]),
                    props: typeof args[3] === "string" ? JSON.parse(args[3]) : null,
                    occurredAt: String(args[4]),
                    sid: String(args[5]),
                  });
                }
                return { success: true, meta: { changes: 1 } };
              },
            };
          },
        };
      },
    },
  } as unknown as Env;
  return { env, rows };
}

function makeWaitUntilCtx() {
  const pending: Promise<unknown>[] = [];
  return {
    ctx: {
      waitUntil(promise: Promise<unknown>) {
        pending.push(promise);
      },
    },
    async flush() {
      await Promise.all(pending);
    },
  };
}

test("handleSiteEventPost accepts price_view and split cta_click, refuses worker-only checkout_failed", async () => {
  const { env, rows } = makeFakeEnv();

  const priceViewRes = await handleSiteEventPost(
    new Request("https://skingenerator.site/api/_site/events", {
      method: "POST",
      headers: { "content-type": "application/json", "x-shipsite-qa-visit": "qa-1" },
      body: JSON.stringify({
        name: "price_view",
        path: "/pricing",
        props: { moment: "pricing", signed_in: false, checkout_status: "signed_out" },
        sid: "",
      }),
    }),
    env,
  );
  assert.equal(priceViewRes.status, 200);

  const ctaRes = await handleSiteEventPost(
    new Request("https://skingenerator.site/api/_site/events", {
      method: "POST",
      headers: { "content-type": "application/json", "x-shipsite-qa-visit": "qa-1" },
      body: JSON.stringify({
        name: "cta_click",
        path: "/",
        props: { source: "quota", moment: "quota", action: "sign_in", target: "login", guest: true },
        sid: "",
      }),
    }),
    env,
  );
  assert.equal(ctaRes.status, 200);

  for (const spoofed of ["checkout_failed", "checkout_started"]) {
    const blocked = await handleSiteEventPost(
      new Request("https://skingenerator.site/api/_site/events", {
        method: "POST",
        headers: { "content-type": "application/json", "x-shipsite-qa-visit": "qa-1" },
        body: JSON.stringify({ name: spoofed, path: "/api/payments/checkout", props: { status: 502 }, sid: "" }),
      }),
      env,
    );
    assert.equal(blocked.status, 400, `${spoofed} must be refused on public endpoint`);
  }

  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, "price_view");
  assert.ok(rows[0].id.startsWith("evt_"));
  assert.deepEqual(rows[0].props, { moment: "pricing", signed_in: false, checkout_status: "signed_out" });
  assert.equal(rows[1].name, "cta_click");
  assert.deepEqual(rows[1].props, {
    source: "quota",
    moment: "quota",
    action: "sign_in",
    target: "login",
    guest: true,
  });
});

test("reportCheckoutStartedFromResponse emits checkout_started with plan, plan_id, offer_id, order_id, provider", async () => {
  const { env, rows } = makeFakeEnv();
  const { ctx, flush } = makeWaitUntilCtx();
  const req = new Request("https://skingenerator.site/api/payments/checkout", {
    method: "POST",
    headers: { "content-type": "application/json", "x-shipsite-probe": "1" },
    body: JSON.stringify({ sku_code: "emerald_20" }),
  });
  const origBody = {
    ok: true,
    checkout_url: "https://checkout.waffo.ai/session/cs_1",
    session_id: "cs_1",
    order_id: "550e8400-e29b-41d4-a716-446655440000",
    sku: "emerald_20",
    expires_at: "2099-01-01T00:00:00.000Z",
  };
  const res = new Response(JSON.stringify(origBody), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

  const returned = await reportCheckoutStartedFromResponse(req, env, ctx, res, "/api/payments/checkout");
  await flush();

  assert.equal(returned.status, 200);
  assert.deepEqual(await returned.json(), origBody, "response body must remain readable and unaltered");
  assert.equal(rows.length, 1);
  assert.ok(rows[0].id.startsWith("evs_"));
  assert.equal(rows[0].name, "checkout_started");
  assert.equal(rows[0].path, "/api/payments/checkout");
  assert.deepEqual(rows[0].props, {
    plan: "emerald_20",
    plan_id: "emerald_20",
    offer_id: "emerald_20",
    order_id: "550e8400-e29b-41d4-a716-446655440000",
    provider: "waffo_pancake",
    probe: 1,
  });
});

test("reportCheckoutFailedFromResponse emits checkout_failed with safe scalar props and never leaks PII or breaks response", async () => {
  const { env, rows } = makeFakeEnv();
  const { ctx, flush } = makeWaitUntilCtx();
  const req = new Request("https://skingenerator.site/api/payments/checkout", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: "skingen_session=secret_token",
      "x-shipsite-probe": "1",
    },
    body: JSON.stringify({ sku_code: "emerald_100", email: "alice@example.com" }),
  });
  const reqClone = req.clone();
  // Simulate handleApi having already consumed the original request body.
  await req.json();

  const errBody = {
    ok: false,
    error: {
      code: "checkout_unavailable",
      message: "Upstream error for alice@example.com token=xyz",
    },
  };
  const res = new Response(JSON.stringify(errBody), {
    status: 502,
    headers: { "content-type": "application/json" },
  });

  const returned = await reportCheckoutFailedFromResponse(req, env, ctx, res, "/api/payments/checkout", reqClone);
  await flush();

  assert.equal(returned.status, 502);
  assert.deepEqual(await returned.json(), errBody, "error response must remain unaltered");
  assert.equal(rows.length, 1);
  assert.ok(rows[0].id.startsWith("evs_"));
  assert.equal(rows[0].name, "checkout_failed");
  assert.deepEqual(rows[0].props, {
    status: 502,
    code: "checkout_unavailable",
    provider: "waffo_pancake",
    plan: "emerald_100",
    plan_id: "emerald_100",
    probe: 1,
  });
  assert.equal(JSON.stringify(rows[0]).includes("alice@example.com"), false);
  assert.equal(JSON.stringify(rows[0]).includes("secret_token"), false);
});

test("reportCheckoutFailedFromResponse falls back to http_error, ignores unknown sku values, and survives DB errors", async () => {
  const { env, rows } = makeFakeEnv();
  const req = new Request("https://skingenerator.site/api/payments/checkout", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sku_code: "alice@example.com" }),
  });
  const res = new Response("Bad Gateway", { status: 502 });

  const returned = await reportCheckoutFailedFromResponse(req, env, undefined, res, "/api/payments/checkout");
  assert.equal(returned.status, 502);
  assert.equal(await returned.text(), "Bad Gateway");
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].props, {
    status: 502,
    code: "http_error",
    provider: "waffo_pancake",
  });

  // Top-level code truncation to 40 chars
  const longCode = "a".repeat(60);
  const res2 = new Response(JSON.stringify({ code: longCode }), { status: 400 });
  await reportCheckoutFailedFromResponse(
    new Request("https://skingenerator.site/api/payments/checkout", { method: "POST" }),
    env,
    undefined,
    res2,
    "/api/payments/checkout",
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[1].props?.code, "a".repeat(40));

  // DB failure must not throw or alter the response
  const failing = makeFakeEnv({ failInsert: true });
  const { ctx, flush } = makeWaitUntilCtx();
  const res3 = new Response(JSON.stringify({ error: { code: "auth_required" } }), { status: 401 });
  const out3 = await reportCheckoutFailedFromResponse(
    new Request("https://skingenerator.site/api/payments/checkout", { method: "POST" }),
    failing.env,
    ctx,
    res3,
    "/api/payments/checkout",
  );
  await flush();
  assert.equal(out3.status, 401);
});

test("ErrorBanner and PricingPage emit the expected split funnel event props", () => {
  const errorBanner = readFileSync(join(ROOT, "src/components/ErrorBanner.tsx"), "utf8");
  assert.match(errorBanner, /track\("paywall_shown",\s*\{\s*reason:\s*"quota",\s*moment:\s*"quota",\s*guest\s*\}\)/);
  assert.ok(errorBanner.includes('track("quota_sign_in"'));
  assert.ok(errorBanner.includes('target: "google_auth"'));
  assert.ok(errorBanner.includes('plan: "emerald_10"'));
  assert.match(errorBanner, /source:\s*"quota"/);
  assert.match(errorBanner, /moment:\s*"quota"/);

  const pricing = readFileSync(join(ROOT, "src/pages/PricingPage.tsx"), "utf8");
  assert.match(pricing, /priceViewSent\s*=\s*useRef\(false\)/);
  assert.match(pricing, /if\s*\(checkoutSuccess\s*\|\|\s*status\s*===\s*"loading"\s*\|\|\s*priceViewSent\.current\)\s*return;/);
  assert.match(pricing, /track\("price_view"/);
  assert.ok(pricing.includes('track("pricing_pack_click"'));
  assert.ok(pricing.includes('track("pack_checkout_resume"'));
  const checkout = readFileSync(join(ROOT, "src/lib/checkout.ts"), "utf8");
  for (const value of ['action: "start_checkout"', 'plan_id: sku', 'offer_id: sku', 'track("pack_checkout_redirect"', 'track("pack_checkout_error"']) {
    assert.ok(checkout.includes(value), value);
  }
});
