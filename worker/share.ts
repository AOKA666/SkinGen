import type { SkinModel } from "../contracts/types";
import { confirmedProductionOrigin } from "../shared/site-origin";
import { buildMcpack } from "./mcpack";
import { fromBase64, isPng, readPngSize } from "./png";
import { apiError, countRecent, ensureSubject, ipHash, json, recordRate, withCookies } from "./session";
import { resolveSubject } from "./auth";
import type { Env } from "./types";

export const SHARE_ID_RE = /^[A-Za-z0-9]{8,16}$/;
const SHARE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz";
const SHARE_ID_LENGTH = 8;
const SHARE_RATE_PER_HOUR = 30;
const MAX_SKIN_PNG_BYTES = 256 * 1024;
const MAX_CARD_PNG_BYTES = 1024 * 1024;

type ExecutionCtxLike = { waitUntil(promise: Promise<unknown>): void };

export type SharedSkinRow = {
  share_id: string;
  job_id: string | null;
  subject_id: string | null;
  model: string;
  title: string | null;
  skin_asset_key: string;
  card_asset_key: string | null;
  status: string;
  view_count: number;
  download_count: number;
  created_at: string;
};

export type ShareOgMeta = {
  id: string;
  title: string | null;
  model: SkinModel;
  hasCard: boolean;
};

function nowIso(): string {
  return new Date().toISOString();
}

function hoursAgoIso(hours: number): string {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}

export function generateShareId(): string {
  const bytes = new Uint8Array(SHARE_ID_LENGTH);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < SHARE_ID_LENGTH; i++) {
    out += SHARE_ALPHABET[bytes[i]! % SHARE_ALPHABET.length];
  }
  return out;
}

export function sanitizeShareTitle(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return cleaned || null;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function shareOrigin(env: Env, request?: Request): string {
  const prod = confirmedProductionOrigin(env.SITE_URL);
  if (prod) return prod;
  if (request) {
    try {
      return new URL(request.url).origin;
    } catch {
      /* ignore */
    }
  }
  return "https://skingenerator.site";
}

function shareDto(row: {
  share_id: string;
  model: string;
  title: string | null;
  card_asset_key: string | null;
  view_count?: number;
  download_count?: number;
  created_at: string;
}, origin: string) {
  const id = row.share_id;
  const path = `/s/${id}`;
  return {
    id,
    path,
    url: `${origin}${path}`,
    model: (row.model === "slim" ? "slim" : "classic") as SkinModel,
    title: row.title || null,
    skin_url: `/api/share/${id}/skin.png`,
    card_url: row.card_asset_key ? `/api/share/${id}/card.png` : `/api/share/${id}/skin.png`,
    mcpack_url: `/api/share/${id}/mcpack`,
    view_count: typeof row.view_count === "number" ? row.view_count : 0,
    download_count: typeof row.download_count === "number" ? row.download_count : 0,
    created_at: row.created_at,
  };
}

function decodeBase64Payload(raw: string): Uint8Array | null {
  try {
    const cleaned = raw.includes(",") ? raw.slice(raw.indexOf(",") + 1) : raw;
    if (!cleaned || cleaned.length > MAX_CARD_PNG_BYTES * 2) return null;
    return fromBase64(cleaned);
  } catch {
    return null;
  }
}

export async function handleCreateShare(request: Request, env: Env): Promise<Response> {
  const guest = await resolveSubject(env, request);
  const ip = await ipHash(env, request);
  const now = nowIso();
  await ensureSubject(env, guest, ip, now);

  if (!env.BUCKET) {
    return withCookies(apiError(500, "internal_error", "Share storage is not bound in this environment."), guest.setCookie);
  }

  let jobId: string | null = null;
  let model: SkinModel = "classic";
  let title: string | null = null;
  let pngB64: string | null = null;
  let cardB64: string | null = null;

  try {
    const body = (await request.json()) as Record<string, unknown>;
    jobId = typeof body.job_id === "string" && body.job_id.trim() ? body.job_id.trim() : null;
    model = body.model === "slim" ? "slim" : "classic";
    title = sanitizeShareTitle(body.title);
    pngB64 = typeof body.png_base64 === "string" ? body.png_base64 : null;
    cardB64 = typeof body.card_base64 === "string" ? body.card_base64 : null;
  } catch {
    return withCookies(apiError(400, "invalid_input", "The share request could not be read."), guest.setCookie);
  }

  const origin = shareOrigin(env, request);

  // Reuse an existing active share link when sharing the same unmodified job.
  if (jobId && !pngB64) {
    const existing = await env.DB.prepare(
      `SELECT share_id, model, title, card_asset_key, view_count, download_count, created_at
         FROM shared_skins
        WHERE job_id = ? AND subject_id = ? AND status = 'active'
        ORDER BY created_at DESC
        LIMIT 1`,
    )
      .bind(jobId, guest.subjectId)
      .first<SharedSkinRow>();
    if (existing) {
      return withCookies(json({ ok: true, share: shareDto(existing, origin), reused: true }), guest.setCookie);
    }
  }

  const recentShares = await countRecent(env, ip, "share", hoursAgoIso(1));
  if (recentShares >= SHARE_RATE_PER_HOUR) {
    return withCookies(apiError(429, "rate_limited", "Too many shared links created this hour. Try again later."), guest.setCookie);
  }

  let skinBytes: Uint8Array | null = null;
  let verifiedJobId: string | null = null;

  if (pngB64) {
    const bytes = decodeBase64Payload(pngB64);
    if (!bytes || bytes.byteLength > MAX_SKIN_PNG_BYTES || !isPng(bytes)) {
      return withCookies(apiError(400, "invalid_input", "Sharing requires a valid 64×64 PNG skin."), guest.setCookie);
    }
    const size = readPngSize(bytes);
    if (!size || size.width !== 64 || size.height !== 64) {
      return withCookies(apiError(400, "invalid_input", "Sharing requires a standard 64×64 PNG skin."), guest.setCookie);
    }
    skinBytes = bytes;
    if (jobId) {
      const own = await env.DB.prepare(
        `SELECT job_id FROM jobs WHERE job_id = ? AND subject_id = ? AND job_status = 'succeeded' LIMIT 1`,
      )
        .bind(jobId, guest.subjectId)
        .first<{ job_id: string }>();
      if (own) verifiedJobId = own.job_id;
    }
  } else if (jobId) {
    const jobRow = await env.DB.prepare(
      `SELECT job_id, output_asset_key, job_status, model, expires_at, output_moderation_verdict
         FROM jobs
        WHERE job_id = ? AND subject_id = ?
        LIMIT 1`,
    )
      .bind(jobId, guest.subjectId)
      .first<{
        job_id: string;
        output_asset_key: string | null;
        job_status: string;
        model: string;
        expires_at: string | null;
        output_moderation_verdict: string | null;
      }>();
    if (!jobRow || jobRow.job_status !== "succeeded") {
      return withCookies(apiError(404, "not_found", "There is no finished skin to share."), guest.setCookie);
    }
    if (jobRow.expires_at && new Date(jobRow.expires_at).getTime() <= Date.now()) {
      return withCookies(apiError(404, "not_found", "This skin has expired and can no longer be shared."), guest.setCookie);
    }
    if (jobRow.output_moderation_verdict === "block") {
      return withCookies(apiError(403, "content_blocked", "This skin cannot be shared publicly."), guest.setCookie);
    }
    if (jobRow.model === "slim" || jobRow.model === "classic") model = jobRow.model;
    if (jobRow.output_asset_key) {
      const obj = await env.BUCKET.get(jobRow.output_asset_key);
      if (obj) skinBytes = new Uint8Array(await obj.arrayBuffer());
    }
    if (!skinBytes) {
      return withCookies(apiError(404, "not_found", "The skin file is no longer available."), guest.setCookie);
    }
    verifiedJobId = jobRow.job_id;
  } else {
    return withCookies(apiError(400, "invalid_input", "Provide a job_id or a 64×64 PNG to share."), guest.setCookie);
  }

  let cardBytes: Uint8Array | null = null;
  if (cardB64) {
    const bytes = decodeBase64Payload(cardB64);
    if (bytes && bytes.byteLength <= MAX_CARD_PNG_BYTES && isPng(bytes)) {
      const size = readPngSize(bytes);
      if (size && size.width >= 64 && size.height >= 64 && size.width <= 1600 && size.height <= 1600) {
        cardBytes = bytes;
      }
    }
  }

  // Generate a collision-free short share ID.
  let shareId = "";
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = generateShareId();
    const exists = await env.DB.prepare(`SELECT 1 FROM shared_skins WHERE share_id = ? LIMIT 1`).bind(candidate).first();
    if (!exists) {
      shareId = candidate;
      break;
    }
  }
  if (!shareId) {
    return withCookies(apiError(500, "internal_error", "Could not allocate a share link. Please try again."), guest.setCookie);
  }

  const skinKey = `shared/${shareId}.png`;
  const cardKey = cardBytes ? `shared/${shareId}-card.png` : null;

  await env.BUCKET.put(skinKey, skinBytes, { httpMetadata: { contentType: "image/png" } });
  if (cardKey && cardBytes) {
    await env.BUCKET.put(cardKey, cardBytes, { httpMetadata: { contentType: "image/png" } });
  }

  await env.DB.prepare(
    `INSERT INTO shared_skins (
       share_id, job_id, subject_id, model, title, skin_asset_key, card_asset_key, status, view_count, download_count, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 0, 0, ?)`,
  )
    .bind(shareId, verifiedJobId, guest.subjectId, model, title, skinKey, cardKey, now)
    .run();
  await recordRate(env, ip, guest.subjectId, "share", now);

  return withCookies(
    json({
      ok: true,
      share: shareDto(
        {
          share_id: shareId,
          model,
          title,
          card_asset_key: cardKey,
          view_count: 0,
          download_count: 0,
          created_at: now,
        },
        origin,
      ),
    }),
    guest.setCookie,
  );
}

async function loadActiveShare(env: Env, shareId: string): Promise<SharedSkinRow | null> {
  if (!SHARE_ID_RE.test(shareId)) return null;
  return env.DB.prepare(
    `SELECT share_id, job_id, subject_id, model, title, skin_asset_key, card_asset_key, status, view_count, download_count, created_at
       FROM shared_skins
      WHERE share_id = ? AND status = 'active'
      LIMIT 1`,
  )
    .bind(shareId)
    .first<SharedSkinRow>();
}

export async function handleGetShareMeta(
  env: Env,
  shareId: string,
  request: Request,
  ctx?: ExecutionCtxLike,
): Promise<Response> {
  const row = await loadActiveShare(env, shareId);
  if (!row) return apiError(404, "not_found", "This shared skin is unavailable.");

  const bump = env.DB.prepare(`UPDATE shared_skins SET view_count = view_count + 1 WHERE share_id = ?`)
    .bind(shareId)
    .run()
    .catch(() => undefined);
  if (ctx?.waitUntil) ctx.waitUntil(bump);
  else await bump;

  return json({
    ok: true,
    share: shareDto({ ...row, view_count: row.view_count + 1 }, shareOrigin(env, request)),
  });
}

export async function handleGetShareSkin(
  env: Env,
  shareId: string,
  url: URL,
  ctx?: ExecutionCtxLike,
): Promise<Response> {
  const row = await loadActiveShare(env, shareId);
  if (!row || !env.BUCKET) return apiError(404, "not_found", "This shared skin is unavailable.");
  const obj = await env.BUCKET.get(row.skin_asset_key);
  if (!obj) return apiError(404, "not_found", "The skin file is no longer available.");
  const bytes = new Uint8Array(await obj.arrayBuffer());
  const isDownload = url.searchParams.get("download") === "1";
  if (isDownload) {
    const bump = env.DB.prepare(`UPDATE shared_skins SET download_count = download_count + 1 WHERE share_id = ?`)
      .bind(shareId)
      .run()
      .catch(() => undefined);
    if (ctx?.waitUntil) ctx.waitUntil(bump);
    else await bump;
  }
  const headers: Record<string, string> = {
    "content-type": "image/png",
    "cache-control": "public, max-age=31536000, immutable",
    "x-watermark": "false",
  };
  if (isDownload) {
    headers["content-disposition"] = `attachment; filename="skingen-${shareId}.png"`;
  }
  return new Response(bytes, { headers });
}

export async function handleGetShareCard(env: Env, shareId: string): Promise<Response> {
  const row = await loadActiveShare(env, shareId);
  if (!row || !env.BUCKET) return apiError(404, "not_found", "This shared skin is unavailable.");
  const key = row.card_asset_key || row.skin_asset_key;
  const obj = await env.BUCKET.get(key);
  if (!obj) return apiError(404, "not_found", "Preview image unavailable.");
  const bytes = new Uint8Array(await obj.arrayBuffer());
  return new Response(bytes, {
    headers: {
      "content-type": "image/png",
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
}

export async function handleGetShareMcpack(
  env: Env,
  shareId: string,
  ctx?: ExecutionCtxLike,
): Promise<Response> {
  const row = await loadActiveShare(env, shareId);
  if (!row || !env.BUCKET) return apiError(404, "not_found", "This shared skin is unavailable.");
  const obj = await env.BUCKET.get(row.skin_asset_key);
  if (!obj) return apiError(404, "not_found", "The skin file is no longer available.");
  const png = new Uint8Array(await obj.arrayBuffer());
  const model: SkinModel = row.model === "slim" ? "slim" : "classic";
  const mcpack = buildMcpack(png, model, row.title || "SkinGen skin");

  const bump = env.DB.prepare(`UPDATE shared_skins SET download_count = download_count + 1 WHERE share_id = ?`)
    .bind(shareId)
    .run()
    .catch(() => undefined);
  if (ctx?.waitUntil) ctx.waitUntil(bump);
  else await bump;

  return new Response(new Uint8Array(mcpack), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="skingen-${shareId}.mcpack"`,
      "cache-control": "public, max-age=3600",
      "x-watermark": "false",
    },
  });
}

export async function loadShareOgMeta(env: Env, shareId: string): Promise<ShareOgMeta | null> {
  if (!SHARE_ID_RE.test(shareId) || !env.DB) return null;
  try {
    const row = await env.DB.prepare(
      `SELECT share_id, title, model, card_asset_key FROM shared_skins WHERE share_id = ? AND status = 'active' LIMIT 1`,
    )
      .bind(shareId)
      .first<{ share_id: string; title: string | null; model: string; card_asset_key: string | null }>();
    if (!row) return null;
    return {
      id: row.share_id,
      title: row.title,
      model: row.model === "slim" ? "slim" : "classic",
      hasCard: Boolean(row.card_asset_key),
    };
  } catch {
    return null;
  }
}

export function injectShareMetaIntoHtml(html: string, origin: string, meta: ShareOgMeta): string {
  const displayTitle = meta.title ? `${meta.title} — Minecraft Skin | SkinGen` : "Shared Minecraft Skin | SkinGen";
  const modelLabel = meta.model === "slim" ? "Slim (3px)" : "Classic (4px)";
  const description = `Preview this ${modelLabel} Minecraft skin in 3D, edit pixels, or download the clean 64×64 PNG & .mcpack on SkinGen.`;
  const pageUrl = `${origin}/s/${meta.id}`;
  const imageUrl = meta.hasCard ? `${origin}/api/share/${meta.id}/card.png` : `${origin}/api/share/${meta.id}/skin.png`;
  const esc = escapeHtmlAttr;

  let out = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${esc(displayTitle)}</title>`);
  out = out.replace(/<meta[^>]*name=["']description["'][^>]*>/gi, "");
  out = out.replace(/<meta[^>]*name=["']robots["'][^>]*>/gi, "");
  out = out.replace(/<link[^>]*rel=["']canonical["'][^>]*>/gi, "");
  out = out.replace(/<meta[^>]*property=["']og:(?:title|description|url|image|type)["'][^>]*>/gi, "");
  out = out.replace(/<meta[^>]*name=["']twitter:(?:card|title|description|image)["'][^>]*>/gi, "");

  const tags = [
    `<meta name="description" content="${esc(description)}" />`,
    `<meta name="robots" content="noindex, follow" />`,
    `<link rel="canonical" href="${esc(pageUrl)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${esc(displayTitle)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:url" content="${esc(pageUrl)}" />`,
    `<meta property="og:image" content="${esc(imageUrl)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(displayTitle)}" />`,
    `<meta name="twitter:description" content="${esc(description)}" />`,
    `<meta name="twitter:image" content="${esc(imageUrl)}" />`,
  ].join("\n  ");

  return out.replace("</head>", `  ${tags}\n  </head>`);
}
