import { useSyncExternalStore } from "react";
import type { GenerateSuccess, Job, SessionResponse, SkinModel } from "@contracts/types";
import { ApiError, generateSkin, isQuota } from "./api";
import { PRESETS } from "./presets";

export type Phase = "empty" | "invalid" | "generating" | "failure" | "result" | "quota" | "download-success";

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
  inFlight: Promise<void> | null;
};

export type GenerateRequest = {
  source: "text" | "image" | "remix";
  lookId?: string;
  file?: File | null;
};

export type WorkbenchGenerateFn = (opts: {
  prompt?: string;
  file?: File | null;
  model: SkinModel;
  source: "text" | "image" | "remix";
  lookId?: string;
}) => Promise<GenerateSuccess>;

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
  inFlight: null,
};

let state: WorkbenchState = { ...initialState };
const listeners = new Set<() => void>();
let runId = 0;
let generateFn: WorkbenchGenerateFn = generateSkin;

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
  emit();
}

export function setWorkbenchGenerateFnForTests(fn: WorkbenchGenerateFn | null): void {
  generateFn = fn ?? generateSkin;
}

export function useWorkbench(): WorkbenchState {
  return useSyncExternalStore(subscribeWorkbench, getWorkbenchState, getWorkbenchState);
}

function nameForLook(lookId?: string | null): string | null {
  if (!lookId) return null;
  return PRESETS.find((look) => look.id === lookId)?.name ?? null;
}

/** Apply a session without clobbering an in-flight generate or a visible result. */
export function applySession(session: SessionResponse): void {
  const exhausted = !session.entitlement.gen_unlimited && session.entitlement.gen_remaining <= 0;
  const phase = state.phase;
  if (exhausted && (phase === "empty" || phase === "quota")) {
    patchWorkbench({ session, phase: "quota" });
    return;
  }
  patchWorkbench({ session });
}

/**
 * Start a generate. If one is already in flight, return that promise and do
 * not POST /api/generate again. The promise is kept on the store so a later
 * Home remount can display the result without starting a second job.
 */
export function startGenerate(opts: GenerateRequest): Promise<void> {
  if (state.phase === "generating" && state.inFlight) {
    return state.inFlight;
  }
  const snapshot = state;
  const file = opts.file ?? snapshot.selectedFile;
  const skinName = opts.source === "remix" ? nameForLook(opts.lookId) : "Starting skin";
  const startedAt = Date.now();
  const id = ++runId;
  const inFlight = (async () => {
    try {
      const res = await generateFn({
        prompt: snapshot.prompt.trim(),
        file,
        model: snapshot.model,
        source: opts.source,
        lookId: opts.lookId,
      });
      if (id !== runId) return;
      const session = state.session
        ? { ...state.session, entitlement: res.entitlement, backend: res.backend }
        : state.session;
      if (res.job.job_status === "failed") {
        patchWorkbench({
          session,
          job: res.job,
          errorText: res.job.error_message || "We could not finish this generation.",
          phase: "failure",
          startedAt: null,
          inFlight: null,
        });
        return;
      }
      if (res.job.asset_url) {
        const fromLook = nameForLook(res.job.look_id ?? opts.lookId);
        patchWorkbench({
          session,
          job: res.job,
          skinUrl: `${res.job.asset_url}?t=${Date.now()}`,
          dirty: false,
          spinning: true,
          skinName: fromLook ?? "Starting skin",
          phase: "result",
          errorText: "",
          startedAt: null,
          inFlight: null,
        });
        return;
      }
      patchWorkbench({
        session,
        job: res.job,
        phase: "failure",
        errorText: "The job did not return a skin file.",
        startedAt: null,
        inFlight: null,
      });
    } catch (err) {
      if (id !== runId) return;
      if (isQuota(err)) {
        patchWorkbench({ phase: "quota", startedAt: null, inFlight: null });
        return;
      }
      if (
        err instanceof ApiError &&
        (err.code === "unsupported_media" || err.code === "payload_too_large" || err.code === "invalid_input")
      ) {
        patchWorkbench({ errorText: err.message, phase: "invalid", startedAt: null, inFlight: null });
        return;
      }
      patchWorkbench({
        errorText: err instanceof Error ? err.message : "We could not finish this generation.",
        phase: "failure",
        startedAt: null,
        inFlight: null,
      });
    }
  })();
  patchWorkbench({
    errorText: "",
    phase: "generating",
    skinName,
    startedAt,
    inFlight,
    ...(opts.file ? { selectedFile: opts.file } : {}),
  });
  return inFlight;
}
