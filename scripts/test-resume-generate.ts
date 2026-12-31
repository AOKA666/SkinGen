import assert from "node:assert/strict";
import test from "node:test";
import { CONCURRENT_LIMIT_MESSAGE } from "../contracts/types.ts";
import { ApiError, SERVICE_INTERRUPTED_MESSAGE } from "../src/lib/api.ts";
import {
  GENERATING_COPY_LONGER,
  GENERATING_COPY_STILL_WORKING,
} from "../src/lib/generating-progress.ts";
import {
  CURRENT_GENERATE_JOB_STORAGE_KEY,
  INTERRUPTED_GENERATE_MATCH_SLACK_MS,
  getWorkbenchState,
  isInterruptedAttemptJob,
  isInterruptedGenerateError,
  isRecentFailedGenerate,
  jobFromErrorDetails,
  patchWorkbench,
  readCurrentGenerateJobId,
  resetWorkbenchForTests,
  resumeFromSession,
  resumeGenerateJob,
  setWorkbenchGenerateFnForTests,
  setWorkbenchGetJobFnForTests,
  setWorkbenchGetSessionFnForTests,
  setWorkbenchPollIntervalForTests,
  startGenerate,
} from "../src/lib/workbench-store.ts";
import type { Entitlement, GenerateSuccess, Job, JobStatusSuccess, SessionResponse } from "../contracts/types.ts";

function installMemorySessionStorage(): void {
  const mem = new Map<string, string>();
  const store = {
    getItem(key: string): string | null {
      return mem.has(key) ? mem.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      mem.set(key, String(value));
    },
    removeItem(key: string): void {
      mem.delete(key);
    },
    clear(): void {
      mem.clear();
    },
    key(index: number): string | null {
      return [...mem.keys()][index] ?? null;
    },
    get length() {
      return mem.size;
    },
  };
  Object.defineProperty(globalThis, "sessionStorage", { value: store, configurable: true });
}

function entitlement(overrides: Partial<Entitlement> = {}): Entitlement {
  return {
    plan_code: "free_guest",
    plan_status: "none",
    period_start: "2026-12-01T00:00:00.000Z",
    period_end: "2027-01-01T00:00:00.000Z",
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
    ...overrides,
  };
}

function job(overrides: Partial<Job> = {}): Job {
  return {
    job_id: "job-running",
    job_type: "generate",
    job_status: "running",
    source: "text",
    model: "classic",
    look_id: null,
    backend: "live",
    stub_label: null,
    asset_url: null,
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
    created_at: new Date(Date.now() - 8_000).toISOString(),
    updated_at: new Date().toISOString(),
    expires_at: null,
    ...overrides,
  };
}

function session(current: Job | null, ent: Entitlement = entitlement()): SessionResponse {
  return {
    ok: true,
    backend: "live",
    payments: { status: "closed", provider: null, mode: null },
    emerald_balance: null,
    subject: {
      subject_type: "guest",
      subject_id: "test-subject",
      auth_provider: null,
      display_name: null,
      email_hint: null,
    },
    entitlement: ent,
    analytics: { ga4_configured: false },
    turnstile: { configured: false },
    current_generate: current,
  };
}

function success(j: Job, ent: Entitlement = entitlement()): GenerateSuccess {
  return { ok: true, backend: "live", job: j, entitlement: ent };
}

function status(j: Job, ent: Entitlement = entitlement()): JobStatusSuccess {
  return { ok: true, backend: "live", job: j, entitlement: ent };
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

installMemorySessionStorage();

test("concurrent limit message is not the generating 'Stay on this page' copy", () => {
  assert.equal(CONCURRENT_LIMIT_MESSAGE, "A generation is already in progress.");
  assert.equal(CONCURRENT_LIMIT_MESSAGE.includes("Stay on this page"), false);
  assert.match(GENERATING_COPY_STILL_WORKING, /Stay on this page/);
  assert.match(GENERATING_COPY_LONGER, /Stay on this page/);
});

test("jobFromErrorDetails reads the running job off a 409 body", () => {
  const running = job();
  const found = jobFromErrorDetails({ job: running });
  assert.ok(found);
  assert.equal(found.job_id, "job-running");
  assert.equal(jobFromErrorDetails(undefined), null);
  assert.equal(jobFromErrorDetails({}), null);
});

test("409 concurrent_limit attaches to the existing job and shows generating, not a failure banner", async () => {
  resetWorkbenchForTests();
  setWorkbenchPollIntervalForTests(0);
  const running = job({ job_id: "job-409" });
  const done = job({
    job_id: "job-409",
    job_status: "succeeded",
    asset_url: "/api/jobs/job-409/asset",
  });
  let posts = 0;
  let polls = 0;
  let releasePoll!: () => void;
  const gate = new Promise<void>((resolve) => {
    releasePoll = resolve;
  });
  setWorkbenchGenerateFnForTests(async () => {
    posts += 1;
    throw new ApiError(409, "concurrent_limit", "A generation is already in progress. Stay on this page.", {
      job: running,
    });
  });
  setWorkbenchGetJobFnForTests(async (jobId) => {
    assert.equal(jobId, "job-409");
    polls += 1;
    if (polls === 1) {
      await gate;
      return status(running);
    }
    return status(done, entitlement({ gen_success_used: 1, gen_remaining: 2 }));
  });

  const first = startGenerate({ source: "text" });
  assert.equal(getWorkbenchState().phase, "generating");
  await flush();
  const mid = getWorkbenchState();
  assert.equal(mid.phase, "generating", "409 must not enter the failure phase");
  assert.notEqual(mid.errorText, "A generation is already in progress. Stay on this page.");
  assert.equal(mid.errorText, "");
  assert.equal(mid.job?.job_id, "job-409");
  assert.equal(readCurrentGenerateJobId(), "job-409");
  assert.equal(posts, 1);

  const second = startGenerate({ source: "text" });
  assert.equal(second, first);
  assert.equal(posts, 1, "must not POST /api/generate a second time while attaching");

  releasePoll();
  await first;
  const after = getWorkbenchState();
  assert.equal(after.phase, "result");
  assert.ok(after.skinUrl && after.skinUrl.includes("/api/jobs/job-409/asset"));
  assert.equal(after.errorText, "");
  assert.equal(after.inFlight, null);
  assert.equal(readCurrentGenerateJobId(), null);
  assert.ok(polls >= 2);
  resetWorkbenchForTests();
});

test("startGenerate does not POST when session already has a running generate", async () => {
  resetWorkbenchForTests();
  setWorkbenchPollIntervalForTests(0);
  const running = job({ job_id: "job-known" });
  const done = job({
    job_id: "job-known",
    job_status: "succeeded",
    asset_url: "/api/jobs/job-known/asset",
  });
  let posts = 0;
  let polls = 0;
  patchWorkbench({ session: session(running) });
  setWorkbenchGenerateFnForTests(async () => {
    posts += 1;
    return success(done);
  });
  setWorkbenchGetJobFnForTests(async () => {
    polls += 1;
    return status(done);
  });

  await startGenerate({ source: "text" });
  assert.equal(posts, 0, "must not POST a second generate while one is running");
  assert.ok(polls >= 1);
  assert.equal(getWorkbenchState().phase, "result");
  assert.ok(getWorkbenchState().skinUrl?.includes("/api/jobs/job-known/asset"));
  resetWorkbenchForTests();
});

test("Home mount / resumeFromSession restores a running job into the generating UI and then the result", async () => {
  resetWorkbenchForTests();
  setWorkbenchPollIntervalForTests(0);
  const running = job({ job_id: "job-reload" });
  const done = job({
    job_id: "job-reload",
    job_status: "succeeded",
    asset_url: "/api/jobs/job-reload/asset",
  });
  let posts = 0;
  let polls = 0;
  let releasePoll!: () => void;
  const gate = new Promise<void>((resolve) => {
    releasePoll = resolve;
  });
  setWorkbenchGenerateFnForTests(async () => {
    posts += 1;
    return success(done);
  });
  setWorkbenchGetJobFnForTests(async () => {
    polls += 1;
    if (polls === 1) {
      await gate;
      return status(running);
    }
    return status(done);
  });

  const pending = resumeFromSession(session(running));
  await flush();
  const mid = getWorkbenchState();
  assert.equal(mid.phase, "generating");
  assert.equal(mid.errorText, "");
  assert.equal(mid.job?.job_id, "job-reload");
  assert.ok(mid.startedAt);
  assert.equal(readCurrentGenerateJobId(), "job-reload");
  assert.equal(posts, 0);

  releasePoll();
  await pending;
  const after = getWorkbenchState();
  assert.equal(after.phase, "result");
  assert.ok(after.skinUrl?.includes("/api/jobs/job-reload/asset"));
  assert.equal(posts, 0);
  resetWorkbenchForTests();
});

test("resumeFromSession on a cold load does not restore an already-succeeded skin, keeping the original homepage stage", async () => {
  resetWorkbenchForTests();
  const done = job({
    job_id: "job-done",
    job_status: "succeeded",
    asset_url: "/api/jobs/job-done/asset",
  });
  globalThis.sessionStorage.setItem(CURRENT_GENERATE_JOB_STORAGE_KEY, "job-done");
  await resumeFromSession(session(done));
  const after = getWorkbenchState();
  assert.notEqual(after.phase, "result");
  assert.equal(after.skinUrl, null);
  assert.equal(after.job, null);
  assert.equal(readCurrentGenerateJobId(), null);
  resetWorkbenchForTests();
});

test("cold Home mount with a recent stale-failed current_generate stays empty, no failure banner", async () => {
  resetWorkbenchForTests();
  const failed = job({
    job_id: "job-failed",
    job_status: "failed",
    error_code: "job_failed",
    error_message: "This generate did not finish. You can try again.",
    updated_at: new Date().toISOString(),
  });
  assert.equal(isRecentFailedGenerate(failed), true);
  globalThis.sessionStorage.setItem(CURRENT_GENERATE_JOB_STORAGE_KEY, "job-failed");
  await resumeFromSession(session(failed));
  const after = getWorkbenchState();
  assert.equal(after.phase, "empty");
  assert.equal(after.errorText, "");
  assert.equal(after.skinUrl, null);
  assert.equal(after.inFlight, null);
  assert.notEqual(after.errorText, "This generate did not finish. You can try again.");
  assert.equal(readCurrentGenerateJobId(), null);
  resetWorkbenchForTests();
});

test("a stored mid-flight job id that is already failed is not shown on a cold load", async () => {
  resetWorkbenchForTests();
  const failed = job({
    job_id: "job-stored-failed",
    job_status: "failed",
    error_code: "job_failed",
    error_message: "This generate did not finish. You can try again.",
    updated_at: new Date().toISOString(),
  });
  globalThis.sessionStorage.setItem(CURRENT_GENERATE_JOB_STORAGE_KEY, "job-stored-failed");
  setWorkbenchGetJobFnForTests(async (jobId) => {
    assert.equal(jobId, "job-stored-failed");
    return status(failed);
  });
  await resumeFromSession(session(null));
  const after = getWorkbenchState();
  assert.equal(after.phase, "empty");
  assert.equal(after.errorText, "");
  assert.equal(readCurrentGenerateJobId(), null);
  resetWorkbenchForTests();
});

test("resumeFromSession does not clobber an in-flight POST already tracked on the store", async () => {
  resetWorkbenchForTests();
  let resolveJob!: (value: GenerateSuccess) => void;
  const pending = new Promise<GenerateSuccess>((resolve) => {
    resolveJob = resolve;
  });
  let posts = 0;
  setWorkbenchGenerateFnForTests(async () => {
    posts += 1;
    return pending;
  });
  const inflight = startGenerate({ source: "text" });
  assert.equal(getWorkbenchState().phase, "generating");
  await resumeFromSession(session(job({ job_id: "job-live" })));
  assert.equal(getWorkbenchState().phase, "generating");
  assert.equal(getWorkbenchState().inFlight, inflight);
  assert.equal(posts, 1);
  resolveJob(
    success(
      job({
        job_id: "job-live",
        job_status: "succeeded",
        asset_url: "/api/jobs/job-live/asset",
      }),
    ),
  );
  await inflight;
  assert.equal(getWorkbenchState().phase, "result");
  assert.equal(posts, 1);
  resetWorkbenchForTests();
});

test("resumeGenerateJob polls a zombie running row until a terminal failure", async () => {
  resetWorkbenchForTests();
  setWorkbenchPollIntervalForTests(0);
  const running = job({ job_id: "job-stale" });
  const failed = job({
    job_id: "job-stale",
    job_status: "failed",
    error_code: "job_failed",
    error_message: "This generate did not finish. You can try again.",
  });
  let polls = 0;
  setWorkbenchGetJobFnForTests(async () => {
    polls += 1;
    if (polls < 3) return status(running);
    return status(failed);
  });
  await resumeGenerateJob(running);
  const after = getWorkbenchState();
  assert.equal(after.phase, "failure");
  assert.equal(after.errorText, "This generate did not finish. You can try again.");
  assert.ok(polls >= 3);
  assert.equal(readCurrentGenerateJobId(), null);
  resetWorkbenchForTests();
});

test("stored job id that is already succeeded is cleared on cold load instead of restoring the old skin", async () => {
  resetWorkbenchForTests();
  setWorkbenchPollIntervalForTests(0);
  globalThis.sessionStorage.setItem(CURRENT_GENERATE_JOB_STORAGE_KEY, "job-stored");
  const done = job({
    job_id: "job-stored",
    job_status: "succeeded",
    asset_url: "/api/jobs/job-stored/asset",
  });
  setWorkbenchGetJobFnForTests(async (jobId) => {
    assert.equal(jobId, "job-stored");
    return status(done);
  });
  await resumeFromSession(session(null));
  const after = getWorkbenchState();
  assert.notEqual(after.phase, "result");
  assert.equal(after.skinUrl, null);
  assert.equal(readCurrentGenerateJobId(), null);
  resetWorkbenchForTests();
});

test("isInterruptedGenerateError matches non-JSON interrupts, not quota or invalid input", () => {
  assert.equal(
    isInterruptedGenerateError(new ApiError(502, "service_interrupted", SERVICE_INTERRUPTED_MESSAGE)),
    true,
  );
  assert.equal(isInterruptedGenerateError(new TypeError("Failed to fetch")), true);
  assert.equal(isInterruptedGenerateError(new ApiError(429, "quota_exceeded", "quota")), false);
  assert.equal(isInterruptedGenerateError(new ApiError(400, "invalid_input", "bad")), false);
  assert.equal(isInterruptedGenerateError(new ApiError(409, "concurrent_limit", "busy")), false);
});

test("isInterruptedAttemptJob accepts running jobs and recent terminal jobs, not an older success", () => {
  const startedAt = Date.now();
  const running = job({ created_at: new Date(startedAt - 60_000).toISOString() });
  assert.equal(isInterruptedAttemptJob(running, startedAt), true);
  const recent = job({
    job_id: "job-recent",
    job_status: "succeeded",
    asset_url: "/api/jobs/job-recent/asset",
    created_at: new Date(startedAt - 2_000).toISOString(),
  });
  assert.equal(isInterruptedAttemptJob(recent, startedAt), true);
  assert.ok(INTERRUPTED_GENERATE_MATCH_SLACK_MS >= 15_000);
  const stale = job({
    job_id: "job-old",
    job_status: "succeeded",
    asset_url: "/api/jobs/job-old/asset",
    created_at: new Date(startedAt - 60 * 60_000).toISOString(),
  });
  assert.equal(isInterruptedAttemptJob(stale, startedAt), false);
  assert.equal(isInterruptedAttemptJob(stale, startedAt, "job-old"), true);
});

test("interrupted POST resumes a running current_generate instead of the interrupted banner over a previous skin", async () => {
  resetWorkbenchForTests();
  setWorkbenchPollIntervalForTests(0);
  const previousUrl = "/api/jobs/job-previous/asset?t=1";
  patchWorkbench({
    skinUrl: previousUrl,
    skinName: "Starting skin",
    phase: "result",
    job: job({
      job_id: "job-previous",
      job_status: "succeeded",
      asset_url: "/api/jobs/job-previous/asset",
      created_at: new Date(Date.now() - 60 * 60_000).toISOString(),
    }),
  });
  const running = job({
    job_id: "job-live-interrupt",
    created_at: new Date().toISOString(),
  });
  const done = job({
    job_id: "job-live-interrupt",
    job_status: "succeeded",
    asset_url: "/api/jobs/job-live-interrupt/asset",
    created_at: running.created_at,
    raw_asset_url: "/api/jobs/job-live-interrupt/raw",
  });
  let posts = 0;
  let polls = 0;
  let releasePoll!: () => void;
  const gate = new Promise<void>((resolve) => {
    releasePoll = resolve;
  });
  setWorkbenchGenerateFnForTests(async () => {
    posts += 1;
    throw new ApiError(502, "service_interrupted", SERVICE_INTERRUPTED_MESSAGE);
  });
  setWorkbenchGetSessionFnForTests(async () => session(running));
  setWorkbenchGetJobFnForTests(async (jobId) => {
    assert.equal(jobId, "job-live-interrupt");
    polls += 1;
    if (polls === 1) {
      await gate;
      return status(running);
    }
    return status(done);
  });

  const first = startGenerate({ source: "text" });
  await flush();
  const mid = getWorkbenchState();
  assert.equal(mid.phase, "generating", "must resume progress, not the interrupted banner");
  assert.equal(mid.errorText, "");
  assert.notEqual(mid.errorText, SERVICE_INTERRUPTED_MESSAGE);
  assert.equal(mid.job?.job_id, "job-live-interrupt");
  assert.equal(mid.skinUrl, null, "previous skin must not remain as this generate");
  assert.equal(readCurrentGenerateJobId(), "job-live-interrupt");
  assert.equal(posts, 1);

  const second = startGenerate({ source: "text" });
  assert.equal(second, first);
  assert.equal(posts, 1, "must not POST again while the recovered job is running");

  releasePoll();
  await first;
  const after = getWorkbenchState();
  assert.equal(after.phase, "result");
  assert.ok(after.skinUrl?.includes("/api/jobs/job-live-interrupt/asset"));
  assert.equal(after.errorText, "");
  assert.equal(after.job?.raw_asset_url, "/api/jobs/job-live-interrupt/raw");
  resetWorkbenchForTests();
});

test("interrupted POST applies a just-succeeded current_generate and clears the interrupted banner", async () => {
  resetWorkbenchForTests();
  patchWorkbench({
    skinUrl: "/api/jobs/job-previous/asset?t=1",
    phase: "result",
  });
  const done = job({
    job_id: "job-just-done",
    job_status: "succeeded",
    asset_url: "/api/jobs/job-just-done/asset",
    created_at: new Date().toISOString(),
    raw_asset_url: "/api/jobs/job-just-done/raw",
  });
  setWorkbenchGenerateFnForTests(async () => {
    throw new ApiError(530, "service_interrupted", SERVICE_INTERRUPTED_MESSAGE);
  });
  setWorkbenchGetSessionFnForTests(async () => session(done));
  setWorkbenchGetJobFnForTests(async () => {
    throw new Error("should not need a job poll when session already has the success");
  });
  await startGenerate({ source: "text" });
  const after = getWorkbenchState();
  assert.equal(after.phase, "result");
  assert.ok(after.skinUrl?.includes("/api/jobs/job-just-done/asset"));
  assert.equal(after.errorText, "");
  assert.notEqual(after.errorText, SERVICE_INTERRUPTED_MESSAGE);
  assert.equal(after.job?.job_id, "job-just-done");
  resetWorkbenchForTests();
});

test("interrupted POST shows the real failure when this attempt already failed", async () => {
  resetWorkbenchForTests();
  patchWorkbench({
    skinUrl: "/api/jobs/job-previous/asset?t=1",
    phase: "result",
  });
  const failed = job({
    job_id: "job-just-failed",
    job_status: "failed",
    error_code: "job_failed",
    error_message: "This generate did not finish. You can try again.",
    created_at: new Date().toISOString(),
    raw_asset_url: "/api/jobs/job-just-failed/raw",
  });
  setWorkbenchGenerateFnForTests(async () => {
    throw new ApiError(502, "service_interrupted", SERVICE_INTERRUPTED_MESSAGE);
  });
  setWorkbenchGetSessionFnForTests(async () => session(failed));
  await startGenerate({ source: "text" });
  const after = getWorkbenchState();
  assert.equal(after.phase, "failure");
  assert.equal(after.errorText, "This generate did not finish. You can try again.");
  assert.notEqual(after.errorText, SERVICE_INTERRUPTED_MESSAGE);
  assert.equal(after.skinUrl, null);
  assert.equal(after.job?.raw_asset_url, "/api/jobs/job-just-failed/raw");
  resetWorkbenchForTests();
});

test("interrupted POST keeps the interrupted banner when no job was created for this attempt", async () => {
  resetWorkbenchForTests();
  const previousUrl = "/api/jobs/job-old/asset?t=1";
  const old = job({
    job_id: "job-old",
    job_status: "succeeded",
    asset_url: "/api/jobs/job-old/asset",
    created_at: new Date(Date.now() - 60 * 60_000).toISOString(),
  });
  patchWorkbench({ skinUrl: previousUrl, phase: "result", job: old, skinName: "Starting skin" });
  setWorkbenchGenerateFnForTests(async () => {
    throw new ApiError(502, "service_interrupted", SERVICE_INTERRUPTED_MESSAGE);
  });
  setWorkbenchGetSessionFnForTests(async () => session(old));
  await startGenerate({ source: "text" });
  const after = getWorkbenchState();
  assert.equal(after.phase, "failure");
  assert.equal(after.errorText, SERVICE_INTERRUPTED_MESSAGE);
  assert.equal(after.skinUrl, previousUrl, "no new job: previous skin may remain; banner is the interrupt copy");
  assert.equal(readCurrentGenerateJobId(), null);
  resetWorkbenchForTests();
});

test("interrupted POST with no current_generate and no stored job id shows the interrupted banner", async () => {
  resetWorkbenchForTests();
  setWorkbenchGenerateFnForTests(async () => {
    throw new ApiError(502, "service_interrupted", SERVICE_INTERRUPTED_MESSAGE);
  });
  setWorkbenchGetSessionFnForTests(async () => session(null));
  await startGenerate({ source: "text" });
  const after = getWorkbenchState();
  assert.equal(after.phase, "failure");
  assert.equal(after.errorText, SERVICE_INTERRUPTED_MESSAGE);
  resetWorkbenchForTests();
});


test("an early running POST response attaches to progress polling instead of treating the job as terminal", async () => {
  resetWorkbenchForTests();
  setWorkbenchPollIntervalForTests(0);
  const running = job({
    job_id: "job-early-id",
    created_at: new Date().toISOString(),
  });
  const done = job({
    job_id: "job-early-id",
    job_status: "succeeded",
    asset_url: "/api/jobs/job-early-id/asset",
    created_at: running.created_at,
    raw_asset_url: "/api/jobs/job-early-id/raw",
  });
  let polls = 0;
  setWorkbenchGenerateFnForTests(async () => {
    return { ok: true, backend: "live", job: running, entitlement: entitlement() } as GenerateSuccess;
  });
  setWorkbenchGetJobFnForTests(async (jobId) => {
    assert.equal(jobId, "job-early-id");
    polls += 1;
    if (polls === 1) return status(running);
    return status(done);
  });
  await startGenerate({ source: "text" });
  const after = getWorkbenchState();
  assert.equal(after.phase, "result");
  assert.ok(after.skinUrl?.includes("/api/jobs/job-early-id/asset"));
  assert.equal(after.errorText, "");
  assert.ok(polls >= 1, "must poll GET /api/jobs/:id after an early running POST");
  assert.equal(after.job?.raw_asset_url, "/api/jobs/job-early-id/raw");
  resetWorkbenchForTests();
});

test("interrupted POST retries session and attaches once a running job appears", async () => {
  resetWorkbenchForTests();
  setWorkbenchPollIntervalForTests(0);
  const previousUrl = "/api/jobs/job-previous/asset?t=1";
  patchWorkbench({
    skinUrl: previousUrl,
    phase: "result",
    job: job({
      job_id: "job-previous",
      job_status: "succeeded",
      asset_url: "/api/jobs/job-previous/asset",
      created_at: new Date(Date.now() - 60 * 60_000).toISOString(),
      raw_asset_url: "/api/jobs/job-previous/raw",
    }),
  });
  const running = job({
    job_id: "job-retried",
    created_at: new Date().toISOString(),
  });
  const done = job({
    job_id: "job-retried",
    job_status: "succeeded",
    asset_url: "/api/jobs/job-retried/asset",
    created_at: running.created_at,
  });
  let sessions = 0;
  let polls = 0;
  setWorkbenchGenerateFnForTests(async () => {
    throw new ApiError(502, "service_interrupted", SERVICE_INTERRUPTED_MESSAGE);
  });
  setWorkbenchGetSessionFnForTests(async () => {
    sessions += 1;
    if (sessions === 1) throw new TypeError("Failed to fetch");
    return session(running);
  });
  setWorkbenchGetJobFnForTests(async (jobId) => {
    assert.equal(jobId, "job-retried");
    polls += 1;
    return polls === 1 ? status(running) : status(done);
  });
  await startGenerate({ source: "text" });
  const after = getWorkbenchState();
  assert.equal(after.phase, "result");
  assert.ok(after.skinUrl?.includes("/api/jobs/job-retried/asset"));
  assert.notEqual(after.errorText, SERVICE_INTERRUPTED_MESSAGE);
  assert.ok(sessions >= 2, "must retry GET /api/session after a failed recover");
  resetWorkbenchForTests();
});

test("interrupted POST with only a previous job clears leftover raw_asset_url and still shows the interrupt banner", async () => {
  resetWorkbenchForTests();
  const previousUrl = "/api/jobs/job-old/asset?t=1";
  const old = job({
    job_id: "job-old",
    job_status: "succeeded",
    asset_url: "/api/jobs/job-old/asset",
    created_at: new Date(Date.now() - 60 * 60_000).toISOString(),
    raw_asset_url: "/api/jobs/job-old/raw",
  });
  patchWorkbench({ skinUrl: previousUrl, phase: "result", job: old, skinName: "Starting skin" });
  setWorkbenchGenerateFnForTests(async () => {
    throw new ApiError(502, "service_interrupted", SERVICE_INTERRUPTED_MESSAGE);
  });
  setWorkbenchGetSessionFnForTests(async () => session(old));
  await startGenerate({ source: "text" });
  const after = getWorkbenchState();
  assert.equal(after.phase, "failure");
  assert.equal(after.errorText, SERVICE_INTERRUPTED_MESSAGE);
  assert.equal(after.job, null, "Download model PNG must not point at the previous job");
  assert.equal(after.skinUrl, previousUrl, "the previous skin may remain on the stage");
  resetWorkbenchForTests();
});
