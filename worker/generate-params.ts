import { decodeImage, encodePng, type RgbaImage } from "./image-codec";
import { sniffImage } from "./png";
import {
  DEFAULT_IMAGE_BASE_URL,
  GENERATED_PREFIX,
  imageBaseUrl,
  normalizeCompatibleApiKey,
  type ImageUsage,
  type LiveGenerateInput,
  type LiveGenerateResult,
} from "./generate-live";
import type { SkinStyleId } from "../shared/skin-styles";
import { hasOpenAiImage, type Env } from "./types";
import {
  applyRefineDelta,
  buildImagePrompt,
  buildPrompt,
  buildRefinePrompt,
  extractJsonObject,
  hasPixelArt,
  refineSpecColorsFromImage,
  render,
  renderSkinPreviewSheet,
  sanitize,
  textOf,
  type SkinSpec,
} from "../shared/param-skin/index.ts";

export const DEFAULT_PARAM_MODEL = "gpt-6.2-sol";
export const DEFAULT_REFINE_VISION_MODEL = "gpt-6.2-sol";
// Succeeded image-to-params jobs target ~3-12s on GPT with headroom for tail latency.
// 65s covers BOTH fetch() AND full response body reading, leaving 10s inside
// the 75s in-request wait window to render, moderate, or fail/refund cleanly
// without ever hanging until the 240s stale-job sweep.
export const PARAM_REQUEST_TIMEOUT_MS = 65_000;
// AI Refine compares two images (reference + 3-view sheet) via GPT vision.
export const REFINE_REQUEST_TIMEOUT_MS = 65_000;
export const PARAM_RAW_FORMAT = "skingen-param-v1";

export const IMAGE_PARAM_FROM_IMAGE_UNAVAILABLE =
  "Could not turn this photo into a skin. Try another photo, or switch to From text.";

export const IMAGE_PARAM_TIMEOUT_MESSAGE =
  "Converting this photo took too long. Please try again, or try a simpler photo.";

export const PARAM_MODEL_UNAVAILABLE =
  "The bound text model could not design this skin. Presets and random still work.";

export function paramModel(env?: Pick<Env, "IMAGE_PARAM_MODEL"> | Env): string {
  const raw = env && typeof env.IMAGE_PARAM_MODEL === "string" ? env.IMAGE_PARAM_MODEL.trim() : "";
  return raw || DEFAULT_PARAM_MODEL;
}

export function refineVisionModel(env?: Pick<Env, "REFINE_VISION_MODEL" | "IMAGE_PARAM_MODEL"> | Env): string {
  const raw = env && typeof env.REFINE_VISION_MODEL === "string" ? env.REFINE_VISION_MODEL.trim() : "";
  return raw || paramModel(env);
}

export function hasRefineProvider(env: Env): boolean {
  return Boolean(relayKey(env));
}

export function responsesUrl(baseUrl?: string): string {
  const base = (baseUrl || DEFAULT_IMAGE_BASE_URL).trim().replace(/\/+$/, "") || DEFAULT_IMAGE_BASE_URL;
  return `${base}/responses`;
}

export function chatCompletionsUrl(baseUrl?: string): string {
  const base = (baseUrl || DEFAULT_IMAGE_BASE_URL).trim().replace(/\/+$/, "") || DEFAULT_IMAGE_BASE_URL;
  return `${base}/chat/completions`;
}

export function generatedParamRawKey(jobId: string): string {
  return `${GENERATED_PREFIX}${jobId}.json`;
}

export function generatedParamRefinedKey(jobId: string): string {
  return `${GENERATED_PREFIX}${jobId}.refined.json`;
}

export type ParamRawDocument = {
  format: typeof PARAM_RAW_FORMAT;
  spec: SkinSpec;
};

export function encodeParamRaw(spec: SkinSpec): Uint8Array {
  const doc: ParamRawDocument = { format: PARAM_RAW_FORMAT, spec };
  return new TextEncoder().encode(JSON.stringify(doc));
}

export function parseParamRaw(bytes: Uint8Array): SkinSpec | null {
  const text = new TextDecoder().decode(bytes).trim();
  if (!text.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const rec = parsed as Record<string, unknown>;
    if (rec.format === PARAM_RAW_FORMAT && rec.spec) return sanitize(rec.spec);
    if (rec.slim !== undefined || rec.top || rec.skin || rec.hair) return sanitize(parsed);
    if (rec.spec) return sanitize(rec.spec);
    return null;
  } catch {
    return null;
  }
}

export function looksLikeParamRaw(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 64);
  let i = 0;
  while (i < n && (bytes[i] === 0x20 || bytes[i] === 0x0a || bytes[i] === 0x0d || bytes[i] === 0x09)) i++;
  return i < n && bytes[i] === 0x7b;
}

export function assembleSkinPng(spec: SkinSpec): { png: Uint8Array; image: RgbaImage; rep: ReturnType<typeof render>["rep"] } {
  const { pixels, rep } = render(spec, false);
  if (rep.baseHole || rep.stray || rep.partial) throw new Error("Invalid skin texture coverage");
  const image: RgbaImage = { width: 64, height: 64, data: new Uint8Array(pixels) };
  return { png: encodePng(image), image, rep };
}

function relayKey(env: Env): string {
  const primary = typeof env.OPENAI_API_KEY === "string" ? env.OPENAI_API_KEY : "";
  const alias = typeof env.IMAGE_GEN_API_KEY === "string" ? env.IMAGE_GEN_API_KEY : "";
  return normalizeCompatibleApiKey(primary || alias || "");
}

function extractUsage(body: unknown): ImageUsage | undefined {
  if (!body || typeof body !== "object") return undefined;
  const usage = (body as { usage?: unknown }).usage;
  if (!usage || typeof usage !== "object") return undefined;
  const u = usage as Record<string, unknown>;
  const out: ImageUsage = {};
  if (typeof u.input_tokens === "number") out.input_tokens = u.input_tokens;
  else if (typeof u.prompt_tokens === "number") out.input_tokens = u.prompt_tokens;
  if (typeof u.output_tokens === "number") out.output_tokens = u.output_tokens;
  else if (typeof u.completion_tokens === "number") out.output_tokens = u.completion_tokens;
  if (typeof u.total_tokens === "number") out.total_tokens = u.total_tokens;
  return Object.keys(out).length ? out : undefined;
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(s);
}

export const RELAY_ENDPOINT_FORM = "POST /chat/completions";
/** Left in place for the unused zapi Responses rollback path only. Live image-to-params uses RELAY_ENDPOINT_FORM. */
export const RELAY_RESPONSES_ENDPOINT_FORM = "POST /responses";

/** Source constant kept for the unused image-to-params Responses path. Live text-gen must not send this header. */
export const RELAY_ACTOR_HEADER_NAME = "x-openai-actor-authorization";
export const RELAY_ACTOR_HEADER_VALUE = "local-image-extension";

export type RelayOutcome = "ok" | "http_error" | "timeout" | "network" | "empty" | "unparseable";

export type RelayDiagnostics = {
  http_status: number | null;
  model: string;
  endpoint: string;
  outcome: RelayOutcome;
  error_type?: string | null;
  error_code?: string | null;
  error_summary?: string | null;
};

const RELAY_SUMMARY_MAX = 180;

/** Strip secrets and cap length. Never a raw relay body. */
export function sanitizeRelayErrorText(value: unknown): string | null {
  if (value == null) return null;
  let t = typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : "";
  if (!t) return null;
  t = t.replace(/Bearer\s+\S+/gi, "[omitted]");
  t = t.replace(/\bsk-[A-Za-z0-9_\-]{8,}\b/g, "[omitted]");
  t = t.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[omitted]");
  t = t.replace(/subject_id["']?\s*[:=]\s*["']?[^"'\s,}]+/gi, "subject_id=[omitted]");
  t = t.replace(/authorization["']?\s*[:=]\s*["']?[^"'\s,}]+/gi, "authorization=[omitted]");
  t = t.replace(/api[_-]?key["']?\s*[:=]\s*["']?[^"'\s,}]+/gi, "api_key=[omitted]");
  t = t.replace(/[A-Fa-f0-9]{32,}/g, (m) => (m.length >= 32 ? "[omitted]" : m));
  t = t.replace(/\s+/g, " ").trim();
  if (!t) return null;
  if (t.length > RELAY_SUMMARY_MAX) t = t.slice(0, RELAY_SUMMARY_MAX);
  return t;
}

export function classifyRelayErrorBody(rawText: string | null | undefined, status?: number): {
  error_type: string | null;
  error_code: string | null;
  error_summary: string | null;
  mentions_actor_header: boolean;
  mentions_model_unavailable: boolean;
} {
  const empty = {
    error_type: null as string | null,
    error_code: null as string | null,
    error_summary: status ? `HTTP ${status}` : null,
    mentions_actor_header: false,
    mentions_model_unavailable: false,
  };
  const text = String(rawText || "");
  if (!text.trim()) return empty;
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { ...empty, error_summary: sanitizeRelayErrorText(text) || empty.error_summary };
  }
  const rec = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  const err = rec && rec.error !== undefined ? rec.error : rec;
  let error_type: string | null = null;
  let error_code: string | null = null;
  let summary: string | null = empty.error_summary;
  if (typeof err === "string") {
    summary = sanitizeRelayErrorText(err) || summary;
  } else if (err && typeof err === "object") {
    const e = err as Record<string, unknown>;
    error_type = sanitizeRelayErrorText(typeof e.type === "string" ? e.type : null);
    error_code = sanitizeRelayErrorText(typeof e.code === "string" ? e.code : typeof e.error_code === "string" ? e.error_code : null);
    const msg = e.message ?? e.msg ?? (typeof e.error === "string" ? e.error : null);
    summary = sanitizeRelayErrorText(msg) || summary;
  }
  const blob = `${error_type || ""} ${error_code || ""} ${summary || ""}`.toLowerCase();
  return {
    error_type,
    error_code,
    error_summary: summary,
    mentions_actor_header: /actor[-_ ]authorization|x-openai-actor|actor header/.test(blob),
    mentions_model_unavailable: /model[_ ]?(not[_ ]found|unavailable)|unknown model|does not exist|no such model/.test(blob),
  };
}

export class ParamRelayError extends Error {
  status?: number;
  model: string;
  endpoint: string;
  outcome: RelayOutcome;
  error_type?: string | null;
  error_code?: string | null;
  error_summary?: string | null;
  constructor(
    message: string,
    opts: {
      status?: number;
      model: string;
      endpoint: string;
      outcome: RelayOutcome;
      error_type?: string | null;
      error_code?: string | null;
      error_summary?: string | null;
    },
  ) {
    super(message);
    this.name = "ParamRelayError";
    this.status = opts.status;
    this.model = opts.model;
    this.endpoint = opts.endpoint;
    this.outcome = opts.outcome;
    this.error_type = opts.error_type ?? null;
    this.error_code = opts.error_code ?? null;
    this.error_summary = opts.error_summary ?? null;
  }
}

export function relayDiagnosticsFromError(err: unknown, fallbackModel?: string): RelayDiagnostics | null {
  if (err instanceof ParamRelayError) {
    return {
      http_status: typeof err.status === "number" ? err.status : null,
      model: err.model,
      endpoint: err.endpoint || RELAY_ENDPOINT_FORM,
      outcome: err.outcome,
      error_type: err.error_type ?? null,
      error_code: err.error_code ?? null,
      error_summary: err.error_summary ?? null,
    };
  }
  return fallbackModel
    ? { http_status: null, model: fallbackModel, endpoint: RELAY_ENDPOINT_FORM, outcome: "network" }
    : null;
}

export async function persistRelayDiagnostics(
  env: Pick<Env, "DB">,
  jobId: string,
  diag: {
    http_status: number | null;
    model: string;
    endpoint: string;
    outcome: string;
    error_type?: string | null;
    error_code?: string | null;
    error_summary?: string | null;
  } | null | undefined,
): Promise<void> {
  if (!env.DB || !jobId || !diag) return;
  const allowed: RelayOutcome[] = ["ok", "http_error", "timeout", "network", "empty", "unparseable"];
  const outcome: RelayOutcome = allowed.includes(diag.outcome as RelayOutcome) ? (diag.outcome as RelayOutcome) : "network";
  const errorType = sanitizeRelayErrorText(diag.error_type ?? null);
  const errorCode = sanitizeRelayErrorText(diag.error_code ?? null);
  const errorSummary = sanitizeRelayErrorText(diag.error_summary ?? null);
  try {
    await env.DB.prepare(
      `UPDATE jobs
          SET relay_http_status = ?, relay_model = ?, relay_endpoint = ?, relay_outcome = ?,
              relay_error_type = ?, relay_error_code = ?, relay_error_summary = ?
        WHERE job_id = ? AND job_type = 'generate'`,
    )
      .bind(diag.http_status, diag.model, diag.endpoint, outcome, errorType, errorCode, errorSummary, jobId)
      .run();
  } catch (persistErr) {
    const detail = persistErr instanceof Error ? persistErr.message : "error";
    if (/secret|api[_-]?key|bearer|token|password|authorization/i.test(detail)) {
      console.error("relay diagnostics persist failed");
    } else {
      console.error("relay diagnostics persist failed", detail);
    }
  }
}

/**
 * Fetch and read the full response text under a single end-to-end deadline.
 * Never clears the timer after headers arrive: stalled chunked/body reads
 * also abort cleanly at timeoutMs instead of hanging the isolate.
 */
async function fetchTextWithDeadline(
  url: string,
  init: Omit<RequestInit, "signal">,
  timeoutMs: number,
): Promise<{ res: Response; rawText: string }> {
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
      const err = new Error("Request timed out");
      err.name = "AbortError";
      reject(err);
    }, timeoutMs);
  });
  try {
    const res = await Promise.race([
      fetch(url, { ...init, signal: ctrl.signal }),
      timeoutPromise,
    ]);
    const rawText = await Promise.race([res.text(), timeoutPromise]);
    return { res, rawText };
  } catch (err) {
    if (timedOut) {
      const timeoutErr = new Error("Request timed out");
      timeoutErr.name = "AbortError";
      throw timeoutErr;
    }
    throw err;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function postResponses(
  env: Env,
  input: unknown,
  opts?: { timeoutMs?: number },
): Promise<{ text: string; model_id: string; usage?: ImageUsage }> {
  const key = relayKey(env);
  if (!key) throw new Error("model_unavailable");
  const model = paramModel(env);
  const endpoint = responsesUrl(imageBaseUrl(env));
  const endpointForm = RELAY_RESPONSES_ENDPOINT_FORM;
  const timeoutMs = opts?.timeoutMs ?? PARAM_REQUEST_TIMEOUT_MS;
  let res: Response;
  let rawText: string;
  try {
    ({ res, rawText } = await fetchTextWithDeadline(
      endpoint,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
          [RELAY_ACTOR_HEADER_NAME]: RELAY_ACTOR_HEADER_VALUE,
        },
        body: JSON.stringify({ model, input, store: false }),
      },
      timeoutMs,
    ));
  } catch (err) {
    const aborted =
      (err instanceof Error && (err.name === "AbortError" || /aborted|timed out|timeout/i.test(err.message))) ||
      (typeof err === "object" && err !== null && (err as { name?: string }).name === "AbortError");
    throw new ParamRelayError(PARAM_MODEL_UNAVAILABLE, {
      model,
      endpoint: endpointForm,
      outcome: aborted ? "timeout" : "network",
    });
  }
  let body: unknown = {};
  let parsed = false;
  try {
    body = rawText ? JSON.parse(rawText) : {};
    parsed = Boolean(rawText);
  } catch {
    body = {};
  }
  if (!res.ok) {
    const classified = classifyRelayErrorBody(rawText, res.status);
    throw new ParamRelayError(PARAM_MODEL_UNAVAILABLE, {
      status: res.status,
      model,
      endpoint: endpointForm,
      outcome: "http_error",
      error_type: classified.error_type,
      error_code: classified.error_code,
      error_summary: classified.error_summary,
    });
  }
  const text = textOf(body);
  if (!text.trim()) {
    throw new ParamRelayError(PARAM_MODEL_UNAVAILABLE, {
      status: res.status,
      model,
      endpoint: endpointForm,
      outcome: parsed || !rawText.trim() ? "empty" : "unparseable",
    });
  }
  const usedModel = typeof (body as { model?: unknown }).model === "string" ? String((body as { model: string }).model) : model;
  return { text, model_id: usedModel, usage: extractUsage(body) };
}

export type ChatContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: "low" | "high" | "original" | "auto" } };

/** Text string (text-to-params) or multimodal parts (image-to-params). */
export type ChatUserContent = string | ChatContentPart[];

async function postChatCompletions(
  env: Env,
  content: ChatUserContent,
  opts?: { model?: string; timeoutMs?: number; reasoningEffort?: "none" | "low" | "medium" | "high" },
): Promise<{ text: string; model_id: string; usage?: ImageUsage }> {
  const key = relayKey(env);
  if (!key) throw new Error("model_unavailable");
  const model = (opts?.model || paramModel(env)).trim() || paramModel(env);
  const endpoint = chatCompletionsUrl(imageBaseUrl(env));
  const timeoutMs = opts?.timeoutMs ?? PARAM_REQUEST_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;

  const sendOnce = async (includeReasoningEffort: boolean) => {
    const remainingMs = Math.max(1, deadline - Date.now());
    const payload: Record<string, unknown> = {
      model,
      temperature: 0,
      messages: [{ role: "user", content }],
    };
    if (includeReasoningEffort && opts?.reasoningEffort) {
      payload.reasoning_effort = opts.reasoningEffort;
    }
    let res: Response;
    let rawText: string;
    try {
      ({ res, rawText } = await fetchTextWithDeadline(
        endpoint,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${key}`,
            "content-type": "application/json",
          },
          body: JSON.stringify(payload),
        },
        remainingMs,
      ));
    } catch (err) {
      const aborted =
        (err instanceof Error && (err.name === "AbortError" || /aborted|timed out|timeout/i.test(err.message))) ||
        (typeof err === "object" && err !== null && (err as { name?: string }).name === "AbortError");
      throw new ParamRelayError(PARAM_MODEL_UNAVAILABLE, {
        model,
        endpoint: RELAY_ENDPOINT_FORM,
        outcome: aborted ? "timeout" : "network",
      });
    }
    return { res, rawText };
  };

  let { res, rawText } = await sendOnce(Boolean(opts?.reasoningEffort));
  // Fail-safe 1: if an upstream gateway rejects reasoning_effort with HTTP 400, retry once without it.
  if (!res.ok && res.status === 400 && opts?.reasoningEffort && /reasoning_effort|unknown|unrecognized|extra_forbidden/i.test(rawText)) {
    ({ res, rawText } = await sendOnce(false));
  }

  const parseBody = (raw: string) => {
    let parsedBody: unknown = {};
    let okParse = false;
    try {
      parsedBody = raw ? JSON.parse(raw) : {};
      okParse = Boolean(raw);
    } catch {
      parsedBody = {};
    }
    return { parsedBody, okParse };
  };

  let { parsedBody: body, okParse: parsed } = parseBody(rawText);
  // Fail-safe 2: if upstream occasionally returns a fast HTTP 200 with empty content (transient hiccup
  // or premature low-effort stop), retry once without reasoning_effort within the remaining deadline budget.
  if (res.ok && !textOf(body).trim() && deadline - Date.now() >= 15_000) {
    ({ res, rawText } = await sendOnce(false));
    ({ parsedBody: body, okParse: parsed } = parseBody(rawText));
  }
  if (!res.ok) {
    const classified = classifyRelayErrorBody(rawText, res.status);
    throw new ParamRelayError(PARAM_MODEL_UNAVAILABLE, {
      status: res.status,
      model,
      endpoint: RELAY_ENDPOINT_FORM,
      outcome: "http_error",
      error_type: classified.error_type,
      error_code: classified.error_code,
      error_summary: classified.error_summary,
    });
  }
  const text = textOf(body);
  if (!text.trim()) {
    throw new ParamRelayError(PARAM_MODEL_UNAVAILABLE, {
      status: res.status,
      model,
      endpoint: RELAY_ENDPOINT_FORM,
      outcome: parsed || !rawText.trim() ? "empty" : "unparseable",
    });
  }
  const usedModel = typeof (body as { model?: unknown }).model === "string" ? String((body as { model: string }).model) : model;
  return { text, model_id: usedModel, usage: extractUsage(body) };
}

// Do not charge for a generic default outfit when the model returned unrelated JSON.
function readDesign(text: string) {
  let data: unknown;
  try {
    data = extractJsonObject(text);
  } catch (error) {
    // Recover only an independently valid base object before the optional final field.
    const start = text.indexOf("{");
    const detail = text.search(/,\s*"design"\s*:/);
    if (start < 0 || detail <= start) throw error;
    data = JSON.parse(text.slice(start, detail) + "}");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Missing design");
  const raw = data as Record<string, unknown>;
  if (hasPixelArt(sanitize(raw))) return raw;
  for (const field of ["top", "bottom"]) {
    const garment = raw[field] as { color?: unknown } | undefined;
    if (typeof garment?.color !== "string" || !/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(garment.color)) {
      throw new Error("Incomplete garment palette");
    }
  }
  return raw;
}

export async function designSpecFromPrompt(
  env: Env,
  prompt: string,
  style?: SkinStyleId,
  opts?: { timeoutMs?: number },
): Promise<{ spec: SkinSpec; model_id: string; usage?: ImageUsage }> {
  const ran = await postChatCompletions(env, buildPrompt(prompt, style), {
    model: paramModel(env),
    timeoutMs: opts?.timeoutMs,
    reasoningEffort: "low",
  });
  try {
    const spec = sanitize(readDesign(ran.text));
    return { spec, model_id: ran.model_id, usage: ran.usage };
  } catch {
    throw new ParamRelayError(PARAM_MODEL_UNAVAILABLE, {
      status: 200,
      model: ran.model_id,
      endpoint: RELAY_ENDPOINT_FORM,
      outcome: "unparseable",
    });
  }
}

export async function designSpecFromImage(
  env: Env,
  prompt: string,
  image: Uint8Array,
  style?: SkinStyleId,
  opts?: { timeoutMs?: number },
): Promise<{ spec: SkinSpec; model_id: string; usage?: ImageUsage }> {
  const kind = sniffImage(image);
  if (kind === "unknown") {
    throw new Error("Choose a PNG, JPEG, or WebP image up to 8 MB.");
  }
  const mime = kind === "jpeg" ? "image/jpeg" : kind === "webp" ? "image/webp" : "image/png";
  const dataUrl = `data:${mime};base64,${toBase64(image)}`;
  const content: ChatContentPart[] = [
    { type: "text", text: buildImagePrompt(prompt || "", style) },
    { type: "image_url", image_url: { url: dataUrl } },
  ];
  const visionModel = paramModel(env);
  try {
    const ran = await postChatCompletions(env, content, {
      model: visionModel,
      timeoutMs: opts?.timeoutMs,
      reasoningEffort: "low",
    });
    try {
      const parsed = readDesign(ran.text);
      // Older vision responses may omit optional accessory data.
      let spec = sanitize(parsed && typeof parsed === "object" ? { photo: {}, ...parsed } : parsed);
      if (!hasPixelArt(spec) && spec.top.style === "armor") {
        try {
          const rgba = decodeImage(image);
          spec = refineSpecColorsFromImage(spec, rgba);
        } catch {
          // Color refine is best-effort; keep sanitized vision params if decode fails.
        }
      }
      return { spec, model_id: ran.model_id, usage: ran.usage };
    } catch {
      throw new ParamRelayError(IMAGE_PARAM_FROM_IMAGE_UNAVAILABLE, {
        status: 200,
        model: ran.model_id,
        endpoint: RELAY_ENDPOINT_FORM,
        outcome: "unparseable",
      });
    }
  } catch (err) {
    if (err instanceof ParamRelayError) {
      const message =
        err.outcome === "timeout" ? IMAGE_PARAM_TIMEOUT_MESSAGE : IMAGE_PARAM_FROM_IMAGE_UNAVAILABLE;
      throw new ParamRelayError(message, {
        status: err.status,
        model: err.model,
        endpoint: err.endpoint || RELAY_ENDPOINT_FORM,
        outcome: err.outcome,
      });
    }
    throw err;
  }
}

export async function persistGeneratedParamSpec(
  bucket: R2Bucket | undefined,
  jobId: string,
  spec: SkinSpec,
): Promise<void> {
  if (!bucket || !jobId) return;
  try {
    await bucket.put(generatedParamRawKey(jobId), encodeParamRaw(spec), {
      httpMetadata: { contentType: "application/json" },
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : "error";
    if (/secret|api[_-]?key|bearer|token|password|authorization/i.test(detail)) {
      console.error("generated param persist failed");
    } else {
      console.error("generated param persist failed", detail);
    }
  }
}

export async function generateParamSkin(env: Env, input: LiveGenerateInput): Promise<LiveGenerateResult> {
  if (input.spec == null) {
    // Text and image param paths both use OPENAI_API_KEY + IMAGE_BASE_URL /chat/completions.
    if (!hasOpenAiImage(env)) throw new Error("model_unavailable");
  }
  let spec: SkinSpec;
  let modelId = "param-assembler";
  let usage: ImageUsage | undefined;

  if (input.spec != null) {
    spec = sanitize(input.spec);
  } else if (input.source === "image") {
    if (!input.upload) throw new Error("Choose a supported image before you generate.");
    await input.onProgress?.("analyzing");
    const ran = await designSpecFromImage(env, input.prompt || "", input.upload, input.style, { timeoutMs: input.timeoutMs });
    spec = ran.spec;
    modelId = ran.model_id;
    usage = ran.usage;
  } else {
    if (!input.prompt.trim()) {
      throw new Error("Describe a character you have the right to request, or choose a file.");
    }
    await input.onProgress?.("analyzing");
    const ran = await designSpecFromPrompt(env, input.prompt, input.style, { timeoutMs: input.timeoutMs });
    spec = ran.spec;
    modelId = ran.model_id;
    usage = ran.usage;
  }

  // Keep the saved spec and the assembled arm UVs on the requested model.
  if (input.spec == null) spec.slim = input.model === "slim";

  await input.onProgress?.("rendering");
  if (input.jobId) {
    await persistGeneratedParamSpec(env.BUCKET, input.jobId, spec);
    if (input.afterRawPersisted) await input.afterRawPersisted();
  }

  const assembled = assembleSkinPng(spec);
  let outPng = assembled.png;
  let uvScore = assembled.rep.baseHole === 0 && assembled.rep.stray === 0 ? 1 : 0;

  // For themed outfit styles (halloween/christmas/movie/dungeons), composite the EXACT bundled
  // showcase outfit onto the user's generated face/hair/skin so the output matches the preview!
  if (input.style && input.style !== "classic" && input.styleOutfitPng) {
    try {
      const { decodePng, encodePng } = await import("./image-codec");
      const { applyStyleOutfitOverlay } = await import("../shared/param-skin/style-outfit");
      const { enforceSheet, mask, parts } = await import("../shared/param-skin/index.ts");
      const userImg = decodePng(outPng);
      const styleImg = decodePng(input.styleOutfitPng);
      if (userImg.width === 64 && userImg.height === 64 && styleImg.width === 64 && styleImg.height === 64) {
        const composited = applyStyleOutfitOverlay(
          new Uint8ClampedArray(userImg.data),
          styleImg.data,
          input.style,
          spec.slim,
          spec.skin,
        );
        const dstP = parts(spec.slim);
        const rep = enforceSheet(composited, dstP, mask(dstP), spec.skin);
        outPng = encodePng({ width: 64, height: 64, data: new Uint8Array(composited.buffer, composited.byteOffset, composited.byteLength) });
        uvScore = rep.baseHole === 0 && rep.stray === 0 ? 1 : 0;
      }
    } catch {
      // Keep the pure parametric output if style asset decoding fails.
    }
  }

  return {
    png: outPng,
    method: "param",
    model_id: modelId,
    uv_score: uvScore,
    usage,
    skin_model: spec.slim ? "slim" : "classic",
    relay: input.spec != null
      ? undefined
      : {
          http_status: 200,
          model: modelId,
          endpoint: RELAY_ENDPOINT_FORM,
          outcome: "ok",
        },
  };
}

export type RefineProgressStage = "preparing" | "comparing" | "rendering" | "reviewing";

export type RefineSkinInput = {
  currentSpec: SkinSpec;
  currentPng?: Uint8Array | null;
  referenceImage?: Uint8Array | null;
  originalPrompt?: string;
  instruction?: string;
  timeoutMs?: number;
  onProgress?: (stage: RefineProgressStage) => void;
};

export type RefineSkinResult = {
  spec: SkinSpec;
  png: Uint8Array;
  summary: string;
  changed: boolean;
  model_id: string;
  usage?: ImageUsage;
};

async function postCompatibleRefineVision(
  env: Env,
  content: ChatContentPart[],
  model: string,
  timeoutMs: number,
): Promise<{ text: string; model_id: string; usage?: ImageUsage }> {
  const key = relayKey(env);
  if (!key) throw new Error("model_unavailable");
  const base = imageBaseUrl(env);
  const deadline = Date.now() + timeoutMs;

  const sendChat = async (includeEffort: boolean) => {
    const remainingMs = Math.max(1, deadline - Date.now());
    const payload: Record<string, unknown> = {
      model,
      temperature: 0,
      messages: [{ role: "user", content }],
    };
    if (includeEffort) payload.reasoning_effort = "low";
    try {
      return await fetchTextWithDeadline(
        chatCompletionsUrl(base),
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${key}`,
            "content-type": "application/json",
          },
          body: JSON.stringify(payload),
        },
        remainingMs,
      );
    } catch (err) {
      const aborted =
        (err instanceof Error && (err.name === "AbortError" || /aborted|timed out|timeout/i.test(err.message))) ||
        (typeof err === "object" && err !== null && (err as { name?: string }).name === "AbortError");
      throw new ParamRelayError(PARAM_MODEL_UNAVAILABLE, {
        model,
        endpoint: RELAY_ENDPOINT_FORM,
        outcome: aborted ? "timeout" : "network",
      });
    }
  };

  let { res, rawText } = await sendChat(true);
  if (!res.ok && res.status === 400 && /reasoning_effort|unknown|unrecognized|extra_forbidden/i.test(rawText)) {
    ({ res, rawText } = await sendChat(false));
  }

  // Some compatible gateways serve newer gpt-* vision models via /responses instead of /chat/completions.
  if (
    !res.ok &&
    (res.status === 404 || res.status === 405 || (res.status === 400 && /\/responses|responses api|not supported/i.test(rawText)))
  ) {
    const remainingMs = Math.max(1, deadline - Date.now());
    const responseInput = [
      {
        role: "user",
        content: content.map((part) =>
          part.type === "text"
            ? { type: "input_text", text: part.text }
            : { type: "input_image", image_url: part.image_url.url },
        ),
      },
    ];
    let rRes: Response;
    let rText: string;
    try {
      ({ res: rRes, rawText: rText } = await fetchTextWithDeadline(
        responsesUrl(base),
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${key}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ model, input: responseInput, reasoning: { effort: "low" }, store: false }),
        },
        remainingMs,
      ));
    } catch (err) {
      const aborted =
        (err instanceof Error && (err.name === "AbortError" || /aborted|timed out|timeout/i.test(err.message))) ||
        (typeof err === "object" && err !== null && (err as { name?: string }).name === "AbortError");
      throw new ParamRelayError(PARAM_MODEL_UNAVAILABLE, {
        model,
        endpoint: RELAY_RESPONSES_ENDPOINT_FORM,
        outcome: aborted ? "timeout" : "network",
      });
    }
    res = rRes;
    rawText = rText;
  }

  let body: unknown = {};
  let parsed = false;
  try {
    body = rawText ? JSON.parse(rawText) : {};
    parsed = Boolean(rawText);
  } catch {
    body = {};
  }
  if (!res.ok) {
    const classified = classifyRelayErrorBody(rawText, res.status);
    throw new ParamRelayError(PARAM_MODEL_UNAVAILABLE, {
      status: res.status,
      model,
      endpoint: RELAY_ENDPOINT_FORM,
      outcome: "http_error",
      error_type: classified.error_type,
      error_code: classified.error_code,
      error_summary: classified.error_summary,
    });
  }
  const text = textOf(body);
  if (!text.trim()) {
    throw new ParamRelayError(PARAM_MODEL_UNAVAILABLE, {
      status: res.status,
      model,
      endpoint: RELAY_ENDPOINT_FORM,
      outcome: parsed || !rawText.trim() ? "empty" : "unparseable",
    });
  }
  const usedModel = typeof (body as { model?: unknown }).model === "string" ? String((body as { model: string }).model) : model;
  return { text, model_id: usedModel, usage: extractUsage(body) };
}

/**
 * Second-pass visual-critique refine: renders the current 64x64 skin as a crisp
 * Front+Side+Back preview sheet, sends it alongside the original reference image (if any)
 * and optional user tweak instruction to the GPT vision model (REFINE_VISION_MODEL / IMAGE_PARAM_MODEL
 * on IMAGE_BASE_URL), and applies an incremental spec + V2 design delta without clobbering
 * untouched details.
 */
export async function refineParamSkin(env: Env, input: RefineSkinInput): Promise<RefineSkinResult> {
  if (!hasRefineProvider(env)) throw new Error("model_unavailable");
  const baseSpec = sanitize(input.currentSpec);
  baseSpec.slim = input.currentSpec.slim;

  let currentRgba: Uint8ClampedArray;
  if (input.currentPng) {
    try {
      const dec = decodeImage(input.currentPng);
      if (dec.width === 64 && dec.height === 64) {
        currentRgba = new Uint8ClampedArray(dec.data);
      } else {
        currentRgba = render(baseSpec, false).pixels;
      }
    } catch {
      currentRgba = render(baseSpec, false).pixels;
    }
  } else {
    currentRgba = render(baseSpec, false).pixels;
  }

  const previewSheet = renderSkinPreviewSheet(currentRgba, baseSpec.slim);
  const previewPng = encodePng({
    width: previewSheet.width,
    height: previewSheet.height,
    data: previewSheet.data,
  });
  const previewDataUrl = `data:image/png;base64,${toBase64(previewPng)}`;

  const partsContent: ChatContentPart[] = [];
  let hasReferenceImage = false;
  let refDataUrl: string | null = null;
  if (input.referenceImage && input.referenceImage.byteLength > 0) {
    const kind = sniffImage(input.referenceImage);
    if (kind !== "unknown") {
      const mime = kind === "jpeg" ? "image/jpeg" : kind === "webp" ? "image/webp" : "image/png";
      refDataUrl = `data:${mime};base64,${toBase64(input.referenceImage)}`;
      hasReferenceImage = true;
    }
  }

  partsContent.push({
    type: "text",
    text: buildRefinePrompt(baseSpec, {
      instruction: input.instruction,
      hasReferenceImage,
      originalPrompt: input.originalPrompt,
    }),
  });
  if (refDataUrl) {
    partsContent.push({ type: "image_url", image_url: { url: refDataUrl } });
  }
  partsContent.push({ type: "image_url", image_url: { url: previewDataUrl } });

  const model = refineVisionModel(env);
  const totalTimeout = input.timeoutMs ?? REFINE_REQUEST_TIMEOUT_MS;
  input.onProgress?.("comparing");

  const ran = await postCompatibleRefineVision(env, partsContent, model, totalTimeout);
  let rawDelta: unknown;
  try {
    rawDelta = extractJsonObject(ran.text);
  } catch {
    throw new ParamRelayError("Could not refine this skin right now. Please try again.", {
      status: 200,
      model: ran.model_id,
      endpoint: RELAY_ENDPOINT_FORM,
      outcome: "unparseable",
    });
  }

  input.onProgress?.("rendering");
  const applied = applyRefineDelta(baseSpec, rawDelta, {
    autoMode: !String(input.instruction || "").trim(),
  });
  const assembled = assembleSkinPng(applied.spec);
  return {
    spec: applied.spec,
    png: assembled.png,
    summary: applied.summary,
    changed: applied.changed,
    model_id: ran.model_id,
    usage: ran.usage,
  };
}
