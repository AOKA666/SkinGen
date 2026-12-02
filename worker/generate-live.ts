import type { GenerateSource, SkinModel } from "../contracts/types";
import {
  type RgbaImage,
  decodePng,
  encodePng,
  fitInside,
  isAnimatedWebp,
  resizeNearest,
  tryDecodeImage,
} from "./image-codec";
import { JPEG_UNREADABLE_MESSAGE, decodeJpegToRgbaWasm } from "./jpeg-decode";
import { WEBP_ANIMATED_MESSAGE, WEBP_UNREADABLE_MESSAGE, decodeWebpToRgba } from "./webp-decode";
import { fromBase64 } from "./png";
import { imageToSkin, PackingFailure, type PackMethod } from "./skin-uv";
import { sniffImage } from "./png";
import { type Env, hasOpenAiImage, hasWorkersAi } from "./types";

/** Current official Cloudflare Workers AI FLUX.2 [klein] image model (docs, 2026-11-25). */
export const WORKERS_AI_IMAGE_MODEL = "@cf/black-forest-labs/flux-2-klein-4b";

/** Stronger official Klein sibling on the same Workers AI binding. Evaluated at repair time; only used if it runs without new billing. */
export const WORKERS_AI_IMAGE_MODEL_9B = "@cf/black-forest-labs/flux-2-klein-9b";

/** Model input images must be smaller than 512×512. Stay safely under that cap. */
export const REF_MAX = 448;
const TEMPLATE_SIZE = 256;
const OUT_SIZE = 512;

export interface LiveGenerateInput {
  source: GenerateSource;
  prompt: string;
  model: SkinModel;
  upload?: Uint8Array | null;
  remixSkin?: Uint8Array | null;
  template?: Uint8Array | null;
  /** Guest or user subject id. Not sent to the compatible image API. */
  subjectId?: string;
  /** Generate job id. Used to persist the raw model image (success and failure); not sent to the image API. */
  jobId?: string;
  /** Test hook: runs after generated/<job_id>.png is written and before conversion. */
  afterRawPersisted?: () => Promise<void>;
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
/** Defaults match Lock’s OpenAI-compatible reference. Plain wrangler vars, not secrets. */
export const DEFAULT_IMAGE_BASE_URL = "https://zapi.deuo.top/v1";
export const DEFAULT_IMAGE_MODEL = "gpt-image-2";
export const COMPAT_IMAGE_SIZE = "auto";
export const COMPAT_IMAGE_QUALITY = "auto";
export const COMPAT_OUTPUT_FORMAT = "png";
/**
 * The Python reference uses a 600s timeout. This Worker cannot honor that:
 * the isolate should not sit on a hung outbound forever, and 600s exceeds a
 * practical preview request. 180_000ms is I/O wait (not CPU), long enough for
 * a slow image generation, and matches the previous preview wait.
 */
export const COMPAT_REQUEST_TIMEOUT_MS = 180_000;
/** Same default as MAX_UPLOAD_BYTES. */
export const COMPAT_IMAGE_URL_MAX_BYTES = 8_388_608;
export const COMPAT_IMAGE_URL_MAX_REDIRECTS = 3;

export const IMAGE_REMIX_UNAVAILABLE =
  "This preview cannot generate a skin from a photo or a workshop look yet.";

export type ImageProvider = "compatible" | "workers_ai" | "none";

export function selectImageProvider(env: Env): ImageProvider {
  if (hasOpenAiImage(env)) return "compatible";
  if (hasWorkersAi(env)) return "workers_ai";
  return "none";
}

export function imageBaseUrl(env?: Pick<Env, "IMAGE_BASE_URL"> | Env): string {
  const raw = env && typeof env.IMAGE_BASE_URL === "string" ? env.IMAGE_BASE_URL.trim() : "";
  const trimmed = (raw || DEFAULT_IMAGE_BASE_URL).replace(/\/+$/, "");
  return trimmed || DEFAULT_IMAGE_BASE_URL;
}

export function imageModel(env?: Pick<Env, "IMAGE_MODEL"> | Env): string {
  const raw = env && typeof env.IMAGE_MODEL === "string" ? env.IMAGE_MODEL.trim() : "";
  return raw || DEFAULT_IMAGE_MODEL;
}

export function generationsUrl(baseUrl?: string): string {
  const base = (baseUrl || DEFAULT_IMAGE_BASE_URL).trim().replace(/\/+$/, "") || DEFAULT_IMAGE_BASE_URL;
  return `${base}/images/generations`;
}

export function editsUrl(baseUrl?: string): string {
  const base = (baseUrl || DEFAULT_IMAGE_BASE_URL).trim().replace(/\/+$/, "") || DEFAULT_IMAGE_BASE_URL;
  return `${base}/images/edits`;
}

export function referenceFilename(type: string): string {
  if (type === "image/jpeg" || type === "image/jpg") return "reference.jpg";
  if (type === "image/webp") return "reference.webp";
  return "reference.png";
}

export type CompatibleMultipartField = {
  name: string;
  value: string | Uint8Array;
  filename?: string;
  type?: string;
};

/** Multipart fields for POST {IMAGE_BASE_URL}/images/edits. Single `image` file field, no UV template. */
export function buildCompatibleEditsFields(
  model: string,
  prompt: string,
  image: { bytes: Uint8Array; type: string; filename?: string },
): CompatibleMultipartField[] {
  const type = image.type || "image/png";
  return [
    { name: "model", value: model },
    { name: "prompt", value: prompt },
    { name: "size", value: COMPAT_IMAGE_SIZE },
    { name: "quality", value: COMPAT_IMAGE_QUALITY },
    { name: "output_format", value: COMPAT_OUTPUT_FORMAT },
    { name: "image", value: image.bytes, filename: image.filename || referenceFilename(type), type },
  ];
}

export function buildCompatibleGenerationsBody(model: string, prompt: string): {
  model: string;
  prompt: string;
  size: typeof COMPAT_IMAGE_SIZE;
  quality: typeof COMPAT_IMAGE_QUALITY;
  output_format: typeof COMPAT_OUTPUT_FORMAT;
} {
  return {
    model,
    prompt,
    size: COMPAT_IMAGE_SIZE,
    quality: COMPAT_IMAGE_QUALITY,
    output_format: COMPAT_OUTPUT_FORMAT,
  };
}

/** Strip a leading "Bearer " and reject empty / whitespace / non-ASCII keys. Does not log the value. */
export function normalizeCompatibleApiKey(raw: string): string {
  let key = raw.trim();
  if (key.toLowerCase().startsWith("bearer ")) key = key.slice(7).trim();
  if (!key || [...key].some((c) => {
    const code = c.charCodeAt(0);
    return code < 33 || code > 126;
  })) {
    throw new CompatibleImageError("invalid_api_key", 401);
  }
  return key;
}

export function isOpenAiVerificationOrAuth(status: number | undefined, message: string): boolean {
  if (status === 401 || status === 403) return true;
  return /organization verification|verify your organization|invalid api key|incorrect api key|unauthorized|authentication|unsupported_country|region_territory|request_forbidden|country, region, or territory not supported/i.test(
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

/** Stable user-facing copy when the compatible provider flags the *output* (code 3030). Do not append the raw provider text. */
export const OUTPUT_FLAGGED_USER_MESSAGE =
  "The image model blocked this result. Try a different photo, or add a short description of the character.";

/**
 * Provider output-flag / 3030 "choose another prompt / input image" — not Flux
 * "3030 prompt is required", which has no flagged-output wording.
 */
export function isCompatibleOutputFlagged(message: string): boolean {
  const text = message || "";
  if (/output has been flagged/i.test(text)) return true;
  if (/choose another prompt\s*\/\s*input image/i.test(text)) return true;
  if (/choose another prompt or input image/i.test(text)) return true;
  if (/\b3030\b/.test(text) && /flagged|choose another prompt|input image combination/i.test(text)) return true;
  return false;
}

export function isTransientOpenAiFailure(status: number | undefined, message: string): boolean {
  if (
    isOpenAiVerificationOrAuth(status, message) ||
    isOpenAiBillingError(status, message) ||
    isOpenAiSafetyBlock(message) ||
    isCompatibleOutputFlagged(message)
  ) {
    return false;
  }
  if (status !== undefined && status >= 500 && status < 600) return true;
  return /timeout|timed out|aborted|network|fetch failed|econnreset|524|522|503|502|504/i.test(message);
}

function compatibleApiKey(env: Env): string {
  const primary = typeof env.OPENAI_API_KEY === "string" ? env.OPENAI_API_KEY : "";
  const alias = typeof env.IMAGE_GEN_API_KEY === "string" ? env.IMAGE_GEN_API_KEY : "";
  return normalizeCompatibleApiKey(primary || alias || "");
}

const LAYOUT_INSTRUCTIONS = `Create a square Minecraft player texture atlas in the official 64x64 UV layout, rendered at 512x512 with the same island positions. Output only the unfolded game texture map, never a posed figure, portrait, scene, logo, or photo.

Official island positions in 64x64 texture space:
- Head: top (8,0) 8x8, underside (16,0) 8x8, right (0,8) 8x8, front (8,8) 8x8, left (16,8) 8x8, back (24,8) 8x8.
- Hat overlay (second layer, x 32-63, y 0-15): top (40,0) 8x8, underside (48,0) 8x8, right (32,8) 8x8, front (40,8) 8x8, left (48,8) 8x8, back (56,8) 8x8.
- Torso: top (20,16) 8x4, underside (28,16) 8x4, right (16,20) 4x12, front (20,20) 8x12, left (28,20) 4x12, back (32,20) 8x12.
- Right trouser: top (4,16) 4x4, underside (8,16) 4x4, right (0,20) 4x12, front (4,20) 4x12, left (8,20) 4x12, back (12,20) 4x12.
- Left trouser and both sleeves follow the same official 64x64 Minecraft texture atlas.
- Leave unused gaps empty or transparent. Sharp pixel art, limited palette, all-ages, no text or watermark.

Coverage rules — paint complete garments onto every corresponding official island face:
- If the character wears a hat, helmet, cap, or similar headwear, paint it on the head-top island (8,0) 8x8 as well as the head front, back, and sides. Do not leave the crown as bare skin or hair. Also paint the same hat on the official hat overlay layer listed above, including overlay top (40,0).
- Hair, shirts, skirts, pants, shoes, and other worn items must fill the matching torso, arm, and leg island faces (front, back, sides, and tops where they show). Use the requested garment colors for the full item, not a single stripe or belt in place of a skirt, and not a small patch in place of a hat.
- Body, arm, and leg overlay islands sit on top of the whole limb in 3D, not underneath the garment in the chart. Paint shirts and skirts on the base torso and limb islands. Leave body and limb overlays empty unless they are a true outer layer, such as a jacket or a bow that extends outside the base. Hats still go on the hat overlay.`;

/**
 * Retired from the live compatible text path and from buildCompatibleImagePrompt.
 * Live compatible (and Flux transient fallback) now reuse LAYOUT_INSTRUCTIONS so
 * the model paints a wearable official UV atlas instead of a front-view portrait.
 * Kept only as a named constant so prior prompt wording is not silently reused.
 */
const FRONT_VIEW_INSTRUCTIONS = `Create one all-ages Minecraft-style pixel-art character, front view only.
The character stands straight, full figure from the top of any hat down to the feet, arms relaxed at the sides, centered in the square, filling most of the height.
Plain light background (white, light gray, or beige), never black or dark gray. Keep dark hats and dark clothes clearly visible against that light background.
No scenery, no extra people, no text, no watermark, no close-up portrait that cuts off the hat or feet, no head-and-shoulders bust, no unfolded chart or texture map.
Sharp pixel art, limited palette.`;
void FRONT_VIEW_INSTRUCTIONS;

function armNote(model: SkinModel): string {
  return model === "slim"
    ? "Use Slim 3-pixel-wide sleeves, not Classic 4-pixel sleeves."
    : "Use Classic 4-pixel-wide sleeves.";
}

/**
 * Compatible image-to-skin prompt: paint the attached photo/drawing onto a
 * wearable official UV atlas (unfolded game texture map). Reuses
 * LAYOUT_INSTRUCTIONS. Not the curl placeholder. Do not attach a UV template
 * on the compatible edits path.
 */
export function buildCompatibleImagePrompt(input: Pick<LiveGenerateInput, "model" | "prompt">): string {
  const lines = [
    LAYOUT_INSTRUCTIONS,
    armNote(input.model),
    "Match the appearance, clothing, colors, and distinctive features from the attached image, and paint them onto the official UV islands.",
    "Even if the attached image is a close-up, selfie, or shows only the head and shoulders, still paint the complete body from the top of any hat down to the feet, including legs, shoes, and arms, onto those UV islands. Invent simple matching clothing for any part that is not visible.",
    "Output only the unfolded game texture map. Do not paste the photo as a centered portrait or stretch it across the square, and do not return a posed figure, close-up bust, scene, or watermark.",
  ];
  const note = input.prompt.trim();
  if (note) lines.push(`Character note from the user: ${note}`);
  return lines.join("\n");
}

/** Live text (compatible and Flux) and Flux-only image/remix prompt builder. */
export function buildPrompt(input: LiveGenerateInput): string {
  if (input.source === "text") {
    const subject = input.prompt.trim()
      ? `Paint this character onto those UV islands: ${input.prompt.trim()}`
      : "Paint a distinctive original all-ages character onto those UV islands.";
    return [LAYOUT_INSTRUCTIONS, armNote(input.model), subject].join("\n");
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

export class CompatibleImageError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "CompatibleImageError";
    this.status = status;
  }
}

function compatiblePublicError(err: CompatibleImageError): Error {
  const raw = err.message || "";
  if (isOpenAiBillingError(err.status, raw)) return new Error("model_unavailable_billing");
  if (isOpenAiVerificationOrAuth(err.status, raw)) return new Error("model_unavailable");
  if (isCompatibleOutputFlagged(raw)) {
    return new Error(OUTPUT_FLAGGED_USER_MESSAGE);
  }
  if (isOpenAiSafetyBlock(raw)) {
    return new Error("This description could not be used. Try a different one.");
  }
  const detail = sanitizeDebug(raw).trim();
  if (detail) {
    return new Error(`The image model could not finish this request. Try again in a moment. (${detail})`);
  }
  return new Error("The image model could not finish this request. Try again in a moment.");
}

function parseCompatibleErrorMessage(body: string, status: number): string {
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    const err = parsed.error;
    if (err && typeof err === "object") {
      const rec = err as Record<string, unknown>;
      const bits = [typeof rec.message === "string" ? rec.message : "", typeof rec.code === "string" ? rec.code : ""]
        .map((s) => s.trim())
        .filter(Boolean);
      if (bits.length) return bits.join(" ");
    }
    if (typeof parsed.message === "string" && parsed.message.trim()) return parsed.message;
  } catch {
    // Keep a short sanitized body below.
  }
  const trimmed = body.replace(/\s+/g, " ").trim();
  return trimmed ? `http_${status}:${sanitizeDebug(trimmed)}` : `http_${status}`;
}

function parseIpv4(host: string): number[] | null {
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return null;
  const parts = host.split(".").map((p) => Number(p));
  if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return parts;
}

function isBlockedIpv4(parts: number[]): boolean {
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function isBlockedIpv6(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "::" || h === "::1") return true;
  if (h.startsWith("fe80:") || h.startsWith("fec0:") || h.startsWith("fc") || h.startsWith("fd")) return true;
  const mapped = h.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (mapped) {
    const parts = parseIpv4(mapped[1]);
    return !parts || isBlockedIpv4(parts);
  }
  return false;
}

const BLOCKED_HOST_EXACT = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata",
  "metadata.internal",
  "metadata.google.internal",
  "metadata.goog",
  "kubernetes.default",
  "kubernetes.default.svc",
]);

function isBlockedHostname(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (!h) return true;
  if (BLOCKED_HOST_EXACT.has(h)) return true;
  if (h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".intranet") || h.endsWith(".corp")) {
    return true;
  }
  const ipv4 = parseIpv4(h);
  if (ipv4) return isBlockedIpv4(ipv4);
  if (h.includes(":")) return isBlockedIpv6(h);
  return false;
}

/**
 * SSRF guard for gateway `data[].url` follow-ups.
 * Enforced: HTTPS only; no userinfo; no private/link-local/metadata/loopback
 * hostnames or IP literals; no credentials forwarded; caller must re-validate
 * each redirect and cap size. DNS rebinding to a private address after a
 * public hostname lookup is not independently resolved in this Worker.
 */
export function assertSafeHttpsImageUrl(urlString: string): URL {
  let url: URL;
  try {
    url = new URL(urlString);
  } catch {
    throw new CompatibleImageError("Only HTTPS image URLs from public hosts are supported.");
  }
  if (url.protocol !== "https:") {
    throw new CompatibleImageError("Only HTTPS image URLs from public hosts are supported.");
  }
  if (url.username || url.password) {
    throw new CompatibleImageError("Only HTTPS image URLs from public hosts are supported.");
  }
  if (isBlockedHostname(url.hostname)) {
    throw new CompatibleImageError("Only HTTPS image URLs from public hosts are supported.");
  }
  return url;
}

export function firstCompatibleImageRef(payload: unknown): { kind: "b64" | "url"; value: string } {
  if (!payload || typeof payload !== "object") {
    throw new CompatibleImageError(`unexpected_model_result:${describeShape(payload)}`);
  }
  const data = (payload as Record<string, unknown>).data;
  if (!Array.isArray(data) || !data[0] || typeof data[0] !== "object") {
    throw new CompatibleImageError(`unexpected_model_result:${describeShape(payload)}`);
  }
  const first = data[0] as Record<string, unknown>;
  if (typeof first.b64_json === "string" && first.b64_json.trim()) {
    return { kind: "b64", value: first.b64_json.trim() };
  }
  if (typeof first.url === "string" && first.url.trim()) {
    return { kind: "url", value: first.url.trim() };
  }
  throw new CompatibleImageError(`unexpected_model_result:${describeShape(payload)}`);
}

async function fetchSafeHttpsImage(urlString: string): Promise<Uint8Array> {
  let current = assertSafeHttpsImageUrl(urlString);
  for (let hop = 0; hop <= COMPAT_IMAGE_URL_MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), COMPAT_REQUEST_TIMEOUT_MS);
    let resp: Response;
    try {
      resp = await fetch(current.toString(), {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: { Accept: "image/*,*/*;q=0.8" },
      });
    } catch (err) {
      clearTimeout(timer);
      const raw = rawErrorText(err);
      if (/abort/i.test(raw)) throw new CompatibleImageError("timeout");
      throw new CompatibleImageError(raw);
    }
    clearTimeout(timer);
    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get("Location");
      if (!loc) throw new CompatibleImageError("Only HTTPS image URLs from public hosts are supported.");
      let next: URL;
      try {
        next = new URL(loc, current);
      } catch {
        throw new CompatibleImageError("Only HTTPS image URLs from public hosts are supported.");
      }
      current = assertSafeHttpsImageUrl(next.toString());
      continue;
    }
    if (!resp.ok) {
      throw new CompatibleImageError(`http_${resp.status}`, resp.status);
    }
    const declared = resp.headers.get("content-length");
    if (declared && Number(declared) > COMPAT_IMAGE_URL_MAX_BYTES) {
      throw new CompatibleImageError("The image model returned an image that is larger than this preview allows.");
    }
    const buf = new Uint8Array(await resp.arrayBuffer());
    if (buf.byteLength > COMPAT_IMAGE_URL_MAX_BYTES) {
      throw new CompatibleImageError("The image model returned an image that is larger than this preview allows.");
    }
    return buf;
  }
  throw new CompatibleImageError("Only HTTPS image URLs from public hosts are supported.");
}

async function bytesFromCompatiblePayload(payload: unknown): Promise<Uint8Array> {
  const ref = firstCompatibleImageRef(payload);
  if (ref.kind === "b64") return fromBase64(ref.value);
  return fetchSafeHttpsImage(ref.value);
}

async function runCompatibleGenerate(
  env: Env,
  prompt: string,
): Promise<{ raw: Uint8Array; model_id: string; usage?: ImageUsage }> {
  const apiKey = compatibleApiKey(env);
  if (!prompt.trim()) throw new Error("Describe a character you have the right to request, or choose a file.");
  const model = imageModel(env);
  const url = generationsUrl(imageBaseUrl(env));
  const body = buildCompatibleGenerationsBody(model, prompt);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), COMPAT_REQUEST_TIMEOUT_MS);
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
    if (/abort/i.test(raw)) throw new CompatibleImageError("timeout");
    throw new CompatibleImageError(raw);
  }
  const text = await resp.text();
  clearTimeout(timer);
  if (!resp.ok) {
    throw new CompatibleImageError(parseCompatibleErrorMessage(text, resp.status), resp.status);
  }
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new CompatibleImageError("unexpected_model_result:non_json", resp.status);
  }
  const modelFromResp =
    payload && typeof payload === "object" && typeof (payload as Record<string, unknown>).model === "string"
      ? String((payload as Record<string, unknown>).model)
      : model;
  const raw = await bytesFromCompatiblePayload(payload);
  return { raw, model_id: modelFromResp, usage: extractImageUsage(payload) };
}

async function runCompatibleEdit(
  env: Env,
  prompt: string,
  image: { bytes: Uint8Array; type: string; filename?: string },
): Promise<{ raw: Uint8Array; model_id: string; usage?: ImageUsage }> {
  const apiKey = compatibleApiKey(env);
  if (!prompt.trim()) throw new Error("Describe a character you have the right to request, or choose a file.");
  const model = imageModel(env);
  const url = editsUrl(imageBaseUrl(env));
  const encoded = encodeMultipart(buildCompatibleEditsFields(model, prompt, image));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), COMPAT_REQUEST_TIMEOUT_MS);
  let resp: Response;
  try {
    resp = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": encoded.contentType,
      },
      body: encoded.body,
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    const raw = rawErrorText(err);
    if (/abort/i.test(raw)) throw new CompatibleImageError("timeout");
    throw new CompatibleImageError(raw);
  }
  const text = await resp.text();
  clearTimeout(timer);
  if (!resp.ok) {
    throw new CompatibleImageError(parseCompatibleErrorMessage(text, resp.status), resp.status);
  }
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new CompatibleImageError("unexpected_model_result:non_json", resp.status);
  }
  const modelFromResp =
    payload && typeof payload === "object" && typeof (payload as Record<string, unknown>).model === "string"
      ? String((payload as Record<string, unknown>).model)
      : model;
  const raw = await bytesFromCompatiblePayload(payload);
  return { raw, model_id: modelFromResp, usage: extractImageUsage(payload) };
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
  if (isCompatibleOutputFlagged(raw)) {
    return new Error(OUTPUT_FLAGGED_USER_MESSAGE);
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

export const WEBP_OLD_INPUT_CAP_MESSAGE =
  "This WebP image is larger than the model input cap. Try a PNG or JPEG, or a smaller WebP.";

export async function prepareReference(buf: Uint8Array): Promise<{ bytes: Uint8Array; type: string }> {
  const kind = sniffImage(buf);
  if (kind === "jpeg") {
    let rgba: RgbaImage;
    try {
      rgba = await decodeJpegToRgbaWasm(buf);
    } catch (err) {
      const detail = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      console.error("jpeg decode failed", detail);
      throw new Error(JPEG_UNREADABLE_MESSAGE);
    }
    const fitted = fitInside(rgba, REF_MAX, REF_MAX, false);
    return { bytes: encodePng(fitted), type: "image/png" };
  }
  const decoded = tryDecodeImage(buf);
  if (decoded) {
    const fitted = fitInside(decoded, REF_MAX, REF_MAX, false);
    return { bytes: encodePng(fitted), type: "image/png" };
  }
  if (kind === "webp") {
    if (isAnimatedWebp(buf)) {
      throw new Error(WEBP_ANIMATED_MESSAGE);
    }
    let rgba: RgbaImage;
    try {
      rgba = await decodeWebpToRgba(buf);
    } catch (err) {
      const detail = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      console.error("webp decode failed", detail);
      throw new Error(WEBP_UNREADABLE_MESSAGE);
    }
    const fitted = fitInside(rgba, REF_MAX, REF_MAX, false);
    return { bytes: encodePng(fitted), type: "image/png" };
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

async function decodeGenerated(bytes: Uint8Array): Promise<RgbaImage> {
  const kind = sniffImage(bytes);
  if (kind === "png") return decodePng(bytes);
  if (kind === "jpeg") return decodeJpegToRgbaWasm(bytes);
  // Some model bindings return raw PNG without a sniffed prefix issue; try PNG then JPEG wasm.
  try {
    return decodePng(bytes);
  } catch {
    return decodeJpegToRgbaWasm(bytes);
  }
}

export async function generateLiveSkin(env: Env, input: LiveGenerateInput): Promise<LiveGenerateResult> {
  const provider = selectImageProvider(env);
  if (provider === "none") throw new Error("model_unavailable");

  // Compatible remix is still blocked: the documented edits API is a single
  // photo/drawing `image` field, and a workshop UV atlas is a poor fit without
  // inventing extra fields. Image uses POST /images/edits (multipart).
  if (provider === "compatible" && input.source === "remix") {
    throw new Error(IMAGE_REMIX_UNAVAILABLE);
  }

  const refs: Array<{ bytes: Uint8Array; type: string; name: string }> = [];
  let template64: RgbaImage | null = null;
  let preparedImage: { bytes: Uint8Array; type: string } | null = null;

  if (input.template) {
    template64 = decodePng(input.template);
  }
  if (input.source === "image") {
    if (!input.upload) throw new Error("Choose a supported image before you generate.");
    preparedImage = await prepareReference(input.upload);
  }
  // Flux-only image/remix still send a UV template plus the user/workshop image.
  if (provider !== "compatible") {
    if (input.source === "remix") {
      if (!input.remixSkin) throw new Error("A workshop look is required to remix.");
      if (input.template) {
        refs.push({ bytes: await loadTemplateImage(input.template, TEMPLATE_SIZE), type: "image/png", name: "uv-template.png" });
      }
      const decoded = decodePng(input.remixSkin);
      const upscaled = resizeNearest(decoded, TEMPLATE_SIZE, TEMPLATE_SIZE);
      refs.push({ bytes: encodePng(upscaled), type: "image/png", name: "remix-source.png" });
    } else if (input.source === "image") {
      if (input.template) {
        refs.push({ bytes: await loadTemplateImage(input.template, TEMPLATE_SIZE), type: "image/png", name: "uv-template.png" });
      }
      refs.push({ ...preparedImage!, name: referenceFilename(preparedImage!.type) });
    }
  } else if (input.source === "image" && preparedImage) {
    // Compatible edits: one user image only. Do not attach a UV template.
    refs.push({ ...preparedImage, name: referenceFilename(preparedImage.type) });
  }
  // source=text sends JSON to /images/generations. source=image sends multipart to /images/edits.

  let raw: Uint8Array;
  let modelId: string;
  let usage: ImageUsage | undefined;
  let fallback = false;
  let preferPack = input.source === "text" || (provider === "compatible" && input.source === "image");

  if (provider === "compatible") {
    try {
      const ran = input.source === "image"
        ? await runCompatibleEdit(env, buildCompatibleImagePrompt(input), preparedImage!)
        : await runCompatibleGenerate(env, buildPrompt(input));
      raw = ran.raw;
      modelId = ran.model_id;
      usage = ran.usage;
      preferPack = true;
    } catch (err) {
      if (err instanceof CompatibleImageError && isTransientOpenAiFailure(err.status, err.message) && hasWorkersAi(env)) {
        const prompt = input.source === "image" ? buildCompatibleImagePrompt(input) : buildPrompt(input);
        const ran = await runPreferredModel(env, prompt, refs, true);
        raw = ran.raw;
        modelId = ran.model_id;
        fallback = true;
        preferPack = true;
      } else if (err instanceof CompatibleImageError) {
        throw compatiblePublicError(err);
      } else {
        throw err;
      }
    }
  } else {
    const ran = await runPreferredModel(env, buildPrompt(input), refs, input.source === "text");
    raw = ran.raw;
    modelId = ran.model_id;
  }

  const generated = await decodeGenerated(raw);
  // Persist the raw model PNG on every live attempt (success and failure) so
  // mid-ctrl can compare gateway paint quality with the accepted 64×64 skin.
  // Never persist the user upload here.
  await persistGeneratedModelOutput(env.BUCKET, input.jobId, generated);
  if (input.afterRawPersisted) await input.afterRawPersisted();
  // preferPack means packing a clearly single front-view figure is allowed as
  // a last resort. convertModelImageToSkin must still accept a UV atlas, a
  // slightly messy atlas, or a composed sheet that contains a UV region as
  // method "uv", including when this flag is set.
  try {
    const converted = imageToSkin(generated, input.model, template64, { preferPack });
    return {
      png: converted.png,
      method: converted.method,
      model_id: modelId,
      uv_score: converted.score,
      usage,
      fallback: fallback || undefined,
    };
  } catch (err) {
    await persistFailedModelOutput(env.BUCKET, input.jobId, generated, err);
    throw err;
  }
}

/** Raw model output (not the user upload) on success and failure. Parallel to failed-generated/. */
export const GENERATED_PREFIX = "generated/";
export const FAILED_GENERATED_PREFIX = "failed-generated/";

/** Persist the raw *model* PNG under generated/<job_id>.png. Never the user upload. */
export async function persistGeneratedModelOutput(
  bucket: R2Bucket | undefined,
  jobId: string | undefined,
  generated: RgbaImage,
): Promise<void> {
  if (!bucket || !jobId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(jobId)) {
    return;
  }
  try {
    await bucket.put(`${GENERATED_PREFIX}${jobId}.png`, encodePng(generated), {
      httpMetadata: { contentType: "image/png" },
    });
  } catch (persistErr) {
    const detail = persistErr instanceof Error ? persistErr.message : "error";
    if (/secret|api[_-]?key|bearer|token|password|authorization/i.test(detail)) {
      console.error("generated persist failed");
    } else {
      console.error("generated persist failed", detail);
    }
  }
}

/** Persist a failed *model* image (and packed attempt) under the job id. Never the user upload. */
export async function persistFailedModelOutput(
  bucket: R2Bucket | undefined,
  jobId: string | undefined,
  generated: RgbaImage,
  err: unknown,
): Promise<void> {
  if (!bucket || !jobId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(jobId)) {
    return;
  }
  try {
    const generatedPng = err instanceof PackingFailure ? err.generatedPng : encodePng(generated);
    await bucket.put(`${FAILED_GENERATED_PREFIX}${jobId}.png`, generatedPng, {
      httpMetadata: { contentType: "image/png" },
    });
    if (err instanceof PackingFailure && err.packedPng.byteLength > 0) {
      await bucket.put(`${FAILED_GENERATED_PREFIX}${jobId}-packed.png`, err.packedPng, {
        httpMetadata: { contentType: "image/png" },
      });
    }
    const meta = err instanceof PackingFailure
      ? err.diagnostics
      : { generated_width: generated.width, generated_height: generated.height };
    console.error("packing failed", JSON.stringify(meta));
  } catch (persistErr) {
    const detail = persistErr instanceof Error ? persistErr.message : "error";
    if (/secret|api[_-]?key|bearer|token|password|authorization/i.test(detail)) {
      console.error("failed generated persist failed");
    } else {
      console.error("failed generated persist failed", detail);
    }
  }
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
  if (isCompatibleOutputFlagged(msg)) return OUTPUT_FLAGGED_USER_MESSAGE;
  return msg;
}
