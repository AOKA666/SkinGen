import type { GenerateSource, SkinModel } from "../contracts/types";
import {
  type RgbaImage,
  decodeImage,
  decodePng,
  encodePng,
  fitInside,
  readWebpSize,
  resizeNearest,
  tryDecodeImage,
} from "./image-codec";
import { fromBase64 } from "./png";
import { imageToSkin, type PackMethod } from "./skin-uv";
import { sniffImage } from "./png";
import { type Env, hasOpenAiImage, hasWorkersAi } from "./types";

/** Current official Cloudflare Workers AI FLUX.2 [klein] image model (docs, 2026-11-25). */
export const WORKERS_AI_IMAGE_MODEL = "@cf/black-forest-labs/flux-2-klein-4b";

/** Stronger official Klein sibling on the same Workers AI binding. Evaluated at repair time; only used if it runs without new billing. */
export const WORKERS_AI_IMAGE_MODEL_9B = "@cf/black-forest-labs/flux-2-klein-9b";

/** Model input images must be smaller than 512×512. Stay safely under that cap. */
const REF_MAX = 448;
const TEMPLATE_SIZE = 256;
const OUT_SIZE = 512;

export interface LiveGenerateInput {
  source: GenerateSource;
  prompt: string;
  model: SkinModel;
  upload?: Uint8Array | null;
  remixSkin?: Uint8Array | null;
  template?: Uint8Array | null;
  /** Guest or user subject id; hashed into safety_identifier, never sent raw. */
  subjectId?: string;
}

/** Token usage copied from a successful OpenAI Images response. Numeric fields only. */
export interface ImageUsage {
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
  input_tokens_details?: { text_tokens?: number; image_tokens?: number };
  output_tokens_details?: { image_tokens?: number; text_tokens?: number };
}

export interface LiveGenerateResult {
  png: Uint8Array;
  method: PackMethod;
  model_id: string;
  uv_score: number;
  usage?: ImageUsage;
  /** True only when Flux ran after a transient OpenAI 5xx/timeout. */
  fallback?: boolean;
}

/** Official Image API models for this preview pass. Do not use shutdown ids. */
export const OPENAI_TEXT_MODEL = "gpt-image-2.5-flare";
export const OPENAI_TEXT_MODEL_SIBLING = "gpt-image-2.6-flare";
export const OPENAI_EDIT_MODEL = "gpt-image-2.5-sunburst";
export const OPENAI_EDIT_MODEL_SIBLING = "gpt-image-2.6-sunburst";
export const OPENAI_IMAGE_SIZE = "1024x1024";
export const OPENAI_IMAGE_QUALITY = "medium";
export const OPENAI_OUTPUT_FORMAT = "png";
export const OPENAI_GENERATIONS_URL = "https://api.openai.com/v1/images/generations";
export const OPENAI_EDITS_URL = "https://api.openai.com/v1/images/edits";
/** 3 minutes: GPT Image can be slower than Flux; this is I/O wait, not CPU. */
export const OPENAI_REQUEST_TIMEOUT_MS = 180_000;

export const SHUTDOWN_OPENAI_IMAGE_MODELS = [
  "gpt-image-1",
  "gpt-image-1.5",
  "gpt-image-1-mini",
  "chatgpt-image-latest",
] as const;

export type ImageProvider = "openai" | "workers_ai" | "none";

export function selectImageProvider(env: Env): ImageProvider {
  if (hasOpenAiImage(env)) return "openai";
  if (hasWorkersAi(env)) return "workers_ai";
  return "none";
}

export function preferredOpenAiModels(source: GenerateSource): { primary: string; sibling: string } {
  if (source === "text") {
    return { primary: OPENAI_TEXT_MODEL, sibling: OPENAI_TEXT_MODEL_SIBLING };
  }
  return { primary: OPENAI_EDIT_MODEL, sibling: OPENAI_EDIT_MODEL_SIBLING };
}

export function isShutdownOpenAiModel(modelId: string): boolean {
  return (SHUTDOWN_OPENAI_IMAGE_MODELS as readonly string[]).includes(modelId);
}

export async function safetyIdentifierForSubject(subjectId: string): Promise<string> {
  const data = new TextEncoder().encode(`skingen-preview:${subjectId || "anonymous"}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function isOpenAiUnknownModel(status: number | undefined, message: string): boolean {
  if (status === 404) return true;
  return /model[_ ]not[_ ]found|unknown model|invalid model|does not exist|model_not_found|not found/i.test(
    message,
  );
}

export function isOpenAiVerificationOrAuth(status: number | undefined, message: string): boolean {
  if (status === 401 || status === 403) return true;
  return /organization verification|verify your organization|invalid api key|incorrect api key|unauthorized|authentication/i.test(
    message,
  );
}

export function isOpenAiBillingError(status: number | undefined, message: string): boolean {
  return /insufficient_quota|billing_hard_limit|payment|billing|quota exceeded|exceeded your current quota|add a payment method/i.test(
    message,
  );
}

export function isOpenAiSafetyBlock(message: string): boolean {
  return /content.?polic|safety.?system|moderation|responsible use|violat|nsfw|unsafe|blocked prompt|input was rejected|image_generation_user_error/i.test(
    message,
  );
}

export function isTransientOpenAiFailure(status: number | undefined, message: string): boolean {
  if (isOpenAiVerificationOrAuth(status, message) || isOpenAiBillingError(status, message) || isOpenAiSafetyBlock(message)) {
    return false;
  }
  if (status !== undefined && status >= 500 && status < 600) return true;
  return /timeout|timed out|aborted|network|fetch failed|econnreset|524|522|503|502|504/i.test(message);
}

function openaiApiKey(env: Env): string {
  const primary = typeof env.OPENAI_API_KEY === "string" ? env.OPENAI_API_KEY.trim() : "";
  if (primary) return primary;
  const alias = typeof env.IMAGE_GEN_API_KEY === "string" ? env.IMAGE_GEN_API_KEY.trim() : "";
  return alias;
}

const LAYOUT_INSTRUCTIONS = `Create a square Minecraft player texture atlas in the official 64x64 UV layout, rendered at 512x512 with the same island positions. Output only the unfolded game texture map, never a posed figure, portrait, scene, logo, or photo.

Official island positions in 64x64 texture space:
- Head: top (8,0) 8x8, underside (16,0) 8x8, right (0,8) 8x8, front (8,8) 8x8, left (16,8) 8x8, back (24,8) 8x8.
- Torso: top (20,16) 8x4, underside (28,16) 8x4, right (16,20) 4x12, front (20,20) 8x12, left (28,20) 4x12, back (32,20) 8x12.
- Right trouser: top (4,16) 4x4, underside (8,16) 4x4, right (0,20) 4x12, front (4,20) 4x12, left (8,20) 4x12, back (12,20) 4x12.
- Left trouser and both sleeves follow the same official 64x64 Minecraft texture atlas.
- Leave unused gaps empty or transparent. Sharp pixel art, limited palette, all-ages, no text or watermark.`;

/** Text path: ask for a front-view character preview, then pack it deterministically. Do not ask Flux to invent a UV atlas. */
const FRONT_VIEW_INSTRUCTIONS = `Create one all-ages Minecraft-style pixel-art character, front view only.
The character stands straight, full figure from the top of any hat down to the feet, arms relaxed at the sides, centered in the square, filling most of the height.
Plain light background (white, light gray, or beige), never black or dark gray. Keep dark hats and dark clothes clearly visible against that light background.
No scenery, no extra people, no text, no watermark, no close-up portrait that cuts off the hat or feet, no unfolded chart or texture map.
Sharp pixel art, limited palette.`;

function armNote(model: SkinModel): string {
  return model === "slim"
    ? "Use Slim 3-pixel-wide sleeves, not Classic 4-pixel sleeves."
    : "Use Classic 4-pixel-wide sleeves.";
}

function buildPrompt(input: LiveGenerateInput): string {
  if (input.source === "text") {
    const subject = input.prompt.trim()
      ? `The character: ${input.prompt.trim()}`
      : "The character is a distinctive original all-ages figure.";
    return [FRONT_VIEW_INSTRUCTIONS, armNote(input.model), subject].join("\n");
  }
  const subject = input.prompt.trim()
    ? `Subject to paint onto those UV islands: ${input.prompt.trim()}`
    : "Paint a distinctive original all-ages character onto those UV islands.";
  if (input.source === "image") {
    return [
      LAYOUT_INSTRUCTIONS,
      armNote(input.model),
      "Reference image 0 is a blank Minecraft UV template. Reference image 1 is a photo or drawing the user has the right to use.",
      "Copy the colors, clothing, and appearance from image 1 onto the UV islands of image 0. Do not paste the photo as a centered portrait or stretch it across the square.",
      subject,
    ].join("\n");
  }
  return [
    LAYOUT_INSTRUCTIONS,
    armNote(input.model),
    "Reference image 0 is a blank official-layout Minecraft UV template. Reference image 1 is an existing all-ages character atlas in that same layout. Paint a fresh color and detail variation of image 1 onto the UV islands of image 0. Keep every island in the same place.",
    subject,
  ].join("\n");
}

function describeShape(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  const t = typeof value;
  if (t !== "object") return t === "string" ? `string:${(value as string).length}` : t;
  if (Array.isArray(value)) return `array:${value.length}:${typeof value[0]}`;
  if (value instanceof Uint8Array) return `Uint8Array:${value.length}`;
  if (value instanceof ArrayBuffer) return `ArrayBuffer:${value.byteLength}`;
  if (ArrayBuffer.isView(value)) return `view:${value.byteLength}`;
  if (value instanceof ReadableStream) return "ReadableStream";
  if (typeof Blob !== "undefined" && value instanceof Blob) return `Blob:${value.size}:${value.type}`;
  const rec = value as Record<string, unknown>;
  const parts = Object.keys(rec)
    .slice(0, 10)
    .map((k) => {
      const v = rec[k];
      if (typeof v === "string") return `${k}:string:${v.length}`;
      if (v instanceof Uint8Array) return `${k}:Uint8Array:${v.length}`;
      if (Array.isArray(v)) return `${k}:array:${v.length}`;
      return `${k}:${v === null ? "null" : typeof v}`;
    });
  return `object{${parts.join(",")}}`;
}

function rawErrorText(err: unknown): string {
  if (err instanceof Error) {
    const anyErr = err as Error & { cause?: unknown; status?: unknown; code?: unknown };
    const bits = [err.message];
    if (anyErr.code) bits.push(`code=${String(anyErr.code)}`);
    if (anyErr.status) bits.push(`status=${String(anyErr.status)}`);
    if (anyErr.cause) bits.push(rawErrorText(anyErr.cause));
    return bits.filter(Boolean).join(" | ");
  }
  if (typeof err === "string") return err;
  if (err && typeof err === "object") {
    const rec = err as Record<string, unknown>;
    const msg = rec.message || rec.error || rec.statusText;
    if (typeof msg === "string" && msg.trim()) return msg;
    return describeShape(err);
  }
  return String(err || "");
}

function sanitizeDebug(text: string): string {
  return text
    .replace(/Bearer\s+\S+/gi, "[omitted]")
    .replace(/api[_-]?key[=: ]\S+/gi, "[omitted]")
    .replace(/\bsk-[a-zA-Z0-9_-]+/g, "[omitted]")
    .replace(/-----BEGIN[\s\S]+?-----END [^-]+-----/g, "[omitted]")
    .slice(0, 240);
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function pickNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function extractImageUsage(payload: unknown): ImageUsage | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const usage = (payload as Record<string, unknown>).usage;
  if (!usage || typeof usage !== "object") return undefined;
  const rec = usage as Record<string, unknown>;
  const details = rec.input_tokens_details;
  const outDetails = rec.output_tokens_details;
  const result: ImageUsage = {};
  const input = pickNumber(rec.input_tokens);
  const output = pickNumber(rec.output_tokens);
  const total = pickNumber(rec.total_tokens);
  if (input !== undefined) result.input_tokens = input;
  if (output !== undefined) result.output_tokens = output;
  if (total !== undefined) result.total_tokens = total;
  if (details && typeof details === "object") {
    const d = details as Record<string, unknown>;
    const textTokens = pickNumber(d.text_tokens);
    const imageTokens = pickNumber(d.image_tokens);
    if (textTokens !== undefined || imageTokens !== undefined) {
      result.input_tokens_details = {};
      if (textTokens !== undefined) result.input_tokens_details.text_tokens = textTokens;
      if (imageTokens !== undefined) result.input_tokens_details.image_tokens = imageTokens;
    }
  }
  if (outDetails && typeof outDetails === "object") {
    const d = outDetails as Record<string, unknown>;
    const textTokens = pickNumber(d.text_tokens);
    const imageTokens = pickNumber(d.image_tokens);
    if (textTokens !== undefined || imageTokens !== undefined) {
      result.output_tokens_details = {};
      if (textTokens !== undefined) result.output_tokens_details.text_tokens = textTokens;
      if (imageTokens !== undefined) result.output_tokens_details.image_tokens = imageTokens;
    }
  }
  return Object.keys(result).length ? result : undefined;
}

class OpenAiImageError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "OpenAiImageError";
    this.status = status;
  }
}

function openAiPublicError(err: OpenAiImageError): Error {
  const raw = err.message || "";
  if (isOpenAiBillingError(err.status, raw)) return new Error("model_unavailable_billing");
  if (isOpenAiVerificationOrAuth(err.status, raw)) return new Error("model_unavailable");
  if (isOpenAiSafetyBlock(raw)) {
    return new Error("This description could not be used. Try a different one.");
  }
  const detail = sanitizeDebug(raw).trim();
  if (detail) {
    return new Error(`The image model could not finish this request. Try again in a moment. (${detail})`);
  }
  return new Error("The image model could not finish this request. Try again in a moment.");
}

function parseOpenAiErrorMessage(body: string, status: number): string {
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    const err = parsed.error;
    if (err && typeof err === "object") {
      const rec = err as Record<string, unknown>;
      if (typeof rec.message === "string" && rec.message.trim()) return rec.message;
    }
    if (typeof parsed.message === "string" && parsed.message.trim()) return parsed.message;
  } catch {
    // Keep a short sanitized body below.
  }
  const trimmed = body.replace(/\s+/g, " ").trim();
  return trimmed ? `http_${status}:${sanitizeDebug(trimmed)}` : `http_${status}`;
}

function b64FromOpenAiPayload(payload: unknown): string {
  if (!payload || typeof payload !== "object") {
    throw new OpenAiImageError(`unexpected_model_result:${describeShape(payload)}`);
  }
  const rec = payload as Record<string, unknown>;
  const data = rec.data;
  if (Array.isArray(data) && data[0] && typeof data[0] === "object") {
    const first = data[0] as Record<string, unknown>;
    if (typeof first.b64_json === "string" && first.b64_json.trim()) return first.b64_json.trim();
  }
  throw new OpenAiImageError(`unexpected_model_result:${describeShape(payload)}`);
}

async function fetchOpenAiJson(
  url: string,
  apiKey: string,
  body: Record<string, unknown>,
): Promise<{ payload: unknown; model_id: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OPENAI_REQUEST_TIMEOUT_MS);
  let resp: Response;
  try {
    resp = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    const raw = rawErrorText(err);
    if (/abort/i.test(raw)) throw new OpenAiImageError("timeout");
    throw new OpenAiImageError(raw);
  }
  const text = await resp.text();
  clearTimeout(timer);
  if (!resp.ok) {
    throw new OpenAiImageError(parseOpenAiErrorMessage(text, resp.status), resp.status);
  }
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new OpenAiImageError("unexpected_model_result:non_json", resp.status);
  }
  const modelFromResp =
    payload && typeof payload === "object" && typeof (payload as Record<string, unknown>).model === "string"
      ? String((payload as Record<string, unknown>).model)
      : String(body.model);
  return { payload, model_id: modelFromResp };
}

async function fetchOpenAiEditsMultipart(
  apiKey: string,
  fields: Array<{ name: string; value: string | Uint8Array; filename?: string; type?: string }>,
  requestedModel: string,
): Promise<{ payload: unknown; model_id: string }> {
  const encoded = encodeMultipart(fields);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OPENAI_REQUEST_TIMEOUT_MS);
  let resp: Response;
  try {
    resp = await fetch(OPENAI_EDITS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": encoded.contentType,
      },
      body: new Blob([encoded.body]),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    const raw = rawErrorText(err);
    if (/abort/i.test(raw)) throw new OpenAiImageError("timeout");
    throw new OpenAiImageError(raw);
  }
  const text = await resp.text();
  clearTimeout(timer);
  if (!resp.ok) {
    throw new OpenAiImageError(parseOpenAiErrorMessage(text, resp.status), resp.status);
  }
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new OpenAiImageError("unexpected_model_result:non_json", resp.status);
  }
  const modelFromResp =
    payload && typeof payload === "object" && typeof (payload as Record<string, unknown>).model === "string"
      ? String((payload as Record<string, unknown>).model)
      : requestedModel;
  return { payload, model_id: modelFromResp };
}

async function runOpenAiModel(
  env: Env,
  input: LiveGenerateInput,
  prompt: string,
  images: Array<{ bytes: Uint8Array; type: string; name: string }>,
  modelId: string,
): Promise<{ raw: Uint8Array; model_id: string; usage?: ImageUsage }> {
  const apiKey = openaiApiKey(env);
  if (!apiKey) throw new Error("model_unavailable");
  if (isShutdownOpenAiModel(modelId)) throw new Error("model_unavailable");
  if (!prompt.trim()) throw new Error("Describe a character you have the right to request, or choose a file.");
  const safetyIdentifier = await safetyIdentifierForSubject(input.subjectId || "anonymous");
  const common = {
    model: modelId,
    prompt,
    n: 1,
    size: OPENAI_IMAGE_SIZE,
    quality: OPENAI_IMAGE_QUALITY,
    output_format: OPENAI_OUTPUT_FORMAT,
    safety_identifier: safetyIdentifier,
  };
  let fetched: { payload: unknown; model_id: string };
  if (input.source === "text") {
    fetched = await fetchOpenAiJson(OPENAI_GENERATIONS_URL, apiKey, common);
  } else {
    try {
      fetched = await fetchOpenAiJson(OPENAI_EDITS_URL, apiKey, {
        ...common,
        images: images.map((img) => ({
          image_url: `data:${img.type || "image/png"};base64,${bytesToBase64(img.bytes)}`,
        })),
      });
    } catch (err) {
      if (
        err instanceof OpenAiImageError &&
        err.status === 400 &&
        /image|multipart|form-data|files|invalid/i.test(err.message)
      ) {
        const fields: Array<{ name: string; value: string | Uint8Array; filename?: string; type?: string }> = [
          { name: "model", value: modelId },
          { name: "prompt", value: prompt },
          { name: "n", value: "1" },
          { name: "size", value: OPENAI_IMAGE_SIZE },
          { name: "quality", value: OPENAI_IMAGE_QUALITY },
          { name: "output_format", value: OPENAI_OUTPUT_FORMAT },
          { name: "safety_identifier", value: safetyIdentifier },
        ];
        const imageField = images.length > 1 ? "image[]" : "image";
        for (const img of images) {
          fields.push({
            name: imageField,
            value: img.bytes,
            filename: img.name,
            type: img.type || "image/png",
          });
        }
        fetched = await fetchOpenAiEditsMultipart(apiKey, fields, modelId);
      } else {
        throw err;
      }
    }
  }
  const raw = fromBase64(b64FromOpenAiPayload(fetched.payload));
  return { raw, model_id: fetched.model_id, usage: extractImageUsage(fetched.payload) };
}

async function runOpenAiPreferred(
  env: Env,
  input: LiveGenerateInput,
  prompt: string,
  images: Array<{ bytes: Uint8Array; type: string; name: string }>,
): Promise<{ raw: Uint8Array; model_id: string; usage?: ImageUsage }> {
  const { primary, sibling } = preferredOpenAiModels(input.source);
  try {
    return await runOpenAiModel(env, input, prompt, images, primary);
  } catch (err) {
    if (err instanceof OpenAiImageError && isOpenAiUnknownModel(err.status, err.message)) {
      return await runOpenAiModel(env, input, prompt, images, sibling);
    }
    throw err;
  }
}

function buildOpenAiPrompt(input: LiveGenerateInput): string {
  if (input.source === "text") return buildPrompt(input);
  const subject = input.prompt.trim()
    ? `The character: ${input.prompt.trim()}`
    : "The character is a distinctive original all-ages figure.";
  if (input.source === "image") {
    return [
      FRONT_VIEW_INSTRUCTIONS,
      armNote(input.model),
      "Match the colors, clothing, and appearance from the reference image.",
      "Do not return an unfolded chart or texture map.",
      subject,
    ].join("\n");
  }
  return [
    FRONT_VIEW_INSTRUCTIONS,
    armNote(input.model),
    "The reference is an existing all-ages character (it may be a texture atlas or a figure). Recreate that same character as one front-view figure, with a fresh color and detail variation if the user asked for one.",
    "Do not return an unfolded chart or texture map.",
    subject,
  ].join("\n");
}

function publicModelError(err: unknown): Error {
  const raw = rawErrorText(err);
  const lower = raw.toLowerCase();
  if (
    /billing|payment|subscribe|upgrade your plan|add a (credit|debit) card|workers paid|insufficient neurons|out of neurons|neuron/i.test(
      raw,
    )
  ) {
    return new Error("model_unavailable_billing");
  }
  if (
    /not entitl|workers ai is not|ai is not enabled|has not been enabled|not been enabled|unauthorized|forbidden|401|403/i.test(
      lower,
    )
  ) {
    return new Error("model_unavailable");
  }
  if (/content.?polic|nsfw|unsafe|blocked prompt|input was rejected/i.test(lower)) {
    return new Error("This description could not be used. Try a different one.");
  }
  if (raw.startsWith("unexpected_model_result:")) {
    return new Error(`The image model returned an unexpected result (${sanitizeDebug(raw.slice("unexpected_model_result:".length))}).`);
  }
  const detail = sanitizeDebug(raw).trim();
  if (detail) {
    return new Error(`The image model could not finish this request. Try again in a moment. (${detail})`);
  }
  return new Error("The image model could not finish this request. Try again in a moment.");
}

async function bytesFromModelResult(value: unknown, depth = 0): Promise<Uint8Array> {
  if (depth > 4) throw new Error(`unexpected_model_result:${describeShape(value)}`);
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (typeof Blob !== "undefined" && value instanceof Blob) return new Uint8Array(await value.arrayBuffer());
  if (value instanceof ReadableStream) return new Uint8Array(await new Response(value).arrayBuffer());
  if (typeof value === "string") return fromBase64(value.trim());
  if (Array.isArray(value) && value.length > 0 && typeof value[0] === "number") return new Uint8Array(value as number[]);
  if (Array.isArray(value) && value.length > 0) return bytesFromModelResult(value[0], depth + 1);
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    for (const key of ["image", "images", "result", "data", "output", "bytes"]) {
      if (rec[key] !== undefined) return bytesFromModelResult(rec[key], depth + 1);
    }
  }
  throw new Error(`unexpected_model_result:${describeShape(value)}`);
}

async function loadTemplateImage(bytes: Uint8Array, size: number): Promise<Uint8Array> {
  const img = decodePng(bytes);
  const scaled = resizeNearest(img, size, size);
  return encodePng(scaled);
}

function prepareReference(buf: Uint8Array): { bytes: Uint8Array; type: string } {
  const kind = sniffImage(buf);
  const decoded = tryDecodeImage(buf);
  if (decoded) {
    const fitted = fitInside(decoded, REF_MAX, REF_MAX, false);
    return { bytes: encodePng(fitted), type: "image/png" };
  }
  if (kind === "webp") {
    const size = readWebpSize(buf);
    if (size && size.width < 512 && size.height < 512) {
      return { bytes: buf, type: "image/webp" };
    }
    throw new Error("This WebP image is larger than the model input cap. Try a PNG or JPEG, or a smaller WebP.");
  }
  throw new Error("Choose a PNG, JPEG, or WebP image that can be read.");
}

/** Build a multipart/form-data body with an explicit boundary.
 *  nodejs_compat can make `new Response(formData)` omit or mismatch the boundary,
 *  which surfaces as Workers AI error 3030 "prompt is required". */
function encodeMultipart(
  fields: Array<{ name: string; value: string | Uint8Array; filename?: string; type?: string }>,
): { body: Uint8Array; contentType: string } {
  const boundary = "----SkinGenBoundary" + crypto.randomUUID().replace(/-/g, "");
  const chunks: Uint8Array[] = [];
  const enc = new TextEncoder();
  for (const field of fields) {
    if (typeof field.value === "string") {
      chunks.push(
        enc.encode(
          `--${boundary}\r\nContent-Disposition: form-data; name="${field.name}"\r\n\r\n${field.value}\r\n`,
        ),
      );
    } else {
      const filename = field.filename || "file";
      const type = field.type || "application/octet-stream";
      chunks.push(
        enc.encode(
          `--${boundary}\r\nContent-Disposition: form-data; name="${field.name}"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`,
        ),
      );
      chunks.push(field.value);
      chunks.push(enc.encode("\r\n"));
    }
  }
  chunks.push(enc.encode(`--${boundary}--\r\n`));
  let total = 0;
  for (const chunk of chunks) total += chunk.byteLength;
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}

type WorkersAiImageModel = typeof WORKERS_AI_IMAGE_MODEL | typeof WORKERS_AI_IMAGE_MODEL_9B;

/** Isolate-local: after 9B is billing/permission blocked, skip it for later requests in this isolate. */
let klein9bState: "untried" | "ok" | "blocked" = "untried";

async function runModel(
  env: Env,
  prompt: string,
  images: Array<{ bytes: Uint8Array; type: string; name: string }>,
  modelId: WorkersAiImageModel,
): Promise<Uint8Array> {
  if (!hasWorkersAi(env) || !env.AI) throw new Error("model_unavailable");
  if (!prompt.trim()) throw new Error("Describe a character you have the right to request, or choose a file.");
  const fields: Array<{ name: string; value: string | Uint8Array; filename?: string; type?: string }> = [
    { name: "prompt", value: prompt },
    { name: "width", value: String(OUT_SIZE) },
    { name: "height", value: String(OUT_SIZE) },
  ];
  images.forEach((img, i) => {
    fields.push({ name: `input_image_${i}`, value: img.bytes, filename: img.name, type: img.type });
  });
  const encoded = encodeMultipart(fields);
  // Official binding example passes a ReadableStream plus the boundary-aware Content-Type.
  const stream = new Response(new Blob([encoded.body])).body;
  if (!stream) throw new Error("The image model could not finish this request. Try again in a moment.");
  let resp: unknown;
  try {
    resp = await env.AI.run(modelId, {
      multipart: { body: stream, contentType: encoded.contentType },
    });
  } catch (err) {
    throw publicModelError(err);
  }
  try {
    return await bytesFromModelResult(resp);
  } catch (err) {
    throw publicModelError(err);
  }
}

function isModelAccessError(err: unknown): boolean {
  return err instanceof Error && (err.message === "model_unavailable_billing" || err.message === "model_unavailable");
}

/** Text path may use the 9B Klein sibling when the same binding can run it without new billing. Image/remix stay on 4B. */
async function runPreferredModel(
  env: Env,
  prompt: string,
  images: Array<{ bytes: Uint8Array; type: string; name: string }>,
  prefer9b: boolean,
): Promise<{ raw: Uint8Array; model_id: WorkersAiImageModel }> {
  if (prefer9b && klein9bState !== "blocked") {
    try {
      const raw = await runModel(env, prompt, images, WORKERS_AI_IMAGE_MODEL_9B);
      klein9bState = "ok";
      return { raw, model_id: WORKERS_AI_IMAGE_MODEL_9B };
    } catch (err) {
      if (isModelAccessError(err)) {
        klein9bState = "blocked";
      } else {
        const msg = err instanceof Error ? err.message : "";
        // Schema/size/unknown-model failures mean 9B cannot be used at 512×512 on this account.
        if (/unknown model|not found|unsupported|invalid.+size|must be|1024/i.test(msg)) {
          klein9bState = "blocked";
        } else {
          // 9B ran far enough to reject a prompt or return a bad body; it is available.
          klein9bState = "ok";
          throw err;
        }
      }
    }
  }
  const raw = await runModel(env, prompt, images, WORKERS_AI_IMAGE_MODEL);
  return { raw, model_id: WORKERS_AI_IMAGE_MODEL };
}

function decodeGenerated(bytes: Uint8Array): RgbaImage {
  const kind = sniffImage(bytes);
  if (kind === "png" || kind === "jpeg") return decodeImage(bytes);
  // Some model bindings return raw PNG without a sniffed prefix issue; try PNG then JPEG.
  try {
    return decodePng(bytes);
  } catch {
    return decodeImage(bytes);
  }
}

export async function generateLiveSkin(env: Env, input: LiveGenerateInput): Promise<LiveGenerateResult> {
  const provider = selectImageProvider(env);
  if (provider === "none") throw new Error("model_unavailable");
  const refs: Array<{ bytes: Uint8Array; type: string; name: string }> = [];
  let template64: RgbaImage | null = null;

  if (input.template) {
    template64 = decodePng(input.template);
  }
  if (input.source === "remix") {
    if (!input.remixSkin) throw new Error("A workshop look is required to remix.");
    // Flux path keeps the two-image UV layout. OpenAI edits send only the workshop look (see openAiRefs).
    if (input.template) {
      refs.push({ bytes: await loadTemplateImage(input.template, TEMPLATE_SIZE), type: "image/png", name: "uv-template.png" });
    }
    const decoded = decodePng(input.remixSkin);
    const upscaled = resizeNearest(decoded, TEMPLATE_SIZE, TEMPLATE_SIZE);
    refs.push({ bytes: encodePng(upscaled), type: "image/png", name: "remix-source.png" });
  } else if (input.source === "image") {
    if (!input.upload) throw new Error("Choose a supported image before you generate.");
    if (input.template) {
      refs.push({ bytes: await loadTemplateImage(input.template, TEMPLATE_SIZE), type: "image/png", name: "uv-template.png" });
    }
    const prepared = prepareReference(input.upload);
    refs.push({ ...prepared, name: "reference.png" });
  }
  // OpenAI edits: send the user/workshop image only. A blank UV template confuses a front-view request.
  const openAiRefs = refs.filter((r) => r.name !== "uv-template.png");
  // source=text sends prompt only to OpenAI generations, or prompt/width/height to Flux. The front-view result is packed onto official islands after the model returns.

  let raw: Uint8Array;
  let modelId: string;
  let usage: ImageUsage | undefined;
  let fallback = false;
  let preferPack = input.source === "text";

  if (provider === "openai") {
    const openAiPrompt = buildOpenAiPrompt(input);
    try {
      const ran = await runOpenAiPreferred(env, input, openAiPrompt, openAiRefs);
      raw = ran.raw;
      modelId = ran.model_id;
      usage = ran.usage;
      // OpenAI paths request a front-view character, then pack like the accepted text path.
      preferPack = true;
    } catch (err) {
      if (err instanceof OpenAiImageError && isTransientOpenAiFailure(err.status, err.message) && hasWorkersAi(env)) {
        const ran = await runPreferredModel(env, buildPrompt(input), refs, input.source === "text");
        raw = ran.raw;
        modelId = ran.model_id;
        fallback = true;
        preferPack = input.source === "text";
      } else if (err instanceof OpenAiImageError) {
        throw openAiPublicError(err);
      } else {
        throw err;
      }
    }
  } else {
    const ran = await runPreferredModel(env, buildPrompt(input), refs, input.source === "text");
    raw = ran.raw;
    modelId = ran.model_id;
  }

  const generated = decodeGenerated(raw);
  // Text path, and OpenAI front-view image/remix, are packed onto official islands.
  // Flux image/remix still prefer a real UV atlas when the output actually looks official.
  const converted = imageToSkin(generated, input.model, template64, { preferPack });
  return {
    png: converted.png,
    method: converted.method,
    model_id: modelId,
    uv_score: converted.score,
    usage,
    fallback: fallback || undefined,
  };
}

export function isBillingBlock(err: unknown): boolean {
  return err instanceof Error && err.message === "model_unavailable_billing";
}

export function userFacingGenerateError(err: unknown): string {
  if (!(err instanceof Error)) return "The image model could not finish this request. Try again in a moment.";
  if (err.message === "model_unavailable_billing" || err.message === "model_unavailable") {
    return "The image model is not available on this preview right now.";
  }
  // Already sanitized messages thrown by this module, or conversion errors.
  const msg = err.message;
  if (/secret|api[_-]?key|bearer|token|password|authorization/i.test(msg)) {
    return "The image model could not finish this request. Try again in a moment.";
  }
  return msg;
}
