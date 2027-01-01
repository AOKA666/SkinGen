import { recordCheck } from "./content-safety/metrics";
import { moderateSkinOutput, moderateUpload } from "./content-safety/output-moderation";
import { hasOpenAiImage } from "./types";
import { INSUFFICIENT_GEMS, PRESET_LOOK_IDS, STUB_LABEL, type GenerateSource, type Job, type SkinModel } from "../contracts/types";
import { parseSkinStyle, type SkinStyleId } from "../shared/skin-styles";
import { buildMcpack } from "./mcpack";
import { prepareReference } from "./generate-live";
import { decodePng } from "./image-codec";
import { fromBase64, isPng, readPngSize, sniffImage, toBase64 } from "./png";
import {
  googleAuthCallback,
  grantSignInGemOnce,
  logout,
  resolveSubject,
  startGoogleAuth,
} from "./auth";
import {
  apiError,
  bumpExportCount,
  chargeSuccess,
  CONCURRENT_LIMIT_MESSAGE,
  countRecent,
  CUSTOM_GENERATE_GEM_COST,
  ensureSubject,
  hasFreeRefineTrial,
  INSUFFICIENT_GEMS_MESSAGE,
  ipHash,
  ipUsedThisPeriod,
  isUnlimitedGenSubject,
  json,
  loadEntitlementForSubject,
  loadGemState,
  recordRate,
  sessionPayload,
  spendGemStatement,
  withCookies,
} from "./session";
import {
  checkGuestGenerateQuota,
  checkGuestIpQuota,
  recordGuestGenSuccess,
  recordGuestIpQuotaSuccess,
} from "./guest-quota";
import {
  checkAndRecordGuestAiBudget,
  GUEST_AI_BUDGET_PAUSED_MESSAGE,
} from "./guest-budget";
import { recoverStaleRunningGenerateJobs } from "./jobs-stale";
import { completeGenerateFromRawIfNeeded } from "./complete-from-raw";
import { getLiveJobProgress, runLiveGenerateFollowThrough } from "./generate-follow-through";
import {
  encodeParamRaw,
  generatedParamRawKey,
  generatedParamRefinedKey,
  hasRefineProvider,
  ParamRelayError,
  parseParamRaw,
  refineParamSkin,
  type RefineProgressStage,
} from "./generate-params";
import { rawModelObjectKeys, canServeRawModelBytes, findRawModelObject, rawAssetPath, rawAssetUrlIfPresent } from "./job-raw";
import {
  handleCreateShare,
  handleGetShareCard,
  handleGetShareMcpack,
  handleGetShareMeta,
  handleGetShareSkin,
} from "./share";
import { backendMode, isPreview, num, type Env } from "./types";
import {
  createEmeraldCheckoutSession,
  EMERALD_PACKS,
  handleWaffoWebhook,
  loadEmeraldBalance,
  parseEmeraldSku,
  previewTestCheckoutOpen,
  reconcileEmeraldOrderFromWaffo,
} from "./payments";
import {
  auditFieldsFromOutput,
  auditFieldsFromPre,
  gateSkinBeforeDisplay,
  MSG_OUTPUT_BLOCKED,
  MSG_OUTPUT_FAILED,
  persistJobModeration,
  screenPromptBeforeGenerate,
} from "./content-safety";

const LOOKS = new Set<string>(PRESET_LOOK_IDS);


function nowIso(): string {
  return new Date().toISOString();
}

function hoursAgoIso(h: number): string {
  return new Date(Date.now() - h * 3600 * 1000).toISOString();
}

function relayHttpStatus(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isInteger(Number(value))) return Number(value);
  return null;
}

function validProgressStage(value: unknown): Job["progress_stage"] {
  if (value === "preparing" || value === "analyzing" || value === "rendering" || value === "reviewing") {
    return value;
  }
  return null;
}

function jobToDto(row: Record<string, unknown>, backend: "stub" | "live"): Job {
  const status = String(row.job_status);
  const jobId = String(row.job_id);
  const stub = backend === "stub" && status === "succeeded";
  const progressStage =
    status === "running" || status === "queued"
      ? (getLiveJobProgress(jobId) ?? validProgressStage(row.progress_stage))
      : null;
  return {
    job_id: jobId,
    job_type: row.job_type as Job["job_type"],
    job_status: status as Job["job_status"],
    source: (row.source as Job["source"]) ?? null,
    model: (row.model as SkinModel) || "classic",
    look_id: (row.look_id as string) || null,
    backend,
    stub_label: stub ? STUB_LABEL : null,
    asset_url: status === "succeeded" && row.job_id ? `/api/jobs/${row.job_id}/asset` : null,
    raw_asset_url: null,
    conversion_method: typeof row.conversion_method === "string" && row.conversion_method ? row.conversion_method : null,
    entitlement_charged: Boolean(row.entitlement_charged),
    error_code: (row.error_code as Job["error_code"]) ?? null,
    error_message: (row.error_message as string) ?? null,
    relay_http_status: relayHttpStatus(row.relay_http_status),
    relay_model: typeof row.relay_model === "string" && row.relay_model ? row.relay_model : null,
    relay_endpoint: typeof row.relay_endpoint === "string" && row.relay_endpoint ? row.relay_endpoint : null,
    relay_outcome: typeof row.relay_outcome === "string" && row.relay_outcome ? row.relay_outcome : null,
    relay_error_type: typeof row.relay_error_type === "string" && row.relay_error_type ? row.relay_error_type : null,
    relay_error_code: typeof row.relay_error_code === "string" && row.relay_error_code ? row.relay_error_code : null,
    relay_error_summary: typeof row.relay_error_summary === "string" && row.relay_error_summary ? row.relay_error_summary : null,
    progress_stage: progressStage,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    expires_at: (row.expires_at as string) ?? null,
  };
}

/** 402 body for custom generation when the gem wallet cannot cover the cost. */
function insufficientGemsResponse(balance: number): Response {
  return apiError(402, INSUFFICIENT_GEMS, INSUFFICIENT_GEMS_MESSAGE, {
    gem_balance: balance,
    gem_cost: CUSTOM_GENERATE_GEM_COST,
    pricing_url: "/pricing",
  });
}

async function withRawAssetUrl(env: Env, job: Job, assumePresent = false): Promise<Job> {
  if (assumePresent) {
    return { ...job, raw_asset_url: rawAssetPath(job.job_id) };
  }
  return { ...job, raw_asset_url: await rawAssetUrlIfPresent(env.BUCKET, job.job_id) };
}

export async function loadCurrentGenerateJob(
  env: Env,
  subjectId: string,
  charge?: { ipHash?: string | null; unlimitedGen?: boolean },
): Promise<Job | null> {
  const row = await env.DB.prepare(
    `SELECT * FROM jobs
     WHERE subject_id = ? AND job_type = 'generate'
     ORDER BY CASE job_status WHEN 'running' THEN 0 WHEN 'queued' THEN 1 ELSE 2 END, updated_at DESC
     LIMIT 1`,
  )
    .bind(subjectId)
    .first<Record<string, unknown>>();
  if (!row) return null;
  let next = row;
  if (charge) {
    const done = await completeGenerateFromRawIfNeeded(env, row, charge);
    next = done.row;
  }
  return withRawAssetUrl(env, jobToDto(next, backendMode(env)));
}

function pickLook(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return PRESET_LOOK_IDS[h % PRESET_LOOK_IDS.length];
}

async function loadAsset(env: Env, request: Request, path: string): Promise<Uint8Array> {
  const res = await env.ASSETS.fetch(new URL(path, request.url));
  if (!res.ok) throw new Error(`missing asset ${path}`);
  return new Uint8Array(await res.arrayBuffer());
}

async function loadBundledSkin(env: Env, request: Request, lookId: string): Promise<Uint8Array> {
  const path = `/assets/skins/remix/remix-${lookId}-64.png`;
  try {
    return await loadAsset(env, request, path);
  } catch {
    return await loadAsset(env, request, "/assets/skins/blank-classic-64.png");
  }
}

async function loadBlankTemplate(env: Env, request: Request, model: SkinModel): Promise<Uint8Array> {
  const path = model === "slim" ? "/assets/skins/blank-slim-64.png" : "/assets/skins/blank-classic-64.png";
  return loadAsset(env, request, path);
}

async function putObject(env: Env, key: string, data: Uint8Array, contentType: string): Promise<void> {
  if (!env.BUCKET) throw new Error("R2 bucket is not bound");
  await env.BUCKET.put(key, data, { httpMetadata: { contentType } });
}

async function getObject(env: Env, key: string): Promise<Uint8Array | null> {
  if (!env.BUCKET) return null;
  const obj = await env.BUCKET.get(key);
  if (!obj) return null;
  return new Uint8Array(await obj.arrayBuffer());
}

/** Preview-only hook: run prepareReference without creating a generate job or incrementing the hour cap. */
async function previewPrepareReference(request: Request, env: Env): Promise<Response> {
  if (!isPreview(env)) return apiError(404, "not_found", "Unknown API route.");
  const max = num(env, "MAX_UPLOAD_BYTES", 8388608);
  const contentType = (request.headers.get("content-type") || "").toLowerCase();
  let bytes: Uint8Array;
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const file = form.get("image") ?? form.get("file");
    if (!(file instanceof Blob)) {
      return apiError(400, "invalid_input", "Attach a still image as the image field.");
    }
    if (file.size > max) {
      return apiError(400, "payload_too_large", "This file is larger than the current upload cap.", {
        max_upload_bytes: max,
      });
    }
    bytes = new Uint8Array(await file.arrayBuffer());
  } else {
    const raw = new Uint8Array(await request.arrayBuffer());
    if (raw.byteLength > max) {
      return apiError(400, "payload_too_large", "This file is larger than the current upload cap.", {
        max_upload_bytes: max,
      });
    }
    bytes = raw;
  }
  if (bytes.byteLength < 12) return apiError(400, "invalid_input", "The image body is empty.");
  try {
    const prepared = await prepareReference(bytes);
    const png = decodePng(prepared.bytes);
    return json({
      ok: true,
      type: prepared.type,
      width: png.width,
      height: png.height,
      byte_length: prepared.bytes.byteLength,
      charged: false,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "The image could not be prepared.";
    return apiError(400, "invalid_input", message);
  }
}

/** Owner analytics ids stored in the site's D1 settings table (migrations/0010_analytics_tags.sql). */
type AnalyticsTags = {
  ga4?: string;
  clarity?: string;
  gtm?: string;
  cloudflare?: string;
  plausible?: { src?: string; domain?: string };
};

function parseAnalyticsTagsValue(value: unknown): AnalyticsTags | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as AnalyticsTags;
  } catch {
    return null;
  }
}

async function loadAnalyticsTagsSetting(env: Env): Promise<AnalyticsTags | null> {
  try {
    const row = await env.DB.prepare(`SELECT value FROM site_settings WHERE key = ?`)
      .bind("analyticsTags")
      .first<{ value: string }>();
    return row ? parseAnalyticsTagsValue(row.value) : null;
  } catch {
    // Settings table not migrated yet on this environment: treat as not configured.
    return null;
  }
}

/** GET /api/_site/config — public site-config/settings. analyticsTags only when configured. */
async function siteConfigGet(env: Env): Promise<Response> {
  const analyticsTags = await loadAnalyticsTagsSetting(env);
  const payload: Record<string, unknown> = { ok: true };
  if (analyticsTags) payload.analyticsTags = analyticsTags;
  return json(payload);
}

export type WorkerExecutionContext = {
  waitUntil(promise: Promise<unknown>): void;
};

export async function handleApi(request: Request, env: Env, url: URL, ctx?: WorkerExecutionContext): Promise<Response> {
  try {
    await recoverStaleRunningGenerateJobs(env);
  } catch (err) {
    const detail = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    console.error("stale generate recovery failed", detail);
  }

  const method = request.method.toUpperCase();
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (path === "/api/session" && method === "GET") return session(request, env);
  if (path === "/api/auth/google" && method === "GET") return startGoogleAuth(request, env, url);
  if (path === "/api/auth/google/callback" && method === "GET") return googleAuthCallback(request, env, url);
  if (path === "/api/logout" && (method === "POST" || method === "GET")) return logout(request, env);
  // Preview-only, uncharged decode/resize probe. No session, no recordRate, no job, no R2 write.
  if (path === "/api/preview/prepare-reference" && method === "POST") {
    return previewPrepareReference(request, env);
  }
  if (path === "/api/generate" && method === "POST") return generate(request, env, ctx);
  if (path === "/api/generate/progress" && method === "GET") return generateProgress(request, env);
  if (path === "/api/refine" && method === "POST") return refineSkin(request, env);
  if (path === "/api/refine/progress" && method === "GET") return refineProgress(request, env, url);
  if (path === "/api/export" && method === "POST") return exportJob(request, env);
  if (path === "/api/share" && method === "POST") return handleCreateShare(request, env);
  const shareSkinMatch = path.match(/^\/api\/share\/([A-Za-z0-9]{8,16})\/skin\.png$/);
  if (shareSkinMatch && method === "GET") return handleGetShareSkin(env, shareSkinMatch[1]!, url, ctx);
  const shareCardMatch = path.match(/^\/api\/share\/([A-Za-z0-9]{8,16})\/card\.png$/);
  if (shareCardMatch && method === "GET") return handleGetShareCard(env, shareCardMatch[1]!);
  const shareMcpackMatch = path.match(/^\/api\/share\/([A-Za-z0-9]{8,16})\/mcpack$/);
  if (shareMcpackMatch && method === "GET") return handleGetShareMcpack(env, shareMcpackMatch[1]!, ctx);
  const shareMetaMatch = path.match(/^\/api\/share\/([A-Za-z0-9]{8,16})$/);
  if (shareMetaMatch && method === "GET") return handleGetShareMeta(env, shareMetaMatch[1]!, request, ctx);
  if (path === "/api/contact" && method === "POST") return contact(request, env);
  const deletion = path.match(/^\/api\/history\/([a-f0-9-]+)$/i);
  if (deletion && method === "DELETE") {
    const account = await resolveSubject(env, request);
    if (account.subjectType !== "user") return apiError(401, "auth_required", "Sign in to delete a skin.");
    if (request.headers.get("origin") !== url.origin) return apiError(403, "forbidden", "Invalid origin.");
    const id = deletion[1];
    const raw = rawModelObjectKeys(id);
    const owner = await env.DB.prepare(
      "SELECT job_id FROM jobs WHERE job_id = ? AND subject_id = ? AND job_type = 'generate' AND job_status = 'succeeded' AND expires_at > ?",
    ).bind(id, account.subjectId, nowIso()).first();
    if (!owner || !raw) return apiError(404, "not_found", "Skin unavailable.");
    // Delete deterministic, job-specific files first so a storage failure can be retried.
    await env.BUCKET?.delete([...raw, `skins/${id}.png`, `uploads/${account.subjectId}/${id}`]);
    // Preserve usage and billing counts while expiring all access to this generation.
    const now = nowIso();
    await env.DB.prepare(
      `UPDATE jobs SET expires_at = ?, updated_at = ?, prompt = NULL, output_asset_key = NULL,
       upload_asset_key = NULL, look_id = NULL WHERE job_id = ? AND subject_id = ? AND job_type = 'generate' AND job_status = 'succeeded'`,
    ).bind(now, now, id, account.subjectId).run();
    return json({ ok: true });
  }
  if (path === "/api/history" && method === "GET") {
    const account = await resolveSubject(env, request);
    if (account.subjectType !== "user") return apiError(401, "auth_required", "Sign in to view your skins.");
    const { results } = await env.DB.prepare(
      `SELECT job_id, source, model, created_at, expires_at FROM jobs
       WHERE subject_id = ? AND job_type = 'generate' AND job_status = 'succeeded'
       AND expires_at > ? ORDER BY created_at DESC, job_id DESC`,
    ).bind(account.subjectId, nowIso()).all();
    return Response.json({ skins: results }, { headers: { "Cache-Control": "private, no-store" } });
  }
  if (path === "/api/payments/catalog" && method === "GET") {
    const account = await resolveSubject(env, request);
    const prior = account.subjectType === "user" && await env.DB.prepare(
      "SELECT 1 FROM emerald_orders WHERE user_id=? AND status IN ('paid','refunded') LIMIT 1"
    ).bind(account.subjectId).first();
    return Response.json({
      ok: true, preview: isPreview(env), checkoutOpen: previewTestCheckoutOpen(env),
      starterAvailable: Boolean(env.WAFFO_PRODUCT_ID_EMERALD_10?.trim()),
      packs: Object.values(EMERALD_PACKS).filter(p => !prior || p.sku !== "emerald_10"),
    }, {headers: {"Cache-Control":"private, no-store"}});
  }
  if (path === "/api/payments/order" && method === "GET") {
    const account = await resolveSubject(env, request);
    if (account.subjectType !== "user") return apiError(401, "auth_required", "Sign in to view this order.");
    const orderId = (url.searchParams.get("id") ?? "").trim();
    const order = await env.DB.prepare(
      "SELECT status, emeralds_granted FROM emerald_orders WHERE order_id = ? AND user_id = ?",
    ).bind(orderId, account.subjectId).first<{ status: string; emeralds_granted: number }>();
    if (!order) return apiError(404, "not_found", "Order not found for this account.");
    if (order.status === "created") {
      // Fallback reconciliation: if the Waffo webhook was delayed or not yet
      // registered, verify the payment directly against Waffo GraphQL and
      // credit idempotently through the same ledger transaction.
      const reconciled = await reconcileEmeraldOrderFromWaffo(env, orderId);
      if (reconciled.reconciled) {
        return json({ ok: true, status: "paid", credited: reconciled.credited });
      }
    }
    return json({ ok: true, status: order.status, credited: order.status === "paid" ? order.emeralds_granted : 0 });
  }
  if (path === "/api/payments/checkout" && method === "POST") return paymentsCheckout(request, env);
  if (path === "/api/payments/waffo-webhook" && method === "POST") return paymentsWaffoWebhook(request, env);
  // Site-config/settings: public owner analytics ids from the site's D1
  // settings table (migrations/0010_analytics_tags.sql). Never secrets.
  if (path === "/api/_site/config" && method === "GET") return siteConfigGet(env);

  const jobAsset = path.match(/^\/api\/jobs\/([^/]+)\/asset$/);
  if (jobAsset && method === "GET") return jobAssetGet(request, env, jobAsset[1]);
  const jobRaw = path.match(/^\/api\/jobs\/([^/]+)\/raw$/);
  if (jobRaw && method === "GET") return jobRawGet(request, env, jobRaw[1]);
  const jobGet = path.match(/^\/api\/jobs\/([^/]+)$/);
  if (jobGet && method === "GET") return jobStatus(request, env, jobGet[1]);
  const exportFile = path.match(/^\/api\/export\/([^/]+)\/file$/);
  if (exportFile && method === "GET") return exportFileGet(request, env, exportFile[1]);

  return apiError(404, "not_found", "Unknown API route.");
}

async function session(request: Request, env: Env): Promise<Response> {
  const guest = await resolveSubject(env, request);
  const ip = await ipHash(env, request);
  const now = nowIso();
  await ensureSubject(env, guest, ip, now);
  if (guest.subjectType === "user") {
    try {
      await grantSignInGemOnce(env, guest.subjectId);
    } catch {
      /* fail soft if migration is not applied yet */
    }
  }
  const current = await loadCurrentGenerateJob(env, guest.subjectId, {
    ipHash: ip,
    unlimitedGen: isUnlimitedGenSubject(env, guest),
  });
  const entitlement = await loadEntitlementForSubject(env, guest);
  if (guest.subjectType === "guest") {
    const network = await checkGuestIpQuota(env, ip, now);
    entitlement.gen_remaining = Math.min(entitlement.gen_remaining, Math.max(0, network.limit - network.used));
  }
  const emerald =
    guest.subjectType === "user" ? await loadEmeraldBalance(env, guest.subjectId) : null;
  return withCookies(json(sessionPayload(env, guest, entitlement, current, emerald)), guest.setCookie);
}

async function generate(request: Request, env: Env, ctx?: WorkerExecutionContext): Promise<Response> {
  const guest = await resolveSubject(env, request);
  const ip = await ipHash(env, request);
  const now = nowIso();
  await ensureSubject(env, guest, ip, now);
  const unlimitedGen = isUnlimitedGenSubject(env, guest);
  const entitlement = await loadEntitlementForSubject(env, guest);

  const ct = request.headers.get("content-type") || "";
  let prompt = "";
  let model: SkinModel = "classic";
  let style: SkinStyleId = "classic";
  let source: GenerateSource = "text";
  let lookId: string | null = null;
  let image: Uint8Array | null = null;
  let customMode = false;

  try {
    if (ct.includes("multipart/form-data")) {
      const form = await request.formData();
      prompt = String(form.get("prompt") || "").trim();
      const m = String(form.get("model") || "classic");
      model = m === "slim" ? "slim" : "classic";
      style = parseSkinStyle(form.get("style"));
      const s = String(form.get("source") || "");
      customMode = String(form.get("mode") || "").trim() === "custom";
      lookId = String(form.get("look_id") || "").trim() || null;
      const file = form.get("image");
      if (file && file instanceof File && file.size > 0) {
        const max = entitlement.max_upload_bytes;
        if (file.size > max) {
          return withCookies(
            apiError(400, "payload_too_large", "This file is larger than the current upload cap.", {
              max_upload_bytes: max,
              max_upload_bytes_pending: true,
            }),
            guest.setCookie,
          );
        }
        image = new Uint8Array(await file.arrayBuffer());
      }
      if (s === "remix" || lookId) source = "remix";
      else if (s === "image" || image) source = "image";
      else source = "text";
    } else {
      const body = (await request.json()) as Record<string, unknown>;
      prompt = String(body.prompt || "").trim();
      model = body.model === "slim" ? "slim" : "classic";
      style = parseSkinStyle(body.style);
      customMode = typeof body.mode === "string" && body.mode.trim() === "custom";
      lookId = typeof body.look_id === "string" && body.look_id.trim() ? body.look_id.trim() : null;
      if (body.source === "remix" || lookId) source = "remix";
      else if (body.source === "image") source = "image";
      else source = "text";
    }
  } catch {
    return withCookies(apiError(400, "invalid_input", "The request body could not be read."), guest.setCookie);
  }

  if (source === "text" && !prompt) {
    return withCookies(
      apiError(400, "invalid_input", "Describe a character you have the right to request, or choose a file."),
      guest.setCookie,
    );
  }
  if (source === "image") {
    if (!image) {
      return withCookies(apiError(400, "invalid_input", "Choose a supported image before you generate."), guest.setCookie);
    }
    const kind = sniffImage(image);
    if (kind === "unknown") {
      return withCookies(
        apiError(400, "unsupported_media", "Choose a PNG, JPEG, or WebP image up to 8 MB."),
        guest.setCookie,
      );
    }
  }
  if (source === "remix") {
    if (!lookId || !LOOKS.has(lookId)) {
      return withCookies(apiError(400, "invalid_input", "Unknown workshop look."), guest.setCookie);
    }
  }

  // Signed-in custom generation (mode=custom) spends one Emerald gem per job
  // (unless allowlisted unlimited). Signed-out guests are NOT blocked with 401
  // here — they proceed to the monthly guest quota, and salted IP-hash quota.
  const payWithGems = (customMode || source === "image" || source === "text") && guest.subjectType === "user" && !unlimitedGen;
  if (payWithGems) {
    try {
      await grantSignInGemOnce(env, guest.subjectId);
    } catch {
      /* fail soft if migration is not applied yet */
    }
    const gems = await loadGemState(env, guest.subjectId);
    if ((gems?.balance ?? 0) < CUSTOM_GENERATE_GEM_COST) {
      return withCookies(insufficientGemsResponse(gems?.balance ?? 0), guest.setCookie);
    }
  }

  // Content safety (local lexicon + Waffo Prompt Sift) before quota charge / job create.
  // Remix or image with no user text → skip Prompt Sift, record as no_user_text.
  const safety = await screenPromptBeforeGenerate(env, prompt);
  if (safety.hasUserText) {
    const transport = safety.sift?.transport;
    const result = transport && transport !== "ok" ? "failed" :
      safety.allowed ? "allow" : safety.sift?.action === "review" ? "review" : "block";
    await recordCheck(env, "prompt", result, transport);
  }
  const moderationPre = auditFieldsFromPre(safety);
  if (!safety.allowed && safety.reject) {
    const jobId = crypto.randomUUID();
    const ttl = num(env, "JOB_TTL_SECONDS", 604800);
    const expires = new Date(Date.now() + ttl * 1000).toISOString();
    await env.DB.prepare(
      `INSERT INTO jobs (
         job_id, subject_id, job_type, job_status, source, model, prompt, look_id,
         entitlement_charged, backend, error_code, error_message, created_at, updated_at, expires_at
       ) VALUES (?, ?, 'generate', 'failed', ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        jobId,
        guest.subjectId,
        source,
        model,
        prompt || null,
        lookId,
        backendMode(env),
        safety.reject.code,
        safety.reject.message,
        now,
        now,
        expires,
      )
      .run();
    await persistJobModeration(env, jobId, moderationPre);
    return withCookies(
      apiError(safety.reject.status, safety.reject.code, safety.reject.message, {
        job_id: jobId,
        sift_action: moderationPre.sift_action,
        local_lexicon_hit: moderationPre.local_lexicon_hit,
      }),
      guest.setCookie,
    );
  }

  // Guest (signed-out) monthly quota. Identity is the guest
  // cookie subject only — no fingerprinting; IP monthly/hourly limits below are
  // untouched. Custom mode already required sign-in above, so guests here are
  // always on the free path. Edit/preview/download never consult this.
  if (guest.subjectType !== "user") {
    const decision = await checkGuestGenerateQuota(env, guest.subjectId, now, { unlimitedGen });
    if (!decision.allowed) {
      return withCookies(
        apiError(429, "guest_quota_exceeded", "You’ve used this month’s free guest generation. Your first Google sign-in includes 1 free Emerald. You can also buy more Emeralds.", {
          category: "quota_exhausted",
          remaining: 0,
          gen_success_used: decision.used,
          gen_success_limit: decision.limit,
          login_url: "/login",
          pricing_url: "/pricing",
        }),
        guest.setCookie,
      );
    }
    // Salted IP-hash free-quota layer (guest_ip_quota): the same monthly
    // success limit per network, so clearing browser storage or switching
    // browsers cannot reset it. Only sha256(salt:IP) is used; signed-in users
    // never reach this branch. Only successful generations consume quota.
    const ipDecision = await checkGuestIpQuota(env, ip, now);
    if (!ipDecision.allowed) {
      return withCookies(
        apiError(
          429,
          "guest_ip_quota_exceeded",
          "This network has used this month’s free guest generation. Your first Google sign-in includes 1 free Emerald. You can also buy more Emeralds.",
          {
            category: "quota_exhausted",
            remaining: 0,
            ip_success_used: ipDecision.used,
            ip_success_limit: ipDecision.limit,
            login_url: "/login",
            pricing_url: "/pricing",
          },
        ),
        guest.setCookie,
      );
    }
  }

  const consumes = source !== "remix" || entitlement.remix_consumes_quota;
  // Signed-in gem-paid custom generation spends Emeralds instead of the free
  // monthly allowance. Guests still consume their monthly free allowance.
  const chargeQuota = !payWithGems && consumes && !unlimitedGen;
  if (chargeQuota && entitlement.gen_remaining <= 0) {
    return withCookies(
      apiError(
        429,
        "quota_exceeded",
        `You’ve used this month’s free limit of ${entitlement.gen_success_limit} successful generation${entitlement.gen_success_limit === 1 ? "" : "s"}. Sign in with Google or buy Emeralds on the pricing page to continue.`,
        {
          category: "quota_exhausted",
          remaining: 0,
          gen_success_used: entitlement.gen_success_used,
          gen_success_limit: entitlement.gen_success_limit,
          gen_success_limit_pending: false,
        },
      ),
      guest.setCookie,
    );
  }
  const ipUsed = await ipUsedThisPeriod(env, ip, entitlement.period_start);
  if (chargeQuota && ipUsed >= entitlement.gen_success_limit) {
    return withCookies(
      apiError(
        429,
        "quota_exceeded",
        `You’ve used this month’s free limit of ${entitlement.gen_success_limit} successful generation${entitlement.gen_success_limit === 1 ? "" : "s"}. Sign in with Google or buy Emeralds on the pricing page to continue.`,
        {
          reason: "ip_period_limit",
          category: "quota_exhausted",
          remaining: 0,
          gen_success_limit_pending: false,
        },
      ),
      guest.setCookie,
    );
  }

  await loadCurrentGenerateJob(env, guest.subjectId, { ipHash: ip, unlimitedGen });
  const concurrent = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM jobs WHERE subject_id = ? AND job_type = 'generate' AND job_status IN ('queued','running')`,
  )
    .bind(guest.subjectId)
    .first<{ n: number }>();
  if ((concurrent?.n ?? 0) >= entitlement.max_concurrent_jobs) {
    const current = await loadCurrentGenerateJob(env, guest.subjectId, { ipHash: ip, unlimitedGen });
    return withCookies(
      apiError(409, "concurrent_limit", CONCURRENT_LIMIT_MESSAGE, current ? { job: current } : undefined),
      guest.setCookie,
    );
  }

  const since = hoursAgoIso(1);
  const hourCount = guest.subjectType === "user"
    ? (await env.DB.prepare(`SELECT COUNT(*) AS n FROM jobs WHERE subject_id = ? AND job_type = 'generate'
         AND created_at >= ? AND job_status IN ('running','queued','succeeded')`)
        .bind(guest.subjectId, since).first<{ n: number }>())?.n ?? 0
    : await countRecent(env, ip, "generate", since);
  if (!unlimitedGen && hourCount >= entitlement.gen_jobs_per_hour_limit) {
    // Always attach the guest cookie so a first-time visitor's freshly issued
    // guest identity survives even an error response; dropping it here made
    // the session subject drift between /api/generate and /api/session.
    return withCookies(
      apiError(429, "rate_limited", "Too many generation attempts this hour. Try again later."),
      guest.setCookie,
    );
  }
  if (!hasOpenAiImage(env)) {
    await recordCheck(env, "configuration", "failed", "vision_unavailable");
    return withCookies(apiError(503, "safety_unavailable", "Safety checks are temporarily unavailable. Please try again shortly."), guest.setCookie);
  }
  // Site-wide daily guest AI budget guardrail (¥3/day warn, ¥5/day pause).
  // Debited before upload vision moderation / model call so failures and
  // retries are included. Signed-in users, editing, preview, and downloads
  // are never affected.
  if (guest.subjectType !== "user" && !unlimitedGen && backendMode(env) === "live") {
    const budget = await checkAndRecordGuestAiBudget(env, source, now);
    if (!budget.allowed) {
      return withCookies(
        apiError(503, "guest_ai_budget_paused", GUEST_AI_BUDGET_PAUSED_MESSAGE, {
          resets_at: budget.resetsAt,
          login_url: "/login",
          pricing_url: "/pricing",
        }),
        guest.setCookie,
      );
    }
  }
  if (guest.subjectType === "guest") await recordRate(env, ip, guest.subjectId, "generate", now);
  if (image) {
    const kind = sniffImage(image);
    if (kind === "unknown") return withCookies(apiError(400, "invalid_input", "Choose a PNG, JPEG or WebP image."), guest.setCookie);
    const review = await moderateUpload(env, image, kind);
    await recordCheck(env, "upload", review.verdict, review.reason);
    if (review.verdict === "block") {
      return withCookies(apiError(400, "image_blocked", "This image doesn't meet our usage guidelines. Choose a different image."), guest.setCookie);
    }
    if (review.verdict !== "allow") {
      return withCookies(apiError(503, "safety_unavailable", "We couldn't check your image. Generation hasn't started. Please try again shortly."), guest.setCookie);
    }
    // Another tab may have started a job while the vision request was pending.
    const active = await loadCurrentGenerateJob(env, guest.subjectId, { ipHash: ip, unlimitedGen });
    if (active && (active.job_status === "queued" || active.job_status === "running") && entitlement.max_concurrent_jobs === 1) {
      return withCookies(apiError(409, "concurrent_limit", CONCURRENT_LIMIT_MESSAGE, { job: active }), guest.setCookie);
    }
  }
  const backend = backendMode(env);
  const jobId = crypto.randomUUID();
  const ttl = num(env, "JOB_TTL_SECONDS", 604800);
  const expires = new Date(Date.now() + ttl * 1000).toISOString();

  if (backend === "live") {
    let uploadKey: string | null = null;
    if (image && env.BUCKET) {
      uploadKey = `uploads/${guest.subjectId}/${jobId}`;
      await putObject(env, uploadKey, image, "application/octet-stream");
    }

    const template = await loadBlankTemplate(env, request, model);
    const remixSkin = source === "remix" && lookId ? await loadBundledSkin(env, request, lookId) : null;
    const styleOutfitPng =
      style !== "classic"
        ? await loadAsset(env, request, `/assets/skins/styles/${style}.png`).catch(() => null)
        : null;
    const insertRunningJob = env.DB.prepare(
      `INSERT INTO jobs (
         job_id, subject_id, job_type, job_status, source, model, prompt, look_id,
         entitlement_charged, backend, upload_asset_key, created_at, updated_at, expires_at
       ) VALUES (?, ?, 'generate', 'running', ?, ?, ?, ?, 0, 'live', ?, ?, ?, ?)`,
    )
      .bind(jobId, guest.subjectId, source, model, prompt || null, lookId, uploadKey, now, now, expires);
    if (payWithGems) {
      // One gem, debited in the same D1 batch (transaction) that creates the
      // job. A wallet CHECK (balance >= 0) failure rolls the job back with it,
      // so a concurrent spend can never produce a free custom job.
      try {
        await env.DB.batch([
          insertRunningJob,
          spendGemStatement(env, guest.subjectId, now),
          env.DB.prepare(`INSERT INTO emerald_ledger
            (ledger_id,user_id,entry_type,delta,balance_after,job_id,idempotency_key,created_at)
            VALUES (?, ?, 'generation_debit', -1,
              (SELECT balance FROM emerald_wallets WHERE user_id = ?), ?, ?, ?)`)
            .bind("generate:" + jobId, guest.subjectId, guest.subjectId, jobId, "generate:" + jobId, now),
        ]);
      } catch {
        const gems = await loadGemState(env, guest.subjectId);
        if (gems && gems.balance < CUSTOM_GENERATE_GEM_COST) return withCookies(insufficientGemsResponse(gems.balance), guest.setCookie);
        return withCookies(apiError(503, "service_interrupted", "Could not start generation. No Emerald was charged. Please retry."), guest.setCookie);
      }
    } else {
      await insertRunningJob.run();
    }

    const followThroughArgs = {
      jobId,
      subjectId: guest.subjectId,
      ipHash: ip,
      chargeQuota,
      periodStart: entitlement.period_start,
      jobCreatedAt: now,
      moderationPre,
      input: {
        source,
        prompt,
        model,
        style,
        upload: image,
        remixSkin,
        template,
        styleOutfitPng,
        subjectId: guest.subjectId,
        jobId,
      },
    } as const;
    const followThrough = runLiveGenerateFollowThrough(env, followThroughArgs);
    // Count the guest's successful generation against both the monthly session
    // allowance and the salted IP-hash allowance once the follow-through
    // actually succeeds (never on failure, cancellation or safety block).
    const finalized =
      guest.subjectType !== "user" && chargeQuota
        ? followThrough.then(async (res) => {
            if (res.action === "succeeded") {
              await Promise.all([
                recordGuestGenSuccess(env, guest.subjectId, nowIso()),
                recordGuestIpQuotaSuccess(env, ip, nowIso()),
              ]).catch(() => undefined);
            }
            return res;
          })
        : followThrough;
    const safeFinalized = finalized.catch((err) => {
      const detail = err instanceof Error ? err.message : "error";
      if (/secret|api[_-]?key|bearer|token|password|authorization/i.test(detail)) {
        console.error("live generate follow-through failed");
      } else {
        console.error("live generate follow-through failed", detail);
      }
      return null;
    });

    // Register waitUntil so a client disconnect cannot abort follow-through,
    // AND wait up to 75s on the active request lifecycle (safely under
    // Cloudflare's 100s proxy timeout) so slow vision/moderation calls are not
    // silently killed by Cloudflare Workers' 30s post-response waitUntil cap
    // (total budget: 75s in-request + 30s waitUntil = 105s).
    if (ctx?.waitUntil) {
      ctx.waitUntil(safeFinalized.then(() => undefined));
      const IN_REQUEST_WAIT_MS = 75_000;
      let waitTimer: ReturnType<typeof setTimeout> | undefined;
      const raced = await Promise.race([
        safeFinalized.then((res) => ({ done: true as const, res })),
        new Promise<{ done: false }>((resolve) => {
          waitTimer = setTimeout(() => resolve({ done: false }), IN_REQUEST_WAIT_MS);
        }),
      ]);
      if (waitTimer !== undefined) clearTimeout(waitTimer);
      const saved = await env.DB.prepare(`SELECT * FROM jobs WHERE job_id = ?`).bind(jobId).first<Record<string, unknown>>();
      const ent = await loadEntitlementForSubject(env, guest);
      const succeeded = raced.done && raced.res?.action === "succeeded";
      const payload: Record<string, unknown> = {
        ok: true,
        backend: "live",
        job: await withRawAssetUrl(env, jobToDto(saved || {}, "live"), succeeded),
        entitlement: ent,
      };
      if (raced.done && raced.res?.action === "succeeded") {
        payload.image_model = raced.res.model_id;
        payload.conversion_method = raced.res.method;
        if (raced.res.usage) payload.image_usage = raced.res.usage;
        if (raced.res.fallback) payload.image_fallback = true;
      }
      if (safety.softNotice) payload.soft_notice = safety.softNotice;
      return withCookies(json(payload), guest.setCookie);
    }

    const finished = await finalized;
    const saved = await env.DB.prepare(`SELECT * FROM jobs WHERE job_id = ?`).bind(jobId).first<Record<string, unknown>>();
    const ent = await loadEntitlementForSubject(env, guest);
    const payload: Record<string, unknown> = {
      ok: true,
      backend: "live",
      job: await withRawAssetUrl(env, jobToDto(saved || {}, "live"), finished.action === "succeeded"),
      entitlement: ent,
    };
    if (finished.action === "succeeded") {
      payload.image_model = finished.model_id;
      payload.conversion_method = finished.method;
      if (finished.usage) payload.image_usage = finished.usage;
      if (finished.fallback) payload.image_fallback = true;
    }
    if (safety.softNotice) payload.soft_notice = safety.softNotice;
    return withCookies(json(payload), guest.setCookie);
  }

  // Stub path: return a clearly labeled workshop skin. Do not claim a model ran.
  const chosen = source === "remix" && lookId ? lookId : pickLook(prompt || lookId || jobId);
  let skin: Uint8Array;
  try {
    skin = await loadBundledSkin(env, request, chosen);
  } catch (err) {
    return withCookies(apiError(500, "internal_error", "Workshop skin assets are missing from this deploy."), guest.setCookie);
  }

  let uploadKey: string | null = null;
  if (image && env.BUCKET) {
    const uploadTtl = num(env, "UPLOAD_TTL_SECONDS", 86400);
    uploadKey = `uploads/${guest.subjectId}/${jobId}`;
    await putObject(env, uploadKey, image, "application/octet-stream");
    // Custom metadata TTL is enforced by later cleanup; numeric period is [待确认].
    void uploadTtl;
  }

  // Output moderation before display / charge (stub workshop skins too).
  const out = await gateSkinBeforeDisplay(env, skin);
  await recordCheck(env, "output", out.verdict, out.reason, jobId);
  if (out.verdict !== "allow") {
    const message = out.verdict === "block" ? MSG_OUTPUT_BLOCKED : MSG_OUTPUT_FAILED;
    const code = out.verdict === "block" ? "content_blocked" : "content_review";
    await env.DB.prepare(
      `INSERT INTO jobs (
         job_id, subject_id, job_type, job_status, source, model, prompt, look_id,
         entitlement_charged, backend, error_code, error_message, upload_asset_key, created_at, updated_at, expires_at
       ) VALUES (?, ?, 'generate', 'failed', ?, ?, ?, ?, 0, 'stub', ?, ?, ?, ?, ?, ?)`,
    )
      .bind(jobId, guest.subjectId, source, model, prompt || null, source === "remix" ? lookId : chosen, code, message, uploadKey, now, now, expires)
      .run();
    await persistJobModeration(env, jobId, auditFieldsFromOutput(moderationPre, out));
    return withCookies(apiError(out.verdict === "block" ? 400 : 503, code, message, { job_id: jobId }), guest.setCookie);
  }

  const assetKey = `skins/${jobId}.png`;
  if (env.BUCKET) {
    await putObject(env, assetKey, skin, "image/png");
  }

  const insertSucceededJob = env.DB.prepare(
    `INSERT INTO jobs (
       job_id, subject_id, job_type, job_status, source, model, prompt, look_id,
       entitlement_charged, backend, output_asset_key, upload_asset_key, created_at, updated_at, expires_at
     ) VALUES (?, ?, 'generate', 'succeeded', ?, ?, ?, ?, ?, 'stub', ?, ?, ?, ?, ?)`,
  )
    .bind(
      jobId,
      guest.subjectId,
      source,
      model,
      prompt || null,
      source === "remix" ? lookId : chosen,
      chargeQuota ? 1 : 0,
      assetKey,
      uploadKey,
      now,
      now,
      expires,
    );
  if (payWithGems) {
    // One gem, debited in the same D1 batch (transaction) that creates the job.
    try {
      await env.DB.batch([insertSucceededJob, spendGemStatement(env, guest.subjectId, now)]);
    } catch {
      const gems = await loadGemState(env, guest.subjectId);
      return withCookies(insufficientGemsResponse(gems?.balance ?? 0), guest.setCookie);
    }
  } else {
    await insertSucceededJob.run();
  }

  await persistJobModeration(env, jobId, auditFieldsFromOutput(moderationPre, out));

  if (chargeQuota) {
    await chargeSuccess(env, guest.subjectId, ip, entitlement.period_start, now);
    if (guest.subjectType !== "user") {
      await recordGuestGenSuccess(env, guest.subjectId, now);
      await recordGuestIpQuotaSuccess(env, ip, now);
    }
  }

  const saved = await env.DB.prepare(`SELECT * FROM jobs WHERE job_id = ?`).bind(jobId).first<Record<string, unknown>>();
  const ent = await loadEntitlementForSubject(env, guest);
  return withCookies(
    json({
      ok: true,
      backend: "stub",
      job: jobToDto(saved || {}, "stub"),
      entitlement: ent,
      ...(safety.softNotice ? { soft_notice: safety.softNotice } : {}),
    }),
    guest.setCookie,
  );
}

async function generateProgress(request: Request, env: Env): Promise<Response> {
  const guest = await resolveSubject(env, request);
  const row = await env.DB.prepare(
    `SELECT * FROM jobs
      WHERE subject_id = ? AND job_type = 'generate' AND job_status IN ('running', 'queued')
      ORDER BY created_at DESC LIMIT 1`,
  )
    .bind(guest.subjectId)
    .first<Record<string, unknown>>();
  if (!row) {
    return json({ ok: true, job: null });
  }
  const jobId = String(row.job_id);
  return json({
    ok: true,
    job: {
      job_id: jobId,
      job_status: String(row.job_status),
      source: (row.source as Job["source"]) ?? null,
      progress_stage: getLiveJobProgress(jobId) ?? validProgressStage(row.progress_stage),
      updated_at: String(row.updated_at),
    },
  });
}

const liveRefineProgress = new Map<string, { stage: RefineProgressStage; updatedAt: number }>();

function setRefineStage(subjectId: string, jobId: string, stage: RefineProgressStage | null) {
  const key = `${subjectId}:${jobId}`;
  if (!stage) {
    liveRefineProgress.delete(key);
    return;
  }
  liveRefineProgress.set(key, { stage, updatedAt: Date.now() });
}

async function refineProgress(request: Request, env: Env, url: URL): Promise<Response> {
  const guest = await resolveSubject(env, request);
  const jobId = (url.searchParams.get("jobId") || "").trim();
  if (!jobId) return json({ ok: true, stage: null });
  const entry = liveRefineProgress.get(`${guest.subjectId}:${jobId}`);
  if (!entry || Date.now() - entry.updatedAt > 120_000) {
    return json({ ok: true, stage: null });
  }
  return json({ ok: true, stage: entry.stage });
}

async function refineSkin(request: Request, env: Env): Promise<Response> {
  const guest = await resolveSubject(env, request);
  const ip = await ipHash(env, request);
  const now = nowIso();
  await ensureSubject(env, guest, ip, now);

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return withCookies(apiError(400, "invalid_input", "Invalid refine request."), guest.setCookie);
  }

  const jobId = typeof body.jobId === "string" ? body.jobId.trim() : "";
  const instruction = typeof body.instruction === "string" ? body.instruction.trim().slice(0, 240) : "";
  if (!jobId) {
    return withCookies(apiError(400, "invalid_input", "Generate a skin before refining."), guest.setCookie);
  }
  if (!instruction) {
    return withCookies(
      apiError(400, "invalid_input", "Pick a focus chip or describe what you want AI Refine to fix."),
      guest.setCookie,
    );
  }

  // Prevent concurrent double-submit on the same job.
  const inflight = liveRefineProgress.get(`${guest.subjectId}:${jobId}`);
  if (inflight && Date.now() - inflight.updatedAt < 120_000) {
    return withCookies(
      apiError(409, "refine_in_progress", "AI Refine is already running for this skin."),
      guest.setCookie,
    );
  }

  // AI Refine: Google sign-in unlocks 1 free try per account, then 1 Emerald per successful refine.
  const unlimitedGen = isUnlimitedGenSubject(env, guest);
  if (!unlimitedGen && guest.subjectType !== "user") {
    return withCookies(
      apiError(
        401,
        "auth_required",
        "Sign in with Google for 1 free AI Refine try, then 1 Emerald per refine.",
        { gem_cost: CUSTOM_GENERATE_GEM_COST, login_url: "/login", pricing_url: "/pricing" },
      ),
      guest.setCookie,
    );
  }

  const freeTrialAvailable =
    guest.subjectType === "user" && !unlimitedGen ? await hasFreeRefineTrial(env, guest.subjectId) : false;
  const payWithGems = guest.subjectType === "user" && !unlimitedGen && !freeTrialAvailable;
  if (payWithGems) {
    try {
      await grantSignInGemOnce(env, guest.subjectId);
    } catch {
      /* fail soft if migration is not applied yet */
    }
    const gems = await loadGemState(env, guest.subjectId);
    if ((gems?.balance ?? 0) < CUSTOM_GENERATE_GEM_COST) {
      return withCookies(insufficientGemsResponse(gems?.balance ?? 0), guest.setCookie);
    }
  }

  if (!hasRefineProvider(env)) {
    return withCookies(
      apiError(503, "model_unavailable", "AI Refine is temporarily unavailable. Please try again shortly."),
      guest.setCookie,
    );
  }

  const recentRefines = await countRecent(env, ip, "refine", hoursAgoIso(1));
  if (!unlimitedGen && recentRefines >= 60) {
    return withCookies(
      apiError(429, "rate_limited", "Too many refine attempts this hour. Please try again later."),
      guest.setCookie,
    );
  }

  setRefineStage(guest.subjectId, jobId, "preparing");
  try {
    if (instruction) {
      const safety = await screenPromptBeforeGenerate(env, instruction);
      if (!safety.allowed && safety.reject) {
        return withCookies(
          apiError(safety.reject.status, safety.reject.code, safety.reject.message),
          guest.setCookie,
        );
      }
    }

    const row = await env.DB.prepare(
      `SELECT job_id, source, model, prompt, output_asset_key, upload_asset_key, job_status, expires_at
         FROM jobs
        WHERE job_id = ? AND subject_id = ? AND job_type = 'generate'`,
    )
      .bind(jobId, guest.subjectId)
      .first<{
        job_id: string;
        source: string | null;
        model: string | null;
        prompt: string | null;
        output_asset_key: string | null;
        upload_asset_key: string | null;
        job_status: string;
        expires_at: string | null;
      }>();

    if (!row || row.job_status !== "succeeded" || (row.expires_at && row.expires_at <= now)) {
      return withCookies(apiError(404, "not_found", "This generated skin is no longer available to refine."), guest.setCookie);
    }

    // Allow unlimited iterative AI Refine passes on the same skin:
    // each subsequent pass builds on top of the latest refined spec (falling back to the initial spec).
    const existingRefined = await getObject(env, generatedParamRefinedKey(jobId));
    const parsedRefined = existingRefined ? parseParamRaw(existingRefined) : null;
    const origSpecBytes = parsedRefined ? null : await getObject(env, generatedParamRawKey(jobId));
    const currentSpec = parsedRefined ?? (origSpecBytes ? parseParamRaw(origSpecBytes) : null);

    if (!currentSpec) {
      return withCookies(
        apiError(400, "refine_unsupported", "AI Refine is available for newly generated skins."),
        guest.setCookie,
      );
    }
    if (row.model === "slim" || row.model === "classic") {
      currentSpec.slim = row.model === "slim";
    }

    const referenceImage = row.upload_asset_key ? await getObject(env, row.upload_asset_key) : null;
    // On pass #1, reuse the stored original PNG; on pass #2+, pass null so refineParamSkin
    // renders the latest refined spec into the 3-view comparison sheet instead of inspecting the stale original PNG.
    const currentPng = parsedRefined
      ? null
      : row.output_asset_key
        ? await getObject(env, row.output_asset_key)
        : null;

    await recordRate(env, ip, guest.subjectId, "refine", now);

    const refined = await refineParamSkin(env, {
      currentSpec,
      currentPng,
      referenceImage,
      originalPrompt: row.prompt ?? undefined,
      instruction: instruction || undefined,
      onProgress: (stage) => setRefineStage(guest.subjectId, jobId, stage),
    });

    // If conservative auto-audit (or safety guards) produced no net change,
    // do NOT charge an Emerald, do NOT consume the 1 free trial, and keep current skin intact.
    if (!refined.changed) {
      const entitlement = await loadEntitlementForSubject(env, guest);
      return withCookies(
        json({
          ok: true,
          skin_data_url: `data:image/png;base64,${toBase64(refined.png)}`,
          summary: refined.summary,
          changed: false,
          charged: false,
          model_id: refined.model_id,
          used_free_trial: false,
          entitlement,
        }),
        guest.setCookie,
      );
    }

    setRefineStage(guest.subjectId, jobId, "reviewing");
    const mod = await moderateSkinOutput(env, refined.png);
    if (mod.verdict === "block") {
      return withCookies(apiError(400, "output_blocked", MSG_OUTPUT_BLOCKED), guest.setCookie);
    }

    // Charge ONLY after refinement produces an actual improvement + passes safety check:
    // - 1st try per signed-in account: claim unique refine_trial:<user_id> (0 Emerald).
    // - Subsequent tries (or concurrent 2nd click): atomically debit 1 Emerald.
    let usedFreeTrial = false;
    let charged = false;
    if (guest.subjectType === "user" && !unlimitedGen) {
      const doneAt = nowIso();
      let needDebit = !freeTrialAvailable;
      if (freeTrialAvailable) {
        try {
          await env.DB.prepare(
            `INSERT INTO emerald_ledger
              (ledger_id,user_id,entry_type,delta,balance_after,job_id,idempotency_key,created_at)
             VALUES (?, ?, 'refine_trial', 0,
               COALESCE((SELECT balance FROM emerald_wallets WHERE user_id = ?), 0), ?, ?, ?)`,
          )
            .bind(`refine_trial:${guest.subjectId}`, guest.subjectId, guest.subjectId, jobId, `refine_trial:${guest.subjectId}`, doneAt)
            .run();
          usedFreeTrial = true;
        } catch {
          // Concurrent second request lost the trial UNIQUE constraint: fall back to 1 Emerald debit.
          needDebit = true;
        }
      }
      if (needDebit) {
        const refineId = crypto.randomUUID();
        try {
          await env.DB.batch([
            spendGemStatement(env, guest.subjectId, doneAt),
            env.DB.prepare(
              `INSERT INTO emerald_ledger
                (ledger_id,user_id,entry_type,delta,balance_after,job_id,idempotency_key,created_at)
               VALUES (?, ?, 'refine_debit', -1,
                 (SELECT balance FROM emerald_wallets WHERE user_id = ?), ?, ?, ?)`,
            ).bind(`refine:${refineId}`, guest.subjectId, guest.subjectId, jobId, `refine:${refineId}`, doneAt),
          ]);
          charged = true;
        } catch {
          const gems = await loadGemState(env, guest.subjectId);
          return withCookies(insufficientGemsResponse(gems?.balance ?? 0), guest.setCookie);
        }
      }
    }

    if (env.BUCKET) {
      await putObject(env, generatedParamRefinedKey(jobId), encodeParamRaw(refined.spec), "application/json");
    }

    const entitlement = await loadEntitlementForSubject(env, guest);
    return withCookies(
      json({
        ok: true,
        skin_data_url: `data:image/png;base64,${toBase64(refined.png)}`,
        summary: refined.summary,
        changed: refined.changed,
        charged,
        model_id: refined.model_id,
        used_free_trial: usedFreeTrial,
        entitlement,
      }),
      guest.setCookie,
    );
  } catch (err) {
    const msg =
      err instanceof ParamRelayError
        ? err.outcome === "timeout"
          ? "AI Refine took too long. No Emerald was charged — please try again."
          : "Could not refine this skin right now. No Emerald was charged."
        : "Could not refine this skin right now. No Emerald was charged.";
    return withCookies(apiError(502, "refine_failed", msg), guest.setCookie);
  } finally {
    setRefineStage(guest.subjectId, jobId, null);
  }
}

async function jobStatus(request: Request, env: Env, jobId: string): Promise<Response> {
  const guest = await resolveSubject(env, request);
  const ip = await ipHash(env, request);
  await ensureSubject(env, guest, ip, nowIso());
  const row = await env.DB.prepare(`SELECT * FROM jobs WHERE job_id = ? AND subject_id = ? AND (expires_at IS NULL OR expires_at > ?)`)
    .bind(jobId, guest.subjectId, nowIso())
    .first<Record<string, unknown>>();
  if (!row) return withCookies(apiError(404, "not_found", "Job not found."), guest.setCookie);
  const done = await completeGenerateFromRawIfNeeded(env, row, {
    ipHash: ip,
    unlimitedGen: isUnlimitedGenSubject(env, guest),
  });
  const entitlement = await loadEntitlementForSubject(env, guest);
  const job = await withRawAssetUrl(env, jobToDto(done.row, backendMode(env)));
  return withCookies(
    json({ ok: true, backend: backendMode(env), job, entitlement }),
    guest.setCookie,
  );
}

async function jobRawGet(request: Request, env: Env, jobId: string): Promise<Response> {
  const guest = await resolveSubject(env, request);
  const row = await env.DB.prepare(
    `SELECT job_id, job_type, job_status, output_moderation_verdict FROM jobs WHERE job_id = ? AND subject_id = ? AND (expires_at IS NULL OR expires_at > ?)`,
  )
    .bind(jobId, guest.subjectId, nowIso())
    .first<{
      job_id: string;
      job_type: string;
      job_status: string;
      output_moderation_verdict: string | null;
    }>();
  if (!row || row.job_type !== "generate") {
    return apiError(404, "not_found", "No model output is available for this job.");
  }
  // Only generated/ and failed-generated/ for this job. Never upload_asset_key or skins/.
  const found = await findRawModelObject(env.BUCKET, jobId);
  if (!found) {
    return apiError(404, "not_found", "No model output is available for this job.");
  }
  const isJson = found.key.endsWith(".json");
  if (
    !canServeRawModelBytes({
      key: found.key,
      outputModerationVerdict: row.output_moderation_verdict,
      jobStatus: row.job_status,
    })
  ) {
    return apiError(404, "not_found", "No model output is available for this job.");
  }
  return new Response(found.bytes, {
    headers: {
      "content-type": isJson ? "application/json" : "image/png",
      "cache-control": "private, no-store",
      "content-disposition": isJson
        ? `attachment; filename="skingen-params-${jobId}.json"`
        : `attachment; filename="skingen-model-${jobId}.png"`,
    },
  });
}

async function jobAssetGet(request: Request, env: Env, jobId: string): Promise<Response> {
  const guest = await resolveSubject(env, request);
  const row = await env.DB.prepare(
    `SELECT output_asset_key, look_id, job_status, expires_at, backend FROM jobs WHERE job_id = ? AND subject_id = ?`,
  )
    .bind(jobId, guest.subjectId)
    .first<{ output_asset_key: string | null; look_id: string | null; job_status: string; expires_at: string | null; backend: string | null }>();
  if (!row || row.job_status !== "succeeded") {
    return apiError(404, "not_found", "No skin is available for this job.");
  }
  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
    return apiError(404, "not_found", "This skin file has expired.");
  }
  if (row.output_asset_key) {
    const fromR2 = await getObject(env, row.output_asset_key);
    if (fromR2) {
      return new Response(fromR2, {
        headers: { "content-type": "image/png", "cache-control": "private, no-store", "x-watermark": "false" },
      });
    }
  }
  // Live jobs must not fall back to a bundled workshop PNG (that would present a stub skin as live).
  if (row.backend === "live") {
    return apiError(404, "not_found", "The skin file is no longer available.");
  }
  const look = row.look_id && LOOKS.has(row.look_id) ? row.look_id : PRESET_LOOK_IDS[0];
  try {
    const skin = await loadBundledSkin(env, request, look);
    return new Response(skin, {
      headers: { "content-type": "image/png", "cache-control": "private, no-store", "x-watermark": "false" },
    });
  } catch {
    return apiError(404, "not_found", "The skin file is no longer available.");
  }
}

async function exportJob(request: Request, env: Env): Promise<Response> {
  const guest = await resolveSubject(env, request);
  const ip = await ipHash(env, request);
  const now = nowIso();
  await ensureSubject(env, guest, ip, now);
  const entitlement = await loadEntitlementForSubject(env, guest);

  if (entitlement.export_jobs_today_used >= entitlement.export_jobs_per_day_limit) {
    return withCookies(apiError(429, "rate_limited", "You have reached today’s export limit."), guest.setCookie);
  }

  let format: "png" | "mcpack" = "png";
  let jobId: string | null = null;
  let model: SkinModel = "classic";
  let pngB64: string | null = null;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    format = body.format === "mcpack" ? "mcpack" : "png";
    jobId = typeof body.job_id === "string" ? body.job_id : null;
    model = body.model === "slim" ? "slim" : "classic";
    pngB64 = typeof body.png_base64 === "string" ? body.png_base64 : null;
  } catch {
    return withCookies(apiError(400, "invalid_input", "The export request could not be read."), guest.setCookie);
  }

  let png: Uint8Array | null = null;
  if (pngB64) {
    const bytes = fromBase64(pngB64);
    const size = readPngSize(bytes);
    if (!size || size.width !== 64 || size.height !== 64) {
      return withCookies(apiError(400, "invalid_input", "Export requires a standard 64×64 PNG skin file."), guest.setCookie);
    }
    png = bytes;
  } else if (jobId) {
    const row = await env.DB.prepare(
      `SELECT output_asset_key, look_id, job_status, model FROM jobs WHERE job_id = ? AND subject_id = ? AND (expires_at IS NULL OR expires_at > ?)`,
    )
      .bind(jobId, guest.subjectId, nowIso())
      .first<{ output_asset_key: string | null; look_id: string | null; job_status: string; model: string }>();
    if (!row || row.job_status !== "succeeded") {
      return withCookies(apiError(404, "not_found", "There is no succeeded skin to export."), guest.setCookie);
    }
    if (row.model === "slim" || row.model === "classic") model = row.model;
    if (row.output_asset_key) png = await getObject(env, row.output_asset_key);
    if (!png) {
      const look = row.look_id && LOOKS.has(row.look_id) ? row.look_id : PRESET_LOOK_IDS[0];
      png = await loadBundledSkin(env, request, look);
    }
  } else {
    return withCookies(apiError(400, "invalid_input", "Provide a job_id or a 64×64 PNG to export."), guest.setCookie);
  }

  const payload = format === "mcpack" ? buildMcpack(png, model) : png;
  const exportId = crypto.randomUUID();
  const ttl = num(env, "EXPORT_TTL_SECONDS", 3600);
  const expires = new Date(Date.now() + ttl * 1000).toISOString();
  const key = `exports/${exportId}.${format === "mcpack" ? "mcpack" : "png"}`;
  if (env.BUCKET) {
    await putObject(env, key, payload, format === "mcpack" ? "application/zip" : "image/png");
  } else {
    // Without R2, keep a short-lived job row pointing at a data fallback via exports table is not enough.
    // Store as a job output under a synthetic key in D1 is not practical; require R2 for durable export.
    return withCookies(
      apiError(500, "internal_error", "Export storage is not bound in this environment."),
      guest.setCookie,
    );
  }

  await env.DB.prepare(
    `INSERT INTO exports (export_id, subject_id, job_id, format, asset_key, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(exportId, guest.subjectId, jobId, format, key, now, expires)
    .run();
  await bumpExportCount(env, guest.subjectId, now);
  await recordRate(env, ip, guest.subjectId, "export", now);

  return withCookies(
    json({
      ok: true,
      export: {
        export_id: exportId,
        format,
        download_url: `/api/export/${exportId}/file`,
        expires_at: expires,
        watermark_on_skin_file: false,
      },
    }),
    guest.setCookie,
  );
}

async function exportFileGet(request: Request, env: Env, exportId: string): Promise<Response> {
  const guest = await resolveSubject(env, request);
  const row = await env.DB.prepare(
    `SELECT format, asset_key, expires_at, subject_id FROM exports WHERE export_id = ?`,
  )
    .bind(exportId)
    .first<{ format: string; asset_key: string; expires_at: string; subject_id: string }>();
  if (!row || row.subject_id !== guest.subjectId) {
    return apiError(404, "not_found", "This download is not available.");
  }
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    return apiError(404, "not_found", "This download has expired.");
  }
  const data = await getObject(env, row.asset_key);
  if (!data) return apiError(404, "not_found", "This download is no longer stored.");
  const filename = row.format === "mcpack" ? "skingen-skin.mcpack" : "skingen-skin.png";
  const type = row.format === "mcpack" ? "application/zip" : "image/png";
  return new Response(data, {
    headers: {
      "content-type": type,
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "private, no-store",
      "x-watermark": "false",
    },
  });
}

async function contact(request: Request, env: Env): Promise<Response> {
  const guest = await resolveSubject(env, request);
  const ip = await ipHash(env, request);
  const now = nowIso();
  const limit = num(env, "CONTACT_PER_HOUR_LIMIT", 5);
  const used = await countRecent(env, ip, "contact", hoursAgoIso(1));
  if (used >= limit) {
    return withCookies(apiError(429, "rate_limited", "Too many contact messages this hour. Try again later."), guest.setCookie);
  }
  let email = "";
  let message = "";
  let topic = "support";
  try {
    const body = (await request.json()) as Record<string, unknown>;
    email = String(body.email || "").trim();
    message = String(body.message || "").trim();
    if (body.topic === "complaint" || body.topic === "waitlist" || body.topic === "support") topic = body.topic;
  } catch {
    return withCookies(apiError(400, "invalid_input", "The contact form could not be read."), guest.setCookie);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || message.length < 2) {
    return withCookies(apiError(400, "invalid_input", "Enter a reachable email and a short message."), guest.setCookie);
  }
  if (message.length > 4000) {
    return withCookies(apiError(400, "invalid_input", "Please shorten your message."), guest.setCookie);
  }
  await recordRate(env, ip, guest.subjectId, "contact", now);
  await env.DB.prepare(
    `INSERT INTO contacts (id, email, message, topic, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(crypto.randomUUID(), email, message, topic, ip, now)
    .run();
  return withCookies(json({ ok: true, received: true, mailboxes_pending: true }), guest.setCookie);
}

// Satisfy unused import in typecheck if tree-shaken oddly
void isPng;


async function paymentsCheckout(request: Request, env: Env): Promise<Response> {
  const guest = await resolveSubject(env, request);
  if (guest.subjectType !== "user") {
    return apiError(401, "auth_required", "Sign in with Google to buy Emeralds.");
  }
  if (!previewTestCheckoutOpen(env)) {
    return apiError(403, "payments_closed", "Purchases are not open on this site.");
  }
  let skuRaw: unknown = null;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    skuRaw = body.sku_code ?? body.sku;
  } catch {
    return apiError(400, "invalid_input", "The checkout request could not be read.");
  }
  const sku = parseEmeraldSku(skuRaw);
  if (!sku) {
    return apiError(400, "invalid_input", "Choose a valid Emerald pack.");
  }
  const site = (env.SITE_URL || "").trim();
  // Preview has empty SITE_URL — use the request origin.
  const origin = site || new URL(request.url).origin;
  const successUrl = `${origin}/pricing?checkout=success`;
  const result = await createEmeraldCheckoutSession(env, {
    userId: guest.subjectId,
    buyerEmail: guest.email || null,
    sku,
    successUrl,
  });
  if (!result.ok) {
    return apiError(result.status, result.code, result.message);
  }
  return json({
    ok: true,
    checkout_url: result.checkoutUrl,
    session_id: result.sessionId,
    order_id: result.orderId,
    sku: result.sku,
    expires_at: result.expiresAt,
  });
}

async function paymentsWaffoWebhook(request: Request, env: Env): Promise<Response> {
  const raw = await request.text();
  const sig = request.headers.get("X-Waffo-Signature");
  const result = await handleWaffoWebhook(env, raw, sig);
  return new Response(result.body, { status: result.status });
}
