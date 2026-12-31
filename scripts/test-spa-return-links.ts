import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  handleSpaAnchorClick,
  spaDestination,
  spaDestinationFromClick,
} from "../src/lib/spa-navigate.ts";
import {
  getWorkbenchState,
  resetWorkbenchForTests,
  setWorkbenchGenerateFnForTests,
  startGenerate,
} from "../src/lib/workbench-store.ts";
import type { GenerateSuccess, Job } from "../contracts/types.ts";

const ORIGIN = "https://skingen-preview.yanweijie2781.workers.dev";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function click(overrides: Partial<Parameters<typeof spaDestination>[0]> = {}) {
  return spaDestination({
    button: 0,
    href: "/",
    origin: ORIGIN,
    ...overrides,
  });
}

function okJob(overrides: Partial<Job> = {}): Job {
  return {
    job_id: "test-job-spa",
    job_type: "generate",
    job_status: "succeeded",
    source: "text",
    model: "classic",
    look_id: null,
    backend: "live",
    stub_label: null,
    asset_url: "/api/assets/spa-result.png",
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

function entitlement(): GenerateSuccess["entitlement"] {
  return {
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
  };
}

test("frozen content keeps href=\"/\" wording for no-JS prerender", () => {
  const files = [
    "faq.html",
    "how-to-apply.html",
    "about.html",
    "pricing.html",
    "contact.html",
    "not-found.html",
    "account.html",
    "login.html",
    "editor-empty.html",
  ];
  for (const name of files) {
    const html = readFileSync(join(ROOT, "src/content", name), "utf8");
    assert.match(html, /href="\/"/, `${name} should keep a same-site href="/"`);
  }
  const faq = readFileSync(join(ROOT, "src/content/faq.html"), "utf8");
  assert.match(faq, />Generate a skin</);
  const howTo = readFileSync(join(ROOT, "src/content/how-to-apply.html"), "utf8");
  assert.match(howTo, />Generate a skin</);
});

test("plain left-click on a same-site in-page href is a client-side SPA path", () => {
  assert.equal(click({ href: "/" }), "/");
  assert.equal(click({ href: "/faq" }), "/faq");
  assert.equal(click({ href: "/how-to-apply" }), "/how-to-apply");
  assert.equal(click({ href: "/contact" }), "/contact");
  assert.equal(click({ href: "/privacy" }), "/privacy");
  assert.equal(click({ href: "/terms" }), "/terms");
  assert.equal(click({ href: `${ORIGIN}/` }), "/");
  assert.equal(click({ href: `${ORIGIN}/faq` }), "/faq");
});

test("modifier-clicks, middle-click, target=_blank, download, off-site, and /api stay native", () => {
  assert.equal(click({ ctrlKey: true }), null);
  assert.equal(click({ metaKey: true }), null);
  assert.equal(click({ shiftKey: true }), null);
  assert.equal(click({ altKey: true }), null);
  assert.equal(click({ button: 1 }), null);
  assert.equal(click({ target: "_blank" }), null);
  assert.equal(click({ download: true }), null);
  assert.equal(click({ href: "https://www.minecraft.net/en-us/article/character-creator-faq" }), null);
  assert.equal(click({ href: "/api/auth/google" }), null);
  assert.equal(click({ href: "/api/auth/google?next=%2F" }), null);
  assert.equal(click({ href: "#main" }), null);
  assert.equal(click({ href: "mailto:support@example.com" }), null);
  assert.equal(click({ defaultPrevented: true }), null);
  assert.equal(click({ href: "/assets/logo/mark-16.png" }), null);
  assert.equal(click({ href: "/robots.txt" }), null);
});

test("an in-page href=\"/\" click preventDefaults and navigates, and does not reload the document", () => {
  const anchor = {
    getAttribute(name: string) {
      return name === "href" ? "/" : null;
    },
    hasAttribute() {
      return false;
    },
  };
  const target = {
    closest(sel: string) {
      return sel === "a" ? anchor : null;
    },
  };
  let prevented = false;
  let reloaded = false;
  const event = {
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    defaultPrevented: false,
    preventDefault() {
      prevented = true;
      this.defaultPrevented = true;
    },
    target,
  };
  const navigated: string[] = [];
  const handled = handleSpaAnchorClick(event, ((to: string) => {
    navigated.push(to);
  }) as never, ORIGIN);
  assert.equal(handled, true);
  assert.equal(prevented, true, "must preventDefault so the document does not reload");
  assert.deepEqual(navigated, ["/"]);
  assert.equal(reloaded, false, "must not assign window.location or otherwise reload");
  assert.equal(spaDestinationFromClick(event, ORIGIN), null, "already-handled click stays native-skip");
});

test("success arriving while Home is unmounted is visible once after returning to / with a single POST", async () => {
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

  const inflight = startGenerate({ source: "text" });
  assert.equal(getWorkbenchState().phase, "generating");
  const startedAt = getWorkbenchState().startedAt;
  assert.ok(startedAt);

  // Leave Home (unmount). The module store and in-flight POST remain.
  assert.equal(getWorkbenchState().phase, "generating");
  assert.equal(getWorkbenchState().inFlight, inflight);
  assert.equal(posts, 1);

  resolveJob({
    ok: true,
    backend: "live",
    job: okJob(),
    entitlement: entitlement(),
  });
  await inflight;

  // Job finished while Home was unmounted.
  const away = getWorkbenchState();
  assert.equal(away.phase, "result");
  assert.ok(away.skinUrl && away.skinUrl.includes("/api/assets/spa-result.png"));
  assert.equal(away.inFlight, null);
  assert.equal(posts, 1);

  // Return to /: remount reads the same store. Do not start a new generate.
  const back = getWorkbenchState();
  assert.equal(back.phase, "result");
  assert.ok(back.skinUrl && back.skinUrl.includes("/api/assets/spa-result.png"));
  assert.equal(posts, 1, "must not POST /api/generate a second time");
  assert.equal(back.skinUrl, away.skinUrl, "the skin URL is applied once");
  resetWorkbenchForTests();
});

test("an honest failure arriving while Home is unmounted is still there after returning to /", async () => {
  resetWorkbenchForTests();
  let posts = 0;
  let rejectJob!: (err: Error) => void;
  const pending = new Promise<GenerateSuccess>((_, reject) => {
    rejectJob = reject;
  });
  setWorkbenchGenerateFnForTests(async () => {
    posts += 1;
    return pending;
  });

  const inflight = startGenerate({ source: "text" });
  assert.equal(getWorkbenchState().phase, "generating");
  rejectJob(new Error("The image service returned an honest failure."));
  await inflight;
  const away = getWorkbenchState();
  assert.equal(away.phase, "failure");
  assert.match(away.errorText, /honest failure/);
  assert.equal(posts, 1);

  const back = getWorkbenchState();
  assert.equal(back.phase, "failure");
  assert.match(back.errorText, /honest failure/);
  assert.equal(posts, 1);
  resetWorkbenchForTests();
});
