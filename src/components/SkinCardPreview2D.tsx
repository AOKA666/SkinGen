import { useEffect, useRef } from "react";
import { parts, rect, type PartKey } from "@shared/param-skin/uv";
import { tone } from "@shared/param-skin/lighting";

/**
 * SkinCardPreview2D: static 2D canvas skin preview for the homepage example cards.
 *
 * Why 2D: each SkinCardPreview3D card created its own WebGL context, and a
 * page with many cards exceeded the browser's per-page WebGL context limit,
 * so later cards rendered blank. This component draws a front-facing
 * character composite (head, torso, arms, legs, base + overlay layers) with
 * plain Canvas2D — zero WebGL contexts.
 *
 * The preview is a pixel-perfect front view of the standard 64x64 skin
 * layout (16 texels wide x 32 texels tall). The canvas is rendered at that
 * native size and scaled up by CSS with image-rendering: pixelated.
 */

/*
 * Pseudo-3D framing: the canvas is larger than the 16x32 front composite so
 * side-face strips fit beside each part and the figure keeps whitespace
 * around it instead of filling the whole card frame.
 */
const CANVAS_W = 24;
const CANVAS_H = 38;
const OX = 2;
const OY = 3;
const SIDE_W = 2;
const HEAD_TOP_H = 2;

/** Shared decoded-skin cache: many cards reuse one fetch + decode per URL. */
const skinImageCache = new Map<string, Promise<HTMLImageElement>>();

function loadSkinImage(url: string): Promise<HTMLImageElement> {
  let pending = skinImageCache.get(url);
  if (!pending) {
    pending = new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => resolve(image);
      image.onerror = () => {
        skinImageCache.delete(url);
        reject(new Error(`Could not load skin image: ${url}`));
      };
      image.src = url;
    });
    skinImageCache.set(url, pending);
  }
  return pending;
}

export type SkinCardModel = "classic" | "slim";

/** Front-view placement of each body part, offset into the padded canvas. */
const PLACEMENT: Record<string, [number, number]> = {
  head: [4 + OX + SIDE_W, OY + HEAD_TOP_H],
  rArm: [0 + OX + SIDE_W, 8 + OY],
  lArm: [12 + OX + SIDE_W, 8 + OY],
  body: [4 + OX + SIDE_W, 8 + OY],
  rLeg: [4 + OX + SIDE_W, 20 + OY],
  lLeg: [8 + OX + SIDE_W, 20 + OY],
};

/** Per-face light level on the tone() ramp: +bright, 0 neutral, -dark. */
const FACE_LV: Record<string, number> = { front: 0, top: 2, bottom: -3, right: -2, left: -2 };

/** One scratch canvas reused for per-face pixel shading (deterministic). */
let scratch: HTMLCanvasElement | null = null;
let scratchCtx: CanvasRenderingContext2D | null = null;

function getScratch(): CanvasRenderingContext2D | null {
  if (scratchCtx) return scratchCtx;
  scratch = document.createElement("canvas");
  scratchCtx = scratch.getContext("2d", { willReadFrequently: true });
  return scratchCtx;
}

/**
 * Draw one UV face at its placement, tinting every opaque texel with the
 * shared lighting.ts tone() ramp. Front faces get a vertical top-lit
 * gradient; side/top/bottom faces use a flat light level. The face can be
 * downscaled (side strips, head-top strip) for the pseudo-3D look.
 */
function drawFace(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  P: ReturnType<typeof parts>,
  key: PartKey,
  face: "front" | "top" | "bottom" | "right" | "left",
  opts?: { ox?: number; oy?: number; dw?: number; dh?: number },
) {
  const at = PLACEMENT[key];
  if (!at) return;
  const [sx, sy, w, h] = rect(P[key], face);
  const sctx = getScratch();
  if (!sctx || !scratch) {
    ctx.drawImage(img, sx, sy, w, h, at[0] + (opts?.ox ?? 0), at[1] + (opts?.oy ?? 0), opts?.dw ?? w, opts?.dh ?? h);
    return;
  }
  scratch.width = w;
  scratch.height = h;
  sctx.imageSmoothingEnabled = false;
  sctx.clearRect(0, 0, w, h);
  sctx.drawImage(img, sx, sy, w, h, 0, 0, w, h);
  const data = sctx.getImageData(0, 0, w, h);
  const buf = data.data;
  const baseLv = FACE_LV[face] ?? 0;
  for (let y = 0; y < h; y++) {
    const rowLv = face === "front" && h > 1 ? (y < Math.floor(h / 2) ? 1 : -1) : 0;
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (!buf[o + 3]) continue;
      const c = tone([buf[o], buf[o + 1], buf[o + 2]], baseLv + rowLv, false);
      buf[o] = c[0];
      buf[o + 1] = c[1];
      buf[o + 2] = c[2];
    }
  }
  sctx.putImageData(data, 0, 0);
  ctx.drawImage(scratch, at[0] + (opts?.ox ?? 0), at[1] + (opts?.oy ?? 0), opts?.dw ?? w, opts?.dh ?? h);
}

function drawSkin(ctx: CanvasRenderingContext2D, img: HTMLImageElement, model: SkinCardModel) {
  const P = parts(model === "slim");
  const order: PartKey[] = ["body", "rArm", "lArm", "rLeg", "lLeg", "head"];
  const aw = model === "slim" ? 3 : 4;
  // Side-face strips first (behind the front faces) so each part reads as a
  // box: the part's right face on the viewer-left, left face on the right.
  drawFace(ctx, img, P, "head", "right", { ox: -SIDE_W, dw: SIDE_W });
  drawFace(ctx, img, P, "head", "left", { ox: 8, dw: SIDE_W });
  drawFace(ctx, img, P, "body", "right", { ox: -SIDE_W, dw: SIDE_W });
  drawFace(ctx, img, P, "body", "left", { ox: 8, dw: SIDE_W });
  drawFace(ctx, img, P, "rArm", "right", { ox: -SIDE_W, dw: SIDE_W });
  drawFace(ctx, img, P, "lArm", "left", { ox: aw, dw: SIDE_W });
  drawFace(ctx, img, P, "rLeg", "right", { ox: -SIDE_W, dw: SIDE_W });
  drawFace(ctx, img, P, "lLeg", "left", { ox: 4, dw: SIDE_W });
  // Head perspective: a sliver of the top face above the head layer.
  drawFace(ctx, img, P, "head", "top", { oy: -HEAD_TOP_H, dh: HEAD_TOP_H });
  // Front view: base layers first, then overlay layers so hats/jackets read.
  for (const key of order) drawFace(ctx, img, P, key, "front");
  for (const key of order) {
    const overlay = (key + "O") as PartKey;
    if (P[overlay]) drawFace(ctx, img, P, overlay, "front");
  }
}

export function SkinCardPreview2D({
  skinUrl,
  model = "classic",
  ariaLabel,
}: {
  /** URL of the 64x64 skin PNG to display. */
  skinUrl: string;
  /** Player arm width: "classic" (default) or "slim". */
  model?: SkinCardModel;
  /** Accessible description for the preview canvas. */
  ariaLabel?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let cancelled = false;
    loadSkinImage(skinUrl)
      .then((img) => {
        if (cancelled) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.imageSmoothingEnabled = false;
        drawSkin(ctx, img, model);
        void CANVAS_W;
        void CANVAS_H;
      })
      .catch(() => {
        // Keep the card empty rather than drawing a broken preview.
      });
    return () => {
      cancelled = true;
    };
  }, [skinUrl, model]);

  return (
    <canvas
      ref={canvasRef}
      className="skin-card-canvas"
      width={CANVAS_W}
      height={CANVAS_H}
      aria-label={ariaLabel || "Static skin preview. Click Remix this look to load this skin."}
      role="img"
    />
  );
}
