/** Elapsed-time copy while POST /api/generate is in flight. Not a fake percent. */

export const GENERATING_COPY_PREPARING = "正在准备你的图片…";
export const GENERATING_COPY_WAITING = "正在等待模型设计，通常大约需要一分钟。";
export const GENERATING_COPY_STILL_WORKING = "仍在生成这张皮肤，请留在本页。";
export const GENERATING_COPY_LONGER = "这次比平时更久，请留在本页。";

/** Thresholds in whole seconds. Inclusive lower bounds. */
export const GENERATING_COPY_WAITING_AT = 2;
export const GENERATING_COPY_STILL_WORKING_AT = 45;
export const GENERATING_COPY_LONGER_AT = 120;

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
