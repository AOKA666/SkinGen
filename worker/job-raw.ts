import { FAILED_GENERATED_PREFIX, GENERATED_PREFIX } from "./generate-live";

/** Official generate job ids are UUIDs. Reject anything else so keys cannot wander into uploads/. */
export const RAW_JOB_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The only R2 keys a raw-model download may touch for a job.
 * Order: success persist first, then conversion-failure copy.
 * Never includes uploads/ or skins/.
 */
export function rawModelObjectKeys(jobId: string): string[] | null {
  if (!RAW_JOB_ID_RE.test(jobId)) return null;
  return [
    `${GENERATED_PREFIX}${jobId}.json`,
    `${GENERATED_PREFIX}${jobId}.png`,
    `${FAILED_GENERATED_PREFIX}${jobId}.png`,
  ];
}

export function isAllowedRawModelKey(key: string, jobId: string): boolean {
  const keys = rawModelObjectKeys(jobId);
  return Boolean(keys && keys.includes(key));
}

export function rawAssetPath(jobId: string): string | null {
  if (!RAW_JOB_ID_RE.test(jobId)) return null;
  return `/api/jobs/${jobId}/raw`;
}

export function keyLooksLikeUpload(key: string): boolean {
  return key === "uploads" || key.startsWith("uploads/");
}

/** Only generated/ and failed-generated/ for this job id. Never uploads/ or skins/. */
export async function findRawModelObject(
  bucket: R2Bucket | undefined,
  jobId: string,
): Promise<{ key: string; bytes: Uint8Array } | null> {
  const keys = rawModelObjectKeys(jobId);
  if (!bucket || !keys) return null;
  for (const key of keys) {
    if (!isAllowedRawModelKey(key, jobId) || keyLooksLikeUpload(key)) continue;
    const obj = await bucket.get(key);
    if (obj) return { key, bytes: new Uint8Array(await obj.arrayBuffer()) };
  }
  return null;
}

export async function rawModelObjectExists(
  bucket: R2Bucket | undefined,
  jobId: string,
): Promise<boolean> {
  const keys = rawModelObjectKeys(jobId);
  if (!bucket || !keys) return false;
  for (const key of keys) {
    if (!isAllowedRawModelKey(key, jobId) || keyLooksLikeUpload(key)) continue;
    if (typeof bucket.head === "function") {
      const head = await bucket.head(key);
      if (head) return true;
      continue;
    }
    const obj = await bucket.get(key);
    if (obj) return true;
  }
  return false;
}

export async function rawAssetUrlIfPresent(
  bucket: R2Bucket | undefined,
  jobId: string,
): Promise<string | null> {
  const path = rawAssetPath(jobId);
  if (!path) return null;
  if (await rawModelObjectExists(bucket, jobId)) return path;
  return null;
}


/** Whether /api/jobs/:id/raw may return the object bytes to the caller. */
export function canServeRawModelBytes(args: {
  key: string;
  outputModerationVerdict: string | null | undefined;
  jobStatus: string;
}): boolean {
  // JSON (generated/<job_id>.json param SkinSpec, reassemblable into a skin) and PNG
  // share one gate: never hand out raw model output that output moderation did not pass.
  const verdict = typeof args.outputModerationVerdict === "string" ? args.outputModerationVerdict : "";
  if (verdict === "block" || verdict === "failed") return false;
  if (verdict !== "allow" && args.jobStatus !== "succeeded") return false;
  return true;
}
