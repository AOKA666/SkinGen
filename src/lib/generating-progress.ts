import type { GenerateProgressStage } from "@contracts/types";

/** Elapsed-time copy and server-driven staged progress helpers while POST /api/generate is in flight. */

export const GENERATING_COPY_PREPARING = "Preparing your photo…";
export const GENERATING_COPY_WAITING = "Waiting for the image model. This usually takes about a minute.";
export const GENERATING_COPY_STILL_WORKING = "Still working on this skin. Stay on this page.";
export const GENERATING_COPY_LONGER = "This is taking longer than usual. Stay on this page.";

/** Thresholds in whole seconds. Inclusive lower bounds. */
export const GENERATING_COPY_WAITING_AT = 2;
export const GENERATING_COPY_STILL_WORKING_AT = 45;
export const GENERATING_COPY_LONGER_AT = 120;

export type GeneratingSource = "image" | "text" | "remix";

export type GeneratingStage = {
  label: string;
  at: number;
};

export type GeneratingTip = {
  title: string;
  body: string;
};

export const GENERATING_REFUND_NOTE =
  "Failed generations are refunded automatically — no Emerald or free slot used.";

export const GENERATING_STAGES_TEXT: readonly GeneratingStage[] = [
  { label: "Safety check", at: 0 },
  { label: "Designing outfit & colors", at: 1 },
  { label: "Building 64×64 skin map", at: 3 },
  { label: "Final review", at: 6 },
];

export const GENERATING_STAGES_IMAGE: readonly GeneratingStage[] = [
  { label: "Preparing your image", at: 0 },
  { label: "Reading colors & outfit", at: 2 },
  { label: "Building 64×64 skin map", at: 10 },
  { label: "Final review", at: 18 },
];

export const GENERATING_TIPS: readonly GeneratingTip[] = [
  {
    title: "Edit pixels for free",
    body: "Once your skin loads, switch to Edit skin to tweak hair, face, or cuffs — editing never uses a generation.",
  },
  {
    title: "Clean 64×64 download",
    body: "Downloads are watermark-free PNG files ready for Java and Bedrock, plus an optional .mcpack export.",
  },
  {
    title: "Match Classic or Slim arms",
    body: "Classic uses 4px arms and Slim uses 3px arms. Pick the same model inside Minecraft so sleeves never shift.",
  },
  {
    title: "Where custom skins work",
    body: "Java Edition and supported Bedrock devices accept PNG imports. Xbox, PlayStation, and Switch cannot import custom skins.",
  },
];

export function generatingStagesForSource(source: GeneratingSource): readonly GeneratingStage[] {
  return source === "text" ? GENERATING_STAGES_TEXT : GENERATING_STAGES_IMAGE;
}

export function generatingStageIndex(seconds: number, source: GeneratingSource): number {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const stages = generatingStagesForSource(source);
  let active = 0;
  for (let i = 0; i < stages.length; i++) {
    if (s >= stages[i]!.at) active = i;
  }
  return active;
}

const SERVER_STAGE_INDEX: Record<GenerateProgressStage, number> = {
  preparing: 0,
  analyzing: 1,
  rendering: 2,
  reviewing: 3,
};

export function generatingStageFromServer(stage?: GenerateProgressStage | null): number | null {
  if (!stage) return null;
  return stage in SERVER_STAGE_INDEX ? SERVER_STAGE_INDEX[stage] : null;
}

/**
 * Prefer the real server-reported stage whenever available.
 * When no server stage has arrived yet, never advance past Step 2 ("analyzing")
 * on a fake timer so we don't falsely display "Final review" while the AI model
 * is still thinking.
 */
export function resolveGeneratingStageIndex(
  seconds: number,
  source: GeneratingSource,
  serverStage?: GenerateProgressStage | null,
): number {
  const real = generatingStageFromServer(serverStage);
  if (real !== null) return real;
  return Math.min(1, generatingStageIndex(seconds, source));
}

export function generatingStatusCopy(
  seconds: number,
  source: GeneratingSource,
  serverStage?: GenerateProgressStage | null,
): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  if (serverStage === "rendering") {
    return "Painting 64×64 pixels, hair highlights & shading…";
  }
  if (serverStage === "reviewing") {
    return "Running final quality & safety check…";
  }
  if (serverStage === "analyzing") {
    if (source === "text") {
      if (s >= 20) return "Still designing your skin — you can switch tabs and we’ll mark this tab when it’s ready.";
      return "Designing outfit, palette & pixel details… Usually takes 5–15 seconds.";
    }
    if (s >= 45) return "Still analyzing your image — failed or timed-out runs are refunded automatically.";
    if (s >= 25) return "Analyzing outfit & fine details — complex characters can take up to ~45 seconds.";
    return "Reading colors, hair & outfit… Usually takes 15–30 seconds.";
  }
  if (serverStage === "preparing") {
    return source === "text" ? "Checking your description…" : "Uploading and preparing your image…";
  }
  if (source === "text") {
    if (s >= 20) return "Taking longer than usual. You can switch tabs — we’ll mark this tab when your skin is ready.";
    if (s >= 1) return "Usually takes 5–10 seconds. We’ll mark this tab when your skin is ready.";
    return "Checking your description…";
  }
  if (s >= GENERATING_COPY_LONGER_AT) {
    return "Taking longer than usual. You can switch tabs — we’ll mark this tab when your skin is ready.";
  }
  if (s >= GENERATING_COPY_STILL_WORKING_AT) {
    return "Taking a bit longer than usual — you can switch tabs and we’ll mark this tab when it’s ready.";
  }
  if (s >= GENERATING_COPY_WAITING_AT) {
    return "Usually takes 15–25 seconds. You can switch tabs — we’ll mark this tab when your skin is ready.";
  }
  return "Uploading and preparing your image…";
}

/** Format elapsed seconds as `0:12` or `1:15` (unpadded minutes, zero-padded seconds). */
export function formatElapsed(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, "0")}`;
}

export function generatingCopyForElapsed(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  if (s >= GENERATING_COPY_LONGER_AT) return GENERATING_COPY_LONGER;
  if (s >= GENERATING_COPY_STILL_WORKING_AT) return GENERATING_COPY_STILL_WORKING;
  if (s >= GENERATING_COPY_WAITING_AT) return GENERATING_COPY_WAITING;
  return GENERATING_COPY_PREPARING;
}
