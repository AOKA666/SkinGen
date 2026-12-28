import { parts, rect, type PartKey } from "@shared/param-skin/uv";
import type { SkinModel } from "@contracts/types";
import { apiErrorMessage, ApiError } from "./api";
import { track } from "./site-events";

export type SharedSkinDto = {
  id: string;
  path: string;
  url: string;
  model: SkinModel;
  title: string | null;
  skin_url: string;
  card_url: string;
  mcpack_url: string;
  view_count: number;
  download_count: number;
  created_at: string;
};

const PLACEMENT_2D: Record<string, [number, number]> = {
  head: [4, 0],
  rArm: [0, 8],
  lArm: [12, 8],
  body: [4, 8],
  rLeg: [4, 20],
  lLeg: [8, 20],
};

function drawPartFace(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  P: ReturnType<typeof parts>,
  key: PartKey,
  face: "front" | "back",
) {
  const at = PLACEMENT_2D[key];
  if (!at) return;
  const [sx, sy, w, h] = rect(P[key], face);
  ctx.drawImage(img, sx, sy, w, h, at[0], at[1], w, h);
}

function renderFlatCharacter(img: CanvasImageSource, slim: boolean, face: "front" | "back"): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 32;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.imageSmoothingEnabled = false;
  const P = parts(slim);
  const order: PartKey[] = ["body", "rArm", "lArm", "rLeg", "lLeg", "head"];
  for (const key of order) drawPartFace(ctx, img, P, key, face);
  for (const key of order) {
    const overlay = (key + "O") as PartKey;
    if (P[overlay]) drawPartFace(ctx, img, P, overlay, face);
  }
  return canvas;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load skin image."));
    img.src = url;
  });
}

function dataUrlToBase64(dataUrl: string): string {
  const comma = dataUrl.indexOf(",");
  return comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Extract a clean 64×64 PNG base64 string from a canvas or image URL.
 */
export async function extractSkinPngBase64(source: HTMLCanvasElement | string): Promise<string | undefined> {
  try {
    if (source instanceof HTMLCanvasElement) {
      if (source.width !== 64 || source.height !== 64) return undefined;
      return dataUrlToBase64(source.toDataURL("image/png"));
    }
    const img = await loadImage(source);
    if (img.naturalWidth !== 64 || img.naturalHeight !== 64) return undefined;
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext("2d");
    if (!ctx) return undefined;
    ctx.drawImage(img, 0, 0);
    return dataUrlToBase64(c.toDataURL("image/png"));
  } catch {
    return undefined;
  }
}

/**
 * Render a crisp 1200×630 social preview card (front + back) directly in Canvas2D.
 * Avoids WebGL blank-buffer issues and works reliably on mobile & desktop.
 */
export async function renderShareCardBase64(
  source: HTMLCanvasElement | string,
  model: SkinModel,
  title?: string | null,
): Promise<string | null> {
  try {
    const img = source instanceof HTMLCanvasElement ? source : await loadImage(source);
    const slim = model === "slim";
    const front = renderFlatCharacter(img, slim, "front");
    const back = renderFlatCharacter(img, slim, "back");

    const W = 1200;
    const H = 630;
    const card = document.createElement("canvas");
    card.width = W;
    card.height = H;
    const ctx = card.getContext("2d");
    if (!ctx) return null;

    // Warm cream background matching SkinGen's design tokens
    ctx.fillStyle = "#FBF6EE";
    ctx.fillRect(0, 0, W, H);

    // Subtle dot/grid background texture
    ctx.strokeStyle = "rgba(30, 26, 21, 0.055)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= W; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y <= H; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // Soft sage backdrop panel for the character showcase
    const panelX = 640;
    const panelY = 56;
    const panelW = 500;
    const panelH = 518;
    ctx.fillStyle = "#E8F1E1";
    roundedRect(ctx, panelX, panelY, panelW, panelH, 28);
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#1E1A15";
    ctx.stroke();

    // Shadows under front & back characters
    ctx.fillStyle = "rgba(30, 26, 21, 0.14)";
    ctx.beginPath();
    ctx.ellipse(panelX + 150, panelY + 462, 68, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(panelX + 356, panelY + 462, 68, 16, 0, 0, Math.PI * 2);
    ctx.fill();

    // Crisp nearest-neighbor front & back characters (16×32 -> 192×384)
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(front, panelX + 54, panelY + 70, 192, 384);
    ctx.drawImage(back, panelX + 260, panelY + 70, 192, 384);

    // Small FRONT / BACK labels
    ctx.fillStyle = "#5E564A";
    ctx.font = "700 18px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("FRONT", panelX + 150, panelY + 498);
    ctx.fillText("BACK", panelX + 356, panelY + 498);

    // Left-side brand & title block
    ctx.textAlign = "left";
    ctx.fillStyle = "#1E1A15";
    roundedRect(ctx, 64, 86, 178, 44, 22);
    ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "700 20px system-ui, -apple-system, sans-serif";
    ctx.fillText("SkinGen", 90, 115);

    const heading = (title || "").trim() || "Custom Minecraft Skin";
    ctx.fillStyle = "#1E1A15";
    ctx.font = "800 54px system-ui, -apple-system, sans-serif";
    const words = heading.split(/\s+/);
    let line = "";
    let y = 216;
    const maxW = 520;
    let lines = 0;
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, 64, y);
        line = word;
        y += 66;
        lines++;
        if (lines >= 2) break;
      } else {
        line = test;
      }
    }
    if (line && lines < 3) ctx.fillText(line, 64, y);

    const metaY = y + 58;
    const pillLabel = slim ? "Slim (3px) · 64×64 PNG" : "Classic (4px) · 64×64 PNG";
    ctx.font = "700 22px system-ui, -apple-system, sans-serif";
    const pillW = Math.ceil(ctx.measureText(pillLabel).width) + 40;
    ctx.fillStyle = "#FFFFFF";
    roundedRect(ctx, 64, metaY - 30, pillW, 46, 12);
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#1E1A15";
    ctx.stroke();
    ctx.fillStyle = "#1E1A15";
    ctx.fillText(pillLabel, 84, metaY + 1);

    ctx.fillStyle = "#5E564A";
    ctx.font = "600 24px system-ui, -apple-system, sans-serif";
    ctx.fillText("Preview in 3D, edit & download free", 64, 496);

    ctx.fillStyle = "#3F8F2F";
    ctx.font = "800 28px system-ui, -apple-system, sans-serif";
    ctx.fillText("skingenerator.site", 64, 542);

    return dataUrlToBase64(card.toDataURL("image/png"));
  } catch {
    return null;
  }
}

export async function createShareLink(opts: {
  jobId?: string | null;
  model: SkinModel;
  title?: string | null;
  skinSource?: HTMLCanvasElement | string | null;
  /** Send png_base64 when skin was edited or has no persisted job_id. */
  includePngBytes?: boolean;
  analyticsSource?: string;
}): Promise<SharedSkinDto> {
  let pngBase64: string | undefined;
  if (opts.skinSource && (opts.includePngBytes || !opts.jobId)) {
    pngBase64 = await extractSkinPngBase64(opts.skinSource);
  }
  const cardBase64 = opts.skinSource
    ? await renderShareCardBase64(opts.skinSource, opts.model, opts.title)
    : null;

  const res = await fetch("/api/share", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      job_id: opts.jobId || undefined,
      model: opts.model,
      title: opts.title?.trim() || undefined,
      png_base64: pngBase64 || undefined,
      card_base64: cardBase64 || undefined,
    }),
  });
  const body = (await res.json().catch(() => null)) as {
    ok?: boolean;
    share?: SharedSkinDto;
    error?: { code?: string; message?: string };
  } | null;
  if (!res.ok || !body?.ok || !body.share) {
    const code = body?.error?.code || "internal_error";
    throw new ApiError(res.status, code, apiErrorMessage(code, body?.error?.message));
  }
  track("skin_shared", { source: opts.analyticsSource || "home", model: opts.model });
  return body.share;
}
