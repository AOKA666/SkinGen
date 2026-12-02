import { encodePng, type RgbaImage } from "./image-codec";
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
import { hasOpenAiImage, type Env } from "./types";
import {
  IMAGE_PARAM_PROMPT,
  buildPrompt,
  extractJsonObject,
  render,
  sanitize,
  textOf,
  type SkinSpec,
} from "../shared/param-skin/index.ts";

export const DEFAULT_PARAM_MODEL = "gpt-6.1-sol";
export const PARAM_REQUEST_TIMEOUT_MS = 90_000;
export const PARAM_RAW_FORMAT = "skingen-param-v1";

export const IMAGE_PARAM_FROM_IMAGE_UNAVAILABLE =
  "This preview cannot yet turn a photo into a parameter skin on the bound relay. Use a text description, a preset, or edit the JSON.";

export const PARAM_MODEL_UNAVAILABLE =
  "The bound text model could not design this skin. Presets, random, and JSON edit still work.";

export function paramModel(env?: Pick<Env, "IMAGE_PARAM_MODEL"> | Env): string {
  const raw = env && typeof env.IMAGE_PARAM_MODEL === "string" ? env.IMAGE_PARAM_MODEL.trim() : "";
  return raw || DEFAULT_PARAM_MODEL;
}

export function responsesUrl(baseUrl?: string): string {
  const base = (baseUrl || DEFAULT_IMAGE_BASE_URL).trim().replace(/\/+$/, "") || DEFAULT_IMAGE_BASE_URL;
  return `${base}/responses`;
}

export function generatedParamRawKey(jobId: string): string {
  return `${GENERATED_PREFIX}${jobId}.json`;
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
  if (typeof u.output_tokens === "number") out.output_tokens = u.output_tokens;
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

export const RELAY_ENDPOINT_FORM = "POST /responses";

export type RelayOutcome = "ok" | "http_error" | "timeout" | "network" | "empty" | "unparseable";

export type RelayDiagnostics = {
  http_status: number | null;
  model: string;
  endpoint: string;
  outcome: RelayOutcome;
};

export class ParamRelayError extends Error {
  status?: number;
  model: string;
  endpoint: string;
  outcome: RelayOutcome;
  constructor(message: string, opts: { status?: number; model: string; endpoint: string; outcome: RelayOutcome }) {
    super(message);
    this.name = "ParamRelayError";
    this.status = opts.status;
    this.model = opts.model;
    this.endpoint = opts.endpoint;
    this.outcome = opts.outcome;
  }
}

export function relayDiagnosticsFromError(err: unknown, fallbackModel?: string): RelayDiagnostics | null {
  if (err instanceof ParamRelayError) {
    return {
      http_status: typeof err.status === "number" ? err.status : null,
      model: err.model,
      endpoint: err.endpoint || RELAY_ENDPOINT_FORM,
      outcome: err.outcome,
    };
  }
  return fallbackModel
    ? { http_status: null, model: fallbackModel, endpoint: RELAY_ENDPOINT_FORM, outcome: "network" }
    : null;
}

export async function persistRelayDiagnostics(
  env: Pick<Env, "DB">,
  jobId: string,
  diag: { http_status: number | null; model: string; endpoint: string; outcome: string } | null | undefined,
): Promise<void> {
  if (!env.DB || !jobId || !diag) return;
  const allowed: RelayOutcome[] = ["ok", "http_error", "timeout", "network", "empty", "unparseable"];
  const outcome: RelayOutcome = allowed.includes(diag.outcome as RelayOutcome) ? (diag.outcome as RelayOutcome) : "network";
  try {
    await env.DB.prepare(
      `UPDATE jobs
          SET relay_http_status = ?, relay_model = ?, relay_endpoint = ?, relay_outcome = ?
        WHERE job_id = ? AND job_type = 'generate'`,
    )
      .bind(diag.http_status, diag.model, diag.endpoint, outcome, jobId)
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

async function postResponses(
  env: Env,
  input: unknown,
): Promise<{ text: string; model_id: string; usage?: ImageUsage }> {
  const key = relayKey(env);
  if (!key) throw new Error("model_unavailable");
  const model = paramModel(env);
  const endpoint = responsesUrl(imageBaseUrl(env));
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PARAM_REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ model, input, store: false }),
      signal: ctrl.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    const aborted =
      (err instanceof Error && (err.name === "AbortError" || /aborted|timed out|timeout/i.test(err.message))) ||
      (typeof err === "object" && err !== null && (err as { name?: string }).name === "AbortError");
    throw new ParamRelayError(PARAM_MODEL_UNAVAILABLE, {
      model,
      endpoint: RELAY_ENDPOINT_FORM,
      outcome: aborted ? "timeout" : "network",
    });
  }
  clearTimeout(timer);
  const rawText = await res.text();
  let body: unknown = {};
  let parsed = false;
  try {
    body = rawText ? JSON.parse(rawText) : {};
    parsed = Boolean(rawText);
  } catch {
    body = {};
  }
  if (!res.ok) {
    throw new ParamRelayError(PARAM_MODEL_UNAVAILABLE, {
      status: res.status,
      model,
      endpoint: RELAY_ENDPOINT_FORM,
      outcome: "http_error",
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

export async function designSpecFromPrompt(env: Env, prompt: string): Promise<{ spec: SkinSpec; model_id: string; usage?: ImageUsage }> {
  const ran = await postResponses(env, buildPrompt(prompt));
  try {
    const spec = sanitize(extractJsonObject(ran.text));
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
): Promise<{ spec: SkinSpec; model_id: string; usage?: ImageUsage }> {
  const kind = sniffImage(image);
  if (kind === "unknown") {
    throw new Error("Choose a PNG, JPEG, or WebP image. The exact format list is pending confirmation.");
  }
  const mime = kind === "jpeg" ? "image/jpeg" : kind === "webp" ? "image/webp" : "image/png";
  const dataUrl = `data:${mime};base64,${toBase64(image)}`;
  const text = [IMAGE_PARAM_PROMPT, prompt.trim() ? `User notes: ${prompt.trim()}` : ""].filter(Boolean).join("\n");
  const input = [
    {
      role: "user",
      content: [
        { type: "input_text", text },
        { type: "input_image", image_url: dataUrl },
      ],
    },
  ];
  try {
    const ran = await postResponses(env, input);
    try {
      const spec = sanitize(extractJsonObject(ran.text));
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
      throw new ParamRelayError(IMAGE_PARAM_FROM_IMAGE_UNAVAILABLE, {
        status: err.status,
        model: err.model,
        endpoint: err.endpoint,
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
  if (!hasOpenAiImage(env) && input.spec == null) throw new Error("model_unavailable");
  let spec: SkinSpec;
  let modelId = "param-assembler";
  let usage: ImageUsage | undefined;

  if (input.spec != null) {
    spec = sanitize(input.spec);
  } else if (input.source === "image") {
    if (!input.upload) throw new Error("Choose a supported image before you generate.");
    const ran = await designSpecFromImage(env, input.prompt || "", input.upload);
    spec = ran.spec;
    modelId = ran.model_id;
    usage = ran.usage;
  } else {
    if (!input.prompt.trim()) {
      throw new Error("Describe a character you have the right to request, or choose a file.");
    }
    const ran = await designSpecFromPrompt(env, input.prompt);
    spec = ran.spec;
    modelId = ran.model_id;
    usage = ran.usage;
  }

  if (input.jobId) {
    await persistGeneratedParamSpec(env.BUCKET, input.jobId, spec);
    if (input.afterRawPersisted) await input.afterRawPersisted();
  }

  const assembled = assembleSkinPng(spec);
  return {
    png: assembled.png,
    method: "param",
    model_id: modelId,
    uv_score: assembled.rep.baseHole === 0 && assembled.rep.stray === 0 ? 1 : 0,
    usage,
    skin_model: spec.slim ? "slim" : "classic",
    relay: input.spec != null
      ? undefined
      : { http_status: 200, model: modelId, endpoint: RELAY_ENDPOINT_FORM, outcome: "ok" },
  };
}
