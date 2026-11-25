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
}

export interface LiveGenerateResult {
  png: Uint8Array;
  method: PackMethod;
  model_id: typeof WORKERS_AI_IMAGE_MODEL | typeof WORKERS_AI_IMAGE_MODEL_9B;
  uv_score: number;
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
  const stream = new Response(encoded.body).body;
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
  if (!hasWorkersAi(env)) throw new Error("model_unavailable");
  const refs: Array<{ bytes: Uint8Array; type: string; name: string }> = [];
  let template64: RgbaImage | null = null;

  if (input.template) {
    template64 = decodePng(input.template);
  }
  if (input.source === "remix") {
    if (!input.remixSkin) throw new Error("A workshop look is required to remix.");
    // Same two-image layout as the working image path: blank UV template, then the workshop look.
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
  // source=text sends prompt/width/height only. The blank template is not a model input on this path; the front-view result is packed onto official islands after the model returns.

  const ran = await runPreferredModel(env, buildPrompt(input), refs, input.source === "text");
  const generated = decodeGenerated(ran.raw);
  // Text path asks for a front-view character and is always packed onto official islands.
  // Image/remix still prefer a real UV atlas when the output actually looks official.
  const converted = imageToSkin(generated, input.model, template64, { preferPack: input.source === "text" });
  return {
    png: converted.png,
    method: converted.method,
    model_id: ran.model_id,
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
