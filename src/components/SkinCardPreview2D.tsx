import { useEffect, useRef } from "react";
import { parts, rect, type PartKey } from "@shared/param-skin/uv";

/**
 * SkinCardPreview2D: static 2D canvas skin preview for the homepage example cards.
 *
 * Why 2D: each SkinCardPreview3D card created its own WebGL context, and a
 * page with many cards exceeded the browser's per-page WebGL context limit,
 * so later cards rendered blank. This component draws a front-facing
 * character composite with plain Canvas2D — zero WebGL contexts.
 *
 * The preview is a pixel-exact front view of the standard 64x64 skin layout
 * (16 x 32 texels). Every texel is copied verbatim from the source PNG's
 * front UV faces — no tone mapping, no shading, no gradient tinting, so the
 * card colors match the 3D remix preview exactly. Base layers are drawn
 * first, then overlay layers (hat/jacket), the same material order the 3D
 * viewers use. The canvas renders at native texel size and scales up by CSS
 * with image-rendering: pixelated.
 */
const CANVAS_W = 16;
const CANVAS_H = 32;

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
    if (!url.startsWith("/api/")) skinImageCache.set(url, pending);
  }
  return pending;
}

export type SkinCardModel = "classic" | "slim";

/** Front-view placement of each body part on the 16x32 texel figure. */
const PLACEMENT: Record<string, [number, number]> = {
  head: [4, 0],
  rArm: [0, 8],
  lArm: [12, 8],
  body: [4, 8],
  rLeg: [4, 20],
  lLeg: [8, 20],
};

/** Draw one front UV face 1:1 (integer scale, nearest neighbor, no filtering). */
function drawFrontFace(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  P: ReturnType<typeof parts>,
  key: PartKey,
) {
  const at = PLACEMENT[key];
  if (!at) return;
  const [sx, sy, w, h] = rect(P[key], "front");
  ctx.drawImage(img, sx, sy, w, h, at[0], at[1], w, h);
}

function drawSkin(ctx: CanvasRenderingContext2D, img: HTMLImageElement, model: SkinCardModel) {
  const P = parts(model === "slim");
  // Same draw order as the 3D material stack: base parts, then overlay
  // (hat/jacket) parts, so hats and sleeves read exactly like the 3D view.
  const order: PartKey[] = ["body", "rArm", "lArm", "rLeg", "lLeg", "head"];
  for (const key of order) drawFrontFace(ctx, img, P, key);
  for (const key of order) {
    const overlay = (key + "O") as PartKey;
    if (P[overlay]) drawFrontFace(ctx, img, P, overlay);
  }
}

export function SkinCardPreview2D({
  skinUrl,
  model = "classic",
  ariaLabel,
  onUnavailable,
}: {
  /** URL of the 64x64 skin PNG to display. */
  skinUrl: string;
  /** Player arm width: "classic" (default) or "slim". */
  model?: SkinCardModel;
  /** Accessible description for the preview canvas. */
  ariaLabel?: string;
  onUnavailable?: () => void;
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
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        drawSkin(ctx, img, model);
      })
      .catch(() => {
        if (!cancelled) onUnavailable?.();
      });
    return () => {
      cancelled = true;
    };
  }, [skinUrl, model, onUnavailable]);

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
