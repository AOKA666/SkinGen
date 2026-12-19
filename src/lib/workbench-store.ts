import { useSyncExternalStore } from "react";
import type {
  Entitlement,
  GenerateMode,
  GenerateSuccess,
  Job,
  JobStatusSuccess,
  SessionResponse,
  SkinModel,
  SoftNotice,
} from "@contracts/types";
import { SIGN_IN_GEM_GRANT_AMOUNT } from "@contracts/types";
import {
  ApiError,
  GEM_COST_PER_CUSTOM_GENERATION,
  SERVICE_INTERRUPTED_MESSAGE,
  apiErrorMessage,
  generateSkin,
  getGemBalance,
  getJob,
  getSession,
  insufficientGemsInfo,
  isInsufficientGemsError,
  isIpQuotaExceededError,
  isQuota,
} from "./api";
import { PRESETS } from "./presets";
import { safeReturnTo } from "./safe-return";

export type Phase =
  | "empty"
  | "invalid"
  | "generating"
  | "failure"
  | "result"
  | "quota"
  | "download-success"
  | "signin-required"
  | "gems-required"
  | "budget-paused";

export type WorkbenchState = {
  prompt: string;
  model: SkinModel;
  phase: Phase;
  errorText: string;
  job: Job | null;
  skinUrl: string | null;
  skinName: string | null;
  spinning: boolean;
  dirty: boolean;
  selectedFile: File | null;
  startedAt: number | null;
  session: SessionResponse | null;
  gate: WorkbenchGate | null;
  inFlight: Promise<void> | null;
  /** Non-blocking copyright soft notice from the latest generate (grey hint only). */
  softNotice: SoftNotice | null;
  /** Shared醒目 error banner state: every failure path reports here. */
  globalError: { message: string; retry?: () => void } | null;
  /** True when the centered payment reminder (quota exhausted) modal is open. */
  paymentPrompt: boolean;
  /** Persistent remaining-generation count shown beside the generate button. */
  remaining: RemainingGenerations | null;
};

export type GenerateRequest = {
  source: "text" | "image" | "remix";
  lookId?: string;
  file?: File | null;
};

/**
 * Why a custom generation attempt stopped before a job was submitted, and
 * the link its prompt should offer.
 */
export type WorkbenchGate =
  | { kind: "signin"; signInHref: string }
  | { kind: "gems"; balance: number; cost: number; pricingHref: string };

/**
 * Persistent remaining-generations readout shown beside the generate button:
 * emerald gem balance for signed-in users, free monthly quota for guests.
 * unlimited=true (allowlisted preview subjects) never exhausts.
 */
export type RemainingGenerations =
  | { kind: "gems"; value: number; unlimited: boolean; pricingHref: string }
  | { kind: "guest"; value: number; unlimited: boolean; pricingHref: string };

/** Derive the counter from a session: emeralds for users, gen_remaining for guests. */
export function remainingFromSession(session: SessionResponse | null): RemainingGenerations | null {
  if (!session) return null;
  const entitlement = session.entitlement;
  const unlimited = Boolean(entitlement.gen_unlimited);
  if (session.subject.subject_type === "user") {
    const gems = getGemBalance(session);
    return {
      kind: "gems",
      value: typeof gems === "number" ? gems : 0,
      unlimited,
      pricingHref: "/pricing",
    };
  }
  return {
    kind: "guest",
    value: unlimited ? Number.MAX_SAFE_INTEGER : Math.max(0, entitlement.gen_remaining),
    unlimited,
    pricingHref: "/pricing",
  };
}

/** Human label for the counter chip: emeralds or free generations left. */
export function remainingLabel(remaining: RemainingGenerations | null): string {
  if (!remaining) return "";
  if (remaining.unlimited) return "Unlimited generations";
  if (remaining.kind === "gems") {
    return `${remaining.value} Emerald${remaining.value === 1 ? "" : "s"} left`;
  }
  return `${remaining.value} free Emerald generation${remaining.value === 1 ? "" : "s"} left`;
}

/** True when the count hit zero: the generate button must be gated before any click. */
export function isRemainingEmpty(remaining: RemainingGenerations | null): boolean {
  return Boolean(remaining && !remaining.unlimited && remaining.value <= 0);
}

/** Error codes meaning the guest daily AI budget guard paused guest generation. */
const GUEST_BUDGET_PAUSE_CODES = new Set([
  "ai_budget_paused",
  "budget_paused",
  "guest_generation_paused",
  "guest_paused",
]);

/** Kept for compatibility with existing imports; guests are no longer gated client-side. */
export const SIGN_IN_REQUIRED_MESSAGE = `Custom skins need an account. Sign in to generate a skin of your own — your first sign-in includes ${SIGN_IN_GEM_GRANT_AMOUNT} free Emerald gem${SIGN_IN_GEM_GRANT_AMOUNT === 1 ? "" : "s"}, and every custom generation uses one.`;

function currentPathname(): string {
  try {
    if (typeof window === "undefined" || !window.location) return "/";
    return window.location.pathname || "/";
  } catch {
    return "/";
  }
}

/** Login link with a safe same-origin return path (src/lib/safe-return.ts). */
export function workbenchSignInHref(): string {
  return `/login?next=${encodeURIComponent(safeReturnTo(currentPathname()))}`;
}

/** Custom = user-authored prompt or upload; built-in preset remixes stay free. */
export function isCustomGenerateSource(source: GenerateRequest["source"]): boolean {
  return source === "text" || source === "image";
}

export type WorkbenchGenerateFn = (opts: {
  prompt?: string;
  file?: File | null;
  model: SkinModel;
  source: "text" | "image" | "remix";
  lookId?: string;
  mode?: GenerateMode;
}) => Promise<GenerateSuccess>;

export type WorkbenchGetJobFn = (jobId: string) => Promise<JobStatusSuccess>;
export type WorkbenchGetSessionFn = () => Promise<SessionResponse>;

export const CURRENT_GENERATE_JOB_STORAGE_KEY = "skingen.current_generate_job_id";

/** Failed jobs older than this are not restored as a failure banner on a fresh visit. */
export const RECENT_FAILED_GENERATE_MS = 15 * 60 * 1000;

/** A job created this close to an interrupted POST is treated as that attempt. */
export const INTERRUPTED_GENERATE_MATCH_SLACK_MS = 15_000;

const DEFAULT_POLL_INTERVAL_MS = 2000;

const initialState: WorkbenchState = {
  prompt: "",
  model: "classic",
  phase: "empty",
  errorText: "",
  job: null,
  skinUrl: null,
  skinName: null,
  spinning: true,
  dirty: false,
  selectedFile: null,
  startedAt: null,
  session: null,
  gate: null,
  inFlight: null,
  softNotice: null,
  globalError: null,
  paymentPrompt: false,
  remaining: null,
};

let state: WorkbenchState = { ...initialState };
const listeners = new Set<() => void>();
let runId = 0;
let generateFn: WorkbenchGenerateFn = generateSkin;
let getJobFn: WorkbenchGetJobFn = getJob;
let getSessionFn: WorkbenchGetSessionFn = getSession;
let pollIntervalMs = DEFAULT_POLL_INTERVAL_MS;

export function getWorkbenchState(): WorkbenchState {
  return state;
}

export function subscribeWorkbench(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emit(): void {
  for (const listener of listeners) listener();
}

export function patchWorkbench(partial: Partial<WorkbenchState>): void {
  state = { ...state, ...partial };
  emit();
}

export function resetWorkbenchForTests(): void {
  state = { ...initialState };
  runId = 0;
  generateFn = generateSkin;
  getJobFn = getJob;
  getSessionFn = getSession;
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS;
  clearCurrentGenerateJobId();
  emit();
}

export function setWorkbenchGenerateFnForTests(fn: WorkbenchGenerateFn | null): void {
  generateFn = fn ?? generateSkin;
}

export function setWorkbenchGetJobFnForTests(fn: WorkbenchGetJobFn | null): void {
  getJobFn = fn ?? getJob;
}

export function setWorkbenchGetSessionFnForTests(fn: WorkbenchGetSessionFn | null): void {
  getSessionFn = fn ?? getSession;
}

export function setWorkbenchPollIntervalForTests(ms: number | null): void {
  pollIntervalMs = ms == null ? DEFAULT_POLL_INTERVAL_MS : Math.max(0, ms);
}

export function useWorkbench(): WorkbenchState {
  return useSyncExternalStore(subscribeWorkbench, getWorkbenchState, getWorkbenchState);
}

function nameForLook(lookId?: string | null): string | null {
  if (!lookId) return null;
  return PRESETS.find((look) => look.id === lookId)?.name ?? null;
}

function storageGet(key: string): string | null {
  try {
    if (typeof sessionStorage === "undefined") return null;
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): void {
  try {
    if (typeof sessionStorage === "undefined") return;
    sessionStorage.setItem(key, value);
  } catch {
    /* private mode or non-browser tests */
  }
}

function storageRemove(key: string): void {
  try {
    if (typeof sessionStorage === "undefined") return;
    sessionStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function rememberCurrentGenerateJobId(jobId: string): void {
  storageSet(CURRENT_GENERATE_JOB_STORAGE_KEY, jobId);
}

export function readCurrentGenerateJobId(): string | null {
  const value = storageGet(CURRENT_GENERATE_JOB_STORAGE_KEY);
  return value && value.trim() ? value.trim() : null;
}

export function clearCurrentGenerateJobId(): void {
  storageRemove(CURRENT_GENERATE_JOB_STORAGE_KEY);
}

export function isActiveGenerateStatus(status: Job["job_status"]): boolean {
  return status === "running" || status === "queued";
}

export function startedAtFromJob(job: Job, fallback = Date.now()): number {
  const t = Date.parse(job.created_at);
  return Number.isFinite(t) ? t : fallback;
}

export function isRecentFailedGenerate(job: Job, now = Date.now()): boolean {
  if (job.job_status !== "failed" && job.job_status !== "canceled") return false;
  const t = Date.parse(job.updated_at || job.created_at);
  return Number.isFinite(t) && now - t <= RECENT_FAILED_GENERATE_MS;
}

export function jobFromErrorDetails(details?: Record<string, unknown>): Job | null {
  const raw = details?.job;
  if (!raw || typeof raw !== "object") return null;
  const job = raw as Job;
  if (typeof job.job_id !== "string" || !job.job_id.trim()) return null;
  return job;
}

export function isInterruptedGenerateError(err: unknown): boolean {
  if (err instanceof ApiError) return err.code === "service_interrupted";
  return !(err instanceof ApiError);
}

/** Running/queued jobs, or terminal jobs created around this POST / already remembered. */
export function isInterruptedAttemptJob(job: Job, startedAt: number, storedJobId?: string | null): boolean {
  if (isActiveGenerateStatus(job.job_status)) return true;
  if (storedJobId && storedJobId === job.job_id) return true;
  const created = Date.parse(job.created_at);
  return Number.isFinite(created) && created >= startedAt - INTERRUPTED_GENERATE_MATCH_SLACK_MS;
}

/**
 * After a non-JSON / interrupted POST, ask /api/session (and GET /api/jobs/:id
 * when a job id is known) instead of only painting the interrupted banner
 * over a previous skin.
 * Returns true when a job for this attempt was found and applied.
 */
async function recoverAfterInterruptedGenerate(id: number, startedAt: number): Promise<boolean> {
  const storedInitial = readCurrentGenerateJobId();
  let sessionJob: Job | null = null;
  let fetched: Job | null = null;
  const maxAttempts = 3;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const session = await getSessionFn();
      if (id !== runId) return true;
      applySession(session);
      sessionJob = session.current_generate;
    } catch {
      sessionJob = null;
    }

    const stored = readCurrentGenerateJobId();
    fetched = null;
    if (stored && stored !== sessionJob?.job_id) {
      try {
        const res = await getJobFn(stored);
        if (id !== runId) return true;
        fetched = res.job;
      } catch {
        fetched = null;
      }
    }

    const candidates = [sessionJob, fetched].filter((job): job is Job => Boolean(job));
    const job =
      candidates.find((item) => isActiveGenerateStatus(item.job_status)) ??
      candidates.find((item) => isInterruptedAttemptJob(item, startedAt, stored)) ??
      null;
    if (job && isInterruptedAttemptJob(job, startedAt, stored)) {
      return applyRecoveredInterruptedJob(job, id, startedAt);
    }
    if (attempt < maxAttempts - 1) await sleep(200);
  }
  const leftover = state.job;
  const keepJob = Boolean(
    leftover && isInterruptedAttemptJob(leftover, startedAt, storedInitial || readCurrentGenerateJobId()),
  );
  if (!keepJob && leftover) {
    // Do not leave Download model PNG pointing at a previous job as if it were this attempt.
    patchWorkbench({ job: null });
  }
  return false;
}

async function applyRecoveredInterruptedJob(job: Job, id: number, startedAt: number): Promise<boolean> {

  if (isActiveGenerateStatus(job.job_status)) {
    rememberCurrentGenerateJobId(job.job_id);
    // Hide any previous skin so it is not presented as this generate.
    patchWorkbench({
      skinUrl: null,
      dirty: false,
      errorText: "",
      phase: "generating",
      job,
      skinName: nameForLook(job.look_id) ?? "Starting skin",
      startedAt: startedAtFromJob(job, startedAt),
    });
    await watchGenerateJob(job, id);
    return true;
  }

  if (job.job_status === "failed" || job.job_status === "canceled") {
    patchWorkbench({ skinUrl: null, dirty: false });
  }
  applyTerminalJob(job);
  return true;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Apply a session without clobbering an in-flight generate or a visible result. */
export function applySession(session: SessionResponse): void {
  const remaining = remainingFromSession(session);
  const exhausted = isRemainingEmpty(remaining);
  const phase = state.phase;
  if (exhausted && (phase === "empty" || phase === "quota")) {
    patchWorkbench({ session, phase: "quota", remaining });
    return;
  }
  patchWorkbench({ session, remaining });
}

function mergeSessionEntitlement(
  session: SessionResponse | null,
  entitlement?: Entitlement,
  backend?: SessionResponse["backend"],
): SessionResponse | null {
  if (!entitlement || !session) return session;
  const gemBalance = typeof entitlement.gem_balance === "number" ? entitlement.gem_balance : session.gem_balance;
  return {
    ...session,
    entitlement,
    backend: backend ?? session.backend,
    gem_balance: gemBalance,
    emerald_balance: session.subject.subject_type === "user" ? (gemBalance ?? session.emerald_balance) : null,
  };
}

function applyTerminalJob(job: Job, entitlement?: Entitlement, backend?: SessionResponse["backend"]): void {
  clearCurrentGenerateJobId();
  const session = mergeSessionEntitlement(state.session, entitlement, backend);
  // Refresh the counter immediately on every job terminal state (success or failure).
  const remaining = remainingFromSession(session);
  if (job.job_status === "failed" || job.job_status === "canceled") {
    const message = apiErrorMessage("job_failed", job.error_message);
    patchWorkbench({
      session,
      job,
      errorText: message,
      phase: "failure",
      gate: null,
      startedAt: null,
      inFlight: null,
      remaining,
      globalError: { message },
    });
    return;
  }
  if (job.job_status === "succeeded" && job.asset_url) {
    const fromLook = nameForLook(job.look_id);
    const exhausted = isRemainingEmpty(remaining);
    patchWorkbench({
      session,
      job,
      skinUrl: `${job.asset_url}?t=${Date.now()}`,
      dirty: false,
      spinning: true,
      skinName: fromLook ?? "Starting skin",
      phase: exhausted ? "quota" : "result",
      errorText: "",
      gate: null,
      startedAt: null,
      inFlight: null,
      remaining,
      globalError: null,
    });
    return;
  }
  const missingMsg = "The job did not return a skin file.";
  patchWorkbench({
    session,
    job,
    phase: "failure",
    errorText: missingMsg,
    gate: null,
    startedAt: null,
    inFlight: null,
    remaining,
    globalError: { message: missingMsg },
  });
}

async function watchGenerateJob(job: Job, id: number): Promise<void> {
  let current = job;
  try {
    while (isActiveGenerateStatus(current.job_status)) {
      const res = await getJobFn(current.job_id);
      if (id !== runId) return;
      current = res.job;
      if (!isActiveGenerateStatus(current.job_status)) {
        applyTerminalJob(current, res.entitlement, res.backend);
        return;
      }
      patchWorkbench({ job: current });
      if (pollIntervalMs > 0) await sleep(pollIntervalMs);
      if (id !== runId) return;
    }
    applyTerminalJob(current);
  } catch (err) {
    if (id !== runId) return;
    clearCurrentGenerateJobId();
    const message =
      err instanceof ApiError ? apiErrorMessage(err.code, err.message) : "We could not finish this generation.";
    patchWorkbench({
      job: current,
      errorText: message,
      phase: "failure",
      gate: null,
      startedAt: null,
      inFlight: null,
      globalError: { message },
    });
  }
}

function beginWatching(job: Job): Promise<void> {
  const id = ++runId;
  rememberCurrentGenerateJobId(job.job_id);
  const startedAt = startedAtFromJob(job);
  const inFlight = watchGenerateJob(job, id);
  patchWorkbench({
    errorText: "",
    phase: "generating",
    job,
    skinName: nameForLook(job.look_id) ?? "Starting skin",
    startedAt,
    gate: null,
    inFlight,
  });
  return inFlight;
}

/**
 * Attach to an existing generate job: show the generating UI and poll until
 * it reaches a terminal state, or apply a finished job immediately.
 */
export function resumeGenerateJob(job: Job): Promise<void> {
  if (isActiveGenerateStatus(job.job_status)) {
    if (state.phase === "generating" && state.inFlight) {
      if (state.job?.job_id === job.job_id || !state.job) {
        rememberCurrentGenerateJobId(job.job_id);
        if (!state.job) patchWorkbench({ job });
        return state.inFlight;
      }
    }
    return beginWatching(job);
  }
  applyTerminalJob(job);
  return Promise.resolve();
}

/**
 * Session for the custom-generation gate: reuse the loaded one, fetch once
 * when missing, and treat a failed fetch as signed out so the UI can prompt
 * instead of POSTing blind. Never redirects anywhere.
 */
async function resolveSessionForGate(): Promise<SessionResponse | null> {
  if (state.session) return state.session;
  try {
    const session = await getSessionFn();
    applySession(session);
    return session;
  } catch {
    return null;
  }
}

function activeJobFromState(): Job | null {
  if (state.job && isActiveGenerateStatus(state.job.job_status)) return state.job;
  const fromSession = state.session?.current_generate;
  if (fromSession && isActiveGenerateStatus(fromSession.job_status)) return fromSession;
  return null;
}

/**
 * On Home mount or after /api/session: restore a running/queued generate or
 * a succeeded skin with an asset. A cold load must not paint an already-
 * terminal failure banner just because the latest generate failed recently.
 * Does not start a new POST.
 */
export async function resumeFromSession(session: SessionResponse): Promise<void> {
  applySession(session);
  if (state.phase === "generating" && state.inFlight) {
    const current = session.current_generate;
    if (current?.job_id && !state.job) {
      rememberCurrentGenerateJobId(current.job_id);
      patchWorkbench({ job: current });
    }
    return;
  }
  const job = session.current_generate;
  if (job) {
    if (isActiveGenerateStatus(job.job_status)) {
      await resumeGenerateJob(job);
      return;
    }
    const hasSkin = Boolean(state.skinUrl);
    if (job.job_status === "succeeded" && job.asset_url && !hasSkin) {
      applyTerminalJob(job, session.entitlement, session.backend);
      return;
    }
    // Failed/canceled current_generate is not applied on a cold empty stage.
    if (job.job_id && readCurrentGenerateJobId() === job.job_id) {
      clearCurrentGenerateJobId();
    }
    return;
  }
  const stored = readCurrentGenerateJobId();
  if (!stored) return;
  try {
    const res = await getJobFn(stored);
    if (isActiveGenerateStatus(res.job.job_status)) {
      await resumeGenerateJob(res.job);
      return;
    }
    if (res.job.job_status === "succeeded" && res.job.asset_url && !state.skinUrl) {
      applyTerminalJob(res.job, res.entitlement, res.backend);
      return;
    }
    // Already-terminal failure on a cold load: drop the hint, stay empty.
    clearCurrentGenerateJobId();
  } catch {
    clearCurrentGenerateJobId();
  }
}

/**
 * Start a generate. If one is already in flight or already running for this
 * subject, attach to that job and do not POST /api/generate again.
 */
export function startGenerate(opts: GenerateRequest): Promise<void> {
  if (state.phase === "generating" && state.inFlight) {
    return state.inFlight;
  }
  const known = activeJobFromState();
  if (known) {
    return resumeGenerateJob(known);
  }
  // Guests proceed with custom generation without a sign-in gate: the
  // request carries the guest session cookie and the server applies the
  // monthly guest quota and daily budget guard. Nothing redirects on load.
  const snapshot = state;
  const file = opts.file ?? snapshot.selectedFile;
  const skinName = opts.source === "remix" ? nameForLook(opts.lookId) : "Starting skin";
  const startedAt = Date.now();
  const id = ++runId;
  const gated = isCustomGenerateSource(opts.source);
  const inFlight = (async () => {
    // Session not loaded yet: resolve it now (no redirect) and stop with the
    // sign-in prompt for guests before any POST happens.
    if (gated) {
      // Make sure the guest session cookie exists before the POST, but do
      // not block guests: quota and budget enforcement is server-side.
      await resolveSessionForGate();
      if (id !== runId) return;
    }
    try {
      const res = await generateFn({
        prompt: snapshot.prompt.trim(),
        file,
        model: snapshot.model,
        source: opts.source,
        lookId: opts.lookId,
        mode: gated ? "custom" : "free",
      });
      if (id !== runId) return;
      if (res.entitlement && state.session) {
        const updated = mergeSessionEntitlement(state.session, res.entitlement, res.backend);
        patchWorkbench({
          session: updated,
          remaining: remainingFromSession(updated),
        });
      }
      // Copyright notices never block: keep them as a grey light hint only,
      // and clear any stale global error now that a generate succeeded.
      patchWorkbench({ softNotice: res.soft_notice ?? null, globalError: null });
      if (res.job.job_id) rememberCurrentGenerateJobId(res.job.job_id);
      if (isActiveGenerateStatus(res.job.job_status)) {
        patchWorkbench({
          job: res.job,
          errorText: "",
          phase: "generating",
          skinName: nameForLook(res.job.look_id) ?? "Starting skin",
          startedAt: startedAtFromJob(res.job, startedAt),
          skinUrl: null,
          dirty: false,
        });
        await watchGenerateJob(res.job, id);
        return;
      }
      applyTerminalJob(res.job, res.entitlement, res.backend);
    } catch (err) {
      if (id !== runId) return;
      if (isQuota(err)) {
        // Quota exhausted is not an error: open the centered payment reminder
        // instead of any error banner. The attempt consumed nothing.
        clearCurrentGenerateJobId();
        const guestOut = state.session?.subject.subject_type === "guest";
        patchWorkbench({
          errorText: "",
          phase: "quota",
          startedAt: null,
          inFlight: null,
          remaining: guestOut
            ? { kind: "guest", value: 0, unlimited: false, pricingHref: "/pricing" }
            : remainingFromSession(state.session),
          paymentPrompt: true,
        });
        return;
      }
      if (isIpQuotaExceededError(err)) {
        // Server-side IP-hash free-quota guard: clearing cookies or switching
        // browsers cannot reset this. Open the centered payment reminder (buy
        // only — there is no sign-in-for-free-quota path). Consumed nothing.
        clearCurrentGenerateJobId();
        patchWorkbench({
          errorText: "",
          phase: "quota",
          gate: null,
          remaining: { kind: "guest", value: 0, unlimited: false, pricingHref: "/pricing" },
          startedAt: null,
          inFlight: null,
          paymentPrompt: true,
        });
        return;
      }
      if (err instanceof ApiError && GUEST_BUDGET_PAUSE_CODES.has(err.code)) {
        // Daily guest AI budget reached: pause new generations, but editing,
        // preview, and download stay fully usable.
        clearCurrentGenerateJobId();
        const message = apiErrorMessage(err.code, err.message);
        patchWorkbench({
          errorText: message,
          phase: "budget-paused",
          startedAt: null,
          inFlight: null,
          globalError: { message },
        });
        return;
      }
      if (isInsufficientGemsError(err)) {
        // Out of gems for a custom skin: inline prompt with the wallet
        // balance, the per-skin cost, and a pricing link.
        clearCurrentGenerateJobId();
        const info = insufficientGemsInfo(err);
        const message = apiErrorMessage(err.code, err.message);
        patchWorkbench({
          errorText: message,
          phase: "gems-required",
          gate: { kind: "gems", balance: info.balance, cost: info.cost, pricingHref: "/pricing" },
          remaining: { kind: "gems", value: info.balance, unlimited: false, pricingHref: "/pricing" },
          startedAt: null,
          inFlight: null,
          globalError: { message },
        });
        return;
      }
      if (err instanceof ApiError && err.code === "auth_required") {
        // Server-side account gate (e.g. an expired session): show the same
        // sign-in prompt as the client gate, never a redirect, and always
        // surface via the sticky red banner so it cannot fail silently.
        clearCurrentGenerateJobId();
        const message = apiErrorMessage(err.code, err.message);
        patchWorkbench({
          errorText: message,
          phase: "signin-required",
          gate: { kind: "signin", signInHref: workbenchSignInHref() },
          startedAt: null,
          inFlight: null,
          globalError: { message, retry: () => void startGenerate(opts) },
        });
        return;
      }
      if (err instanceof ApiError && err.code === "concurrent_limit") {
        let existing = jobFromErrorDetails(err.details);
        if (!existing) {
          try {
            const session = await getSessionFn();
            applySession(session);
            existing = session.current_generate;
          } catch {
            existing = null;
          }
        }
        if (existing) {
          rememberCurrentGenerateJobId(existing.job_id);
          patchWorkbench({
            job: existing,
            errorText: "",
            phase: "generating",
            skinName: nameForLook(existing.look_id) ?? "Starting skin",
            startedAt: startedAtFromJob(existing, startedAt),
          });
          if (isActiveGenerateStatus(existing.job_status)) {
            await watchGenerateJob(existing, id);
          } else {
            applyTerminalJob(existing);
          }
          return;
        }
        clearCurrentGenerateJobId();
        patchWorkbench({
          errorText: "A generation is already in progress.",
          phase: "failure",
          startedAt: null,
          inFlight: null,
        });
        return;
      }
      if (
        err instanceof ApiError &&
        (err.code === "unsupported_media" || err.code === "payload_too_large" || err.code === "invalid_input")
      ) {
        clearCurrentGenerateJobId();
        const message = apiErrorMessage(err.code, err.message);
        patchWorkbench({
          errorText: message,
          phase: "invalid",
          startedAt: null,
          inFlight: null,
          globalError: { message },
        });
        return;
      }
      if (isInterruptedGenerateError(err)) {
        const recovered = await recoverAfterInterruptedGenerate(id, startedAt);
        if (id !== runId) return;
        if (recovered) return;
        clearCurrentGenerateJobId();
        const message =
          err instanceof ApiError && err.code === "service_interrupted"
            ? err.message
            : err instanceof Error && err.message
              ? err.message
              : SERVICE_INTERRUPTED_MESSAGE;
        patchWorkbench({
          errorText: message,
          phase: "failure",
          startedAt: null,
          inFlight: null,
          globalError: { message, retry: () => void startGenerate(opts) },
        });
        return;
      }
      clearCurrentGenerateJobId();
      const message =
        err instanceof ApiError
          ? apiErrorMessage(err.code, err.message)
          : err instanceof Error && err.message
            ? err.message
            : "We could not finish this generation.";
      patchWorkbench({
        errorText: message,
        phase: "failure",
        startedAt: null,
        inFlight: null,
        globalError: { message, retry: () => void startGenerate(opts) },
      });
    }
  })();
  patchWorkbench({
    errorText: "",
    phase: "generating",
    skinName,
    startedAt,
    gate: null,
    inFlight,
    softNotice: null,
    globalError: null,
    ...(opts.file ? { selectedFile: opts.file } : {}),
  });
  return inFlight;
}

/**
 * Shared醒目 error banner: any failure path (generate, upload/import,
 * download, checkout, account load) reports here and Layout's ErrorBanner
 * shows the fixed red banner. `retry` re-runs the failed action.
 */
export function reportGlobalError(message: string, retry?: () => void): void {
  patchWorkbench({ globalError: { message, retry } });
}

export function clearGlobalError(): void {
  patchWorkbench({ globalError: null });
}

/** Open the centered payment reminder (quota exhausted, buy-only). */
export function openPaymentPrompt(): void {
  patchWorkbench({ paymentPrompt: true });
}

/** Close the centered payment reminder modal. */
export function closePaymentPrompt(): void {
  patchWorkbench({ paymentPrompt: false });
}

/** Run the stored retry for the banner, clearing the banner first. */
export function runGlobalRetry(): void {
  const retry = state.globalError?.retry;
  patchWorkbench({ globalError: null });
  retry?.();
}
