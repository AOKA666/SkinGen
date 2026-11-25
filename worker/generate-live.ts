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
import { type Env, hasWorkersAi } from "./types";

/** Current official Cloudflare Workers AI FLUX.2 [klein] image model (docs, 2026-11-25). */
export const WORKERS_AI_IMAGE_MODEL = "@cf/black-forest-labs/flux-2-klein-4b";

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
}

export interface LiveGenerateResult {
  png: Uint8Array;
  method: PackMethod;
  model_id: typeof WORKERS_AI_IMAGE_MODEL;
  uv_score: number;
}

const LAYOUT_INSTRUCTIONS = `You are painting a wearable Minecraft Java Edition player skin texture.

The output MUST be a square texture-map in the standard 64×64 UV layout (you may draw it at higher resolution, but keep the same island positions). Do NOT draw a portrait, a standing character, a scene, a logo, or a single face stretched across the whole square.

Standard UV islands (coordinates in 64×64 texture space):
- Head: top (8,0) 8×8, bottom (16,0) 8×8, right (0,8) 8×8, front (8,8) 8×8, left (16,8) 8×8, back (24,8) 8×8.
- Body (torso): top (20,16) 8×4, bottom (28,16) 8×4, right (16,20) 4×12, front (20,20) 8×12, left (28,20) 4×12, back (32,20) 8×12.
- Right leg: top (4,16) 4×4, bottom (8,16) 4×4, right (0,20) 4×12, front (4,20) 4×12, left (8,20) 4×12, back (12,20) 4×12.
- Right arm and left arm/leg follow the same official 64×64 Minecraft layout.
- Unused gaps stay empty or transparent. No text, watermark, or real-world photograph filling the canvas.
- Sharp pixel art, limited palette, readable when scaled to 64×64.`;

function armNote(model: SkinModel): string {
  return model === "slim"
    ? "Use the Slim (3-pixel-wide) arm UV, not 4-pixel Classic arms."
    : "Use Classic (4-pixel-wide) arms.";
}

function buildPrompt(input: LiveGenerateInput): string {
  const character = input.prompt.trim()
    ? `Character to paint onto the UV islands: ${input.prompt.trim()}`
    : "Paint a distinctive original character onto the UV islands.";
  if (input.source === "text") {
    return [
      LAYOUT_INSTRUCTIONS,
      armNote(input.model),
      "Image 0 is a blank Minecraft skin UV template. Paint the character onto those exact UV islands. Keep the island positions.",
      character,
    ].join("\n");
  }
  if (input.source === "image") {
    return [
      LAYOUT_INSTRUCTIONS,
      armNote(input.model),
      "Image 0 is a blank Minecraft skin UV template. Image 1 is a reference photo or drawing the user has the right to use.",
      "Map the appearance, colors, and clothing of the subject in image 1 onto the UV islands of image 0.",
      "Do not paste the photo as a centered portrait. Do not stretch image 1 across the whole square.",
      character,
    ].join("\n");
  }
  return [
    LAYOUT_INSTRUCTIONS,
    armNote(input.model),
    "Image 0 is an existing Minecraft skin in the correct UV layout. Remix it into a fresh variation: keep the UV island positions, change palette and details.",
    "Do not turn it into a portrait or a standing figure.",
    character,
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
    .replace(/-----BEGIN[\s\S]+?-----END [^-]+-----/g, "[omitted]")
    .slice(0, 240);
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

async function runModel(env: Env, prompt: string, images: Array<{ bytes: Uint8Array; type: string; name: string }>): Promise<Uint8Array> {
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
  const stream = new Response(encoded.body).body;
  if (!stream) throw new Error("The image model could not finish this request. Try again in a moment.");
  let resp: unknown;
  try {
    resp = await env.AI.run(WORKERS_AI_IMAGE_MODEL, {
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
  if (!hasWorkersAi(env)) throw new Error("model_unavailable");
  const refs: Array<{ bytes: Uint8Array; type: string; name: string }> = [];
  let template64: RgbaImage | null = null;

  if (input.template) {
    template64 = decodePng(input.template);
  }
  if (input.source === "remix") {
    if (!input.remixSkin) throw new Error("A workshop look is required to remix.");
    const prepared = prepareReference(input.remixSkin);
    refs.push({ ...prepared, name: "remix-source.png" });
  } else if (input.source === "image") {
    if (!input.upload) throw new Error("Choose a supported image before you generate.");
    if (input.template) {
      refs.push({ bytes: await loadTemplateImage(input.template, TEMPLATE_SIZE), type: "image/png", name: "uv-template.png" });
    }
    const prepared = prepareReference(input.upload);
    refs.push({ ...prepared, name: "reference.png" });
  }
  // source=text sends prompt/width/height only (official Workers AI example). The template is still used as the UV mask after the model returns.

  const raw = await runModel(env, buildPrompt(input), refs);
  const generated = decodeGenerated(raw);
  const converted = imageToSkin(generated, input.model, template64);
  return {
    png: converted.png,
    method: converted.method,
    model_id: WORKERS_AI_IMAGE_MODEL,
    uv_score: converted.score,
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
