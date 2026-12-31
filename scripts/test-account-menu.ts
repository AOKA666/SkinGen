import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import test from "node:test";
import { AccountMenu } from "../src/components/AccountMenu.tsx";
import { DEFAULT_RETURN_TO, safeReturnTo } from "../shared/safe-return.ts";
import {
  getWorkbenchState,
  resetWorkbenchForTests,
  setWorkbenchGenerateFnForTests,
  startGenerate,
} from "../src/lib/workbench-store.ts";
import type { GenerateSuccess, Job } from "../contracts/types.ts";

function renderMenu(userLabel: string, forceOpen = true): string {
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: ["/"] },
      createElement(AccountMenu, { userLabel, forceOpen, onSignedOut: () => undefined }),
    ),
  );
}

function okJob(overrides: Partial<Job> = {}): Job {
  return {
    job_id: "test-job",
    job_type: "generate",
    job_status: "succeeded",
    source: "text",
    model: "classic",
    look_id: null,
    backend: "live",
    stub_label: null,
    asset_url: "/api/assets/test.png",
    raw_asset_url: null,
    conversion_method: null,
    relay_http_status: null,
    relay_model: null,
    relay_endpoint: null,
    relay_outcome: null,
    relay_error_type: null,
    relay_error_code: null,
    relay_error_summary: null,
    entitlement_charged: false,
    error_code: null,
    error_message: null,
    created_at: "2026-11-29T00:00:00.000Z",
    updated_at: "2026-11-29T00:00:00.000Z",
    expires_at: null,
    ...overrides,
  };
}

test("signed-in nav is not a link to /account and Sign out is in the username menu", () => {
  const html = renderMenu("Ada", true);
  assert.equal(/href\s*=\s*["']\/account["']/.test(html), false, "username menu must not link to /account");
  assert.equal(/href\s*=\s*["']\/account\?/.test(html), false);
  assert.match(html, /Sign out/);
  assert.match(html, /Ada/);
  assert.match(html, /role="menu"/);
  assert.match(html, /nav-account-trigger/);
});

test("closed username control still has no /account href", () => {
  const html = renderMenu("Ada", false);
  assert.equal(/href\s*=\s*["']\/account["']/.test(html), false);
  assert.equal(html.includes("Sign out"), false);
  assert.match(html, /Ada/);
});

test("safeReturnTo defaults to / and does not land on /account", () => {
  assert.equal(DEFAULT_RETURN_TO, "/");
  assert.equal(safeReturnTo(null), "/");
  assert.equal(safeReturnTo(undefined), "/");
  assert.equal(safeReturnTo(""), "/");
  assert.equal(safeReturnTo("/account"), "/");
  assert.equal(safeReturnTo("/account?next=1"), "/");
  assert.equal(safeReturnTo("https://evil.example/"), "/");
  assert.equal(safeReturnTo("//evil.example"), "/");
  assert.equal(safeReturnTo("/api/logout"), "/");
  assert.equal(safeReturnTo("/faq"), "/faq");
  assert.equal(safeReturnTo("/"), "/");
});

test("generate state survives a Home unmount and applies success once without a second POST", async () => {
  resetWorkbenchForTests();
  let posts = 0;
  let resolveJob!: (value: GenerateSuccess) => void;
  const pending = new Promise<GenerateSuccess>((resolve) => {
    resolveJob = resolve;
  });
  setWorkbenchGenerateFnForTests(async () => {
    posts += 1;
    return pending;
  });

  const first = startGenerate({ source: "text" });
  const during = getWorkbenchState();
  assert.equal(during.phase, "generating");
  assert.ok(during.startedAt, "startedAt is recorded");
  assert.ok(during.inFlight, "in-flight promise is kept on the store");
  const startedAt = during.startedAt;

  // Simulate leaving / (unmount Home) and coming back: the module store remains.
  const afterRemount = getWorkbenchState();
  assert.equal(afterRemount.phase, "generating");
  assert.equal(afterRemount.startedAt, startedAt);
  const second = startGenerate({ source: "text" });
  assert.equal(second, first, "a second start must reuse the in-flight promise");
  assert.equal(posts, 1, "must not POST /api/generate a second time");

  resolveJob({
    ok: true,
    backend: "live",
    job: okJob(),
    entitlement: {
      plan_code: "free_guest",
      plan_status: "none",
      period_start: "2026-11-01T00:00:00.000Z",
      period_end: "2026-12-01T00:00:00.000Z",
      gen_success_limit: 1,
      gen_success_limit_pending: false,
      gen_success_used: 0,
      gen_remaining: 1,
      gen_unlimited: false,
      max_concurrent_jobs: 1,
      max_upload_bytes: 8388608,
      max_upload_bytes_pending: true,
      gen_jobs_per_hour_limit: 2,
      export_jobs_per_day_limit: 20,
      export_jobs_today_used: 0,
      mcpack_export_enabled: true,
      watermark_on_skin_file: false,
      cloud_save_enabled: false,
      payments_closed: true,
      remix_consumes_quota: true,
      remix_consumes_quota_pending: true,
    },
  });
  await first;
  await second;
  const done = getWorkbenchState();
  assert.equal(done.phase, "result");
  assert.equal(posts, 1);
  assert.ok(done.job && done.job.job_id === "test-job");
  assert.ok(done.skinUrl && done.skinUrl.includes("/api/assets/test.png"));
  assert.equal(done.inFlight, null);
  resetWorkbenchForTests();
});
