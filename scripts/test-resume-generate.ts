import assert from "node:assert/strict";
import test from "node:test";
import { CONCURRENT_LIMIT_MESSAGE } from "../contracts/types.ts";
import { ApiError } from "../src/lib/api.ts";
import {
  GENERATING_COPY_LONGER,
  GENERATING_COPY_STILL_WORKING,
} from "../src/lib/generating-progress.ts";
import {
  CURRENT_GENERATE_JOB_STORAGE_KEY,
  getWorkbenchState,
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
    gen_success_limit: 3,
    gen_success_limit_pending: true,
    gen_success_used: 0,
    gen_remaining: 3,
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
    payments: { status: "closed" },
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

test("resumeFromSession on an empty workbench restores an already-succeeded skin, not an empty stage", async () => {
  resetWorkbenchForTests();
  const done = job({
    job_id: "job-done",
    job_status: "succeeded",
    asset_url: "/api/jobs/job-done/asset",
  });
  await resumeFromSession(session(done));
  const after = getWorkbenchState();
  assert.equal(after.phase, "result");
  assert.ok(after.skinUrl?.includes("/api/jobs/job-done/asset"));
  assert.equal(after.job?.job_id, "job-done");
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

test("stored mid-flight job id is used when session has no current_generate", async () => {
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
  assert.equal(after.phase, "result");
  assert.ok(after.skinUrl?.includes("/api/jobs/job-stored/asset"));
  resetWorkbenchForTests();
});
