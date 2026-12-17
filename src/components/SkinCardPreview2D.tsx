import { useEffect, useRef } from "react";
import { parts, rect, type PartKey } from "@shared/param-skin/uv";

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

/** Front-view placement of each body part, in texel units (16 x 32 canvas). */
const PLACEMENT: Record<string, [number, number]> = {
  head: [4, 0],
  rArm: [0, 8],
  lArm: [12, 8],
  body: [4, 8],
  rLeg: [4, 20],
  lLeg: [8, 20],
};

function drawFace(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  P: ReturnType<typeof parts>,
  key: PartKey,
  face: "front" | "top",
) {
  const at = PLACEMENT[key];
  if (!at) return;
  const [sx, sy, w, h] = rect(P[key], face);
  ctx.drawImage(img, sx, sy, w, h, at[0], at[1], w, h);
}

function drawSkin(ctx: CanvasRenderingContext2D, img: HTMLImageElement, model: SkinCardModel) {
  const P = parts(model === "slim");
  const order: PartKey[] = ["body", "rArm", "lArm", "rLeg", "lLeg", "head"];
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
      width={16}
      height={32}
      aria-label={ariaLabel || "Static skin preview. Click Remix this look to load this skin."}
      role="img"
    />
  );
}
