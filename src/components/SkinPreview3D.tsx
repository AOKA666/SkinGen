import { useEffect, useRef, useState } from "react";
import { SkinViewer } from "skinview3d";
import { DirectionalLight } from "three";
import { parts, rect, type PartKey } from "@shared/param-skin/uv";
import { ensureSkinArmModelRgba } from "@shared/param-skin/model-convert";
import { applyVoxelOuterLayers, clearVoxelOuterLayers } from "../lib/voxel-outer-layer";
import { NaturalWalkAnimation, resetPlayerPose } from "../lib/walk-animation";

export type PreviewAngle = "front" | "back" | "arms";

// skinview3d autoRotateSpeed is radians per second (library default is 1.0, ~6.3s/orbit).
const AUTO_ROTATE_SPEED = (Math.PI * 2) / 5;
const STAGE_ZOOM = 0.86;
const REMIX_ZOOM = 0.72;
const CARD_ZOOM_FRONT = 0.9;
const CARD_ZOOM_ARMS = 1.35;

function headingFor(angle: PreviewAngle): number {
  if (angle === "back") return Math.PI;
  if (angle === "arms") return Math.PI / 2;
  return 0;
}

function zoomFor(angle: PreviewAngle): number {
  return angle === "arms" ? CARD_ZOOM_ARMS : CARD_ZOOM_FRONT;
}

/**
 * Canvas2D fallback (used only when WebGL is unavailable): a static
 * front/back composite of the standard 64x64 skin, drawn in texel units
 * (16 x 32) the same way as SkinCardPreview2D.
 */
const skinImage2DCache = new Map<string, Promise<HTMLImageElement>>();

function loadSkinImage2D(url: string): Promise<HTMLImageElement> {
  let pending = skinImage2DCache.get(url);
  if (!pending) {
    pending = new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => resolve(image);
      image.onerror = () => {
        skinImage2DCache.delete(url);
        reject(new Error(`Could not load skin image: ${url}`));
      };
      image.src = url;
    });
    skinImage2DCache.set(url, pending);
  }
  return pending;
}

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

function drawStaticSkin(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  slim: boolean,
  face: "front" | "back",
) {
  const P = parts(slim);
  const order: PartKey[] = ["body", "rArm", "lArm", "rLeg", "lLeg", "head"];
  for (const key of order) drawPartFace(ctx, img, P, key, face);
  for (const key of order) {
    const overlay = (key + "O") as PartKey;
    if (P[overlay]) drawPartFace(ctx, img, P, overlay, face);
  }
}

/**
 * Remap a 64x64 skin canvas's arm UVs if its source layout (Classic 4px vs Slim 3px)
 * differs from the target model, preventing classic shoulder texels from leaking onto slim palms.
 */
function ensureCanvasArmModel(canvas: HTMLCanvasElement, targetModel: "classic" | "slim"): boolean {
  if (canvas.width !== 64 || canvas.height !== 64) return false;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;
  try {
    const imgData = ctx.getImageData(0, 0, 64, 64);
    const res = ensureSkinArmModelRgba(imgData.data, targetModel);
    if (!res.converted) return false;
    imgData.data.set(res.data);
    ctx.putImageData(imgData, 0, 0);
    return true;
  } catch {
    return false;
  }
}

/** Copy edited pixels into the viewer's skin canvas and flag the GPU texture for upload. */
function paintTextureInPlace(viewer: SkinViewer, source: HTMLCanvasElement, targetModel: "classic" | "slim") {
  const target = viewer.skinCanvas;
  if (target.width !== source.width || target.height !== source.height) {
    target.width = source.width;
    target.height = source.height;
  }
  const ctx = target.getContext("2d");
  if (!ctx) return;
  ctx.save();
  ctx.globalCompositeOperation = "copy";
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(source, 0, 0);
  ctx.restore();
  ensureCanvasArmModel(target, targetModel);
  const map = viewer.playerObject.skin.map;
  if (map) map.needsUpdate = true;
}

export function SkinPreview3D({
  skinUrl,
  model,
  angle,
  autoRotate = true,
  onUserPause,
  variant = "card",
  walking = false,
  ariaLabel,
  textureOverride = null,
  textureOverrideVersion = 0,
}: {
  skinUrl: string;
  model: "classic" | "slim";
  angle?: PreviewAngle;
  autoRotate?: boolean;
  onUserPause?: () => void;
  variant?: "card" | "stage" | "remix";
  /**
   * Play skinview3d's WalkingAnimation (limb swing) on the character.
   * Independent of autoRotate, which orbits playerWrapper. Skipped when the
   * user prefers reduced motion.
   */
  walking?: boolean;
  ariaLabel?: string;
  /**
   * Optional 64×64 canvas painted into the viewer's skin texture in place
   * (no viewer rebuild, so camera, zoom, spin and walking progress are kept).
   * Copied verbatim, so skinview3d's opaque-skin overlay cleanup is not
   * re-applied and overlay pixels stay as in the downloaded PNG.
   * Pass null to go back to `skinUrl`.
   */
  textureOverride?: HTMLCanvasElement | null;
  /** Bump whenever the contents of `textureOverride` change. */
  textureOverrideVersion?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewerRef = useRef<SkinViewer | null>(null);
  /** True when the WebGL viewer could not be created; a static 2D canvas is rendered instead. */
  const [fallback2D, setFallback2D] = useState(false);
  const textureOverrideRef = useRef(textureOverride);
  textureOverrideRef.current = textureOverride;
  /** Resolves after the current skinUrl has been drawn into viewer.skinCanvas. */
  const skinLoadRef = useRef<Promise<unknown>>(Promise.resolve());
  const appliedSkinUrlRef = useRef<string | null>(null);
  const overrideAppliedRef = useRef(false);
  const onUserPauseRef = useRef(onUserPause);
  onUserPauseRef.current = onUserPause;
  const autoRotateRef = useRef(autoRotate);
  autoRotateRef.current = autoRotate;
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const walkActive = walking && !reducedMotion;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    const startWidth =
      variant === "stage"
        ? parent?.clientWidth || 480
        : variant === "remix"
          ? parent?.clientWidth || 220
          : Math.min(parent?.clientWidth || 320, 420);
    const startHeight =
      variant === "stage"
        ? parent?.clientHeight || 420
        : variant === "remix"
          ? parent?.clientHeight || 210
          : Math.min(240, Math.round(startWidth * 0.75));
    let viewer: SkinViewer;
    try {
      viewer = new SkinViewer({
        canvas,
        width: startWidth,
        height: startHeight,
        model: model === "slim" ? "slim" : "default",
        zoom: variant === "stage" ? STAGE_ZOOM : variant === "remix" ? REMIX_ZOOM : CARD_ZOOM_FRONT,
      });
    } catch (err) {
      // WebGL unavailable (blocked, context limit, driver failure): degrade
      // to the static 2D preview instead of throwing or leaving a blank area.
      console.info("SkinPreview3D: WebGL unavailable, using static 2D preview fallback.", err);
      setFallback2D(true);
      viewerRef.current = null;
      return () => {
        viewerRef.current = null;
      };
    }
    if (variant === "remix") {
      viewer.playerWrapper.rotation.y = 0.35;
    }
    viewer.controls.enableRotate = true;
    viewer.controls.enableZoom = true;
    viewer.controls.enablePan = false;
    viewer.autoRotateSpeed = AUTO_ROTATE_SPEED;
    viewer.autoRotate = autoRotateRef.current;
    viewer.background = null;

    // Camera-attached 3D daylight studio rig: Three.js r155+ divides diffuse radiance by PI (~3.14),
    // so globalLight 2.35 + warm key 1.05 + cool fill 0.50 delivers ~1.07x crisp front exposure,
    // ~0.88–0.90x sculpted side facets, and clean ~0.75x underside fill without clipping pale skins.
    viewer.globalLight.intensity = 2.35;
    viewer.cameraLight.intensity = 0.2;
    const keyLight = new DirectionalLight(0xfffcf5, 1.05);
    keyLight.position.set(12, 14, 18);
    const fillLight = new DirectionalLight(0xe4efff, 0.5);
    fillLight.position.set(-16, 8, 12);
    viewer.camera.add(keyLight, keyLight.target, fillLight, fillLight.target);

    viewerRef.current = viewer;
    appliedSkinUrlRef.current = null;

    const pauseAutoRotate = () => {
      if (viewer.disposed) return;
      viewer.autoRotate = false;
      onUserPauseRef.current?.();
    };
    // Pointer/drag takes over immediately. Wheel-only zoom does not pause rotation.
    // Do not resume after the pointer is released.
    canvas.addEventListener("pointerdown", pauseAutoRotate);

    const applySize = () => {
      if (viewer.disposed) return;
      const host = canvas.parentElement;
      if (!host) return;
      if (variant === "stage" || variant === "remix") {
        const w = host.clientWidth || (variant === "stage" ? 480 : 220);
        const h = host.clientHeight || (variant === "stage" ? 420 : 210);
        if (w > 0 && h > 0) {
          viewer.width = w;
          viewer.height = h;
        }
        return;
      }
      const w = host.clientWidth || 320;
      viewer.width = Math.min(w, 420);
      viewer.height = Math.min(240, Math.round(viewer.width * 0.75));
    };
    applySize();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(applySize) : null;
    if (ro && parent) ro.observe(parent);
    window.addEventListener("resize", applySize);
    return () => {
      canvas.removeEventListener("pointerdown", pauseAutoRotate);
      window.removeEventListener("resize", applySize);
      ro?.disconnect();
      clearVoxelOuterLayers(viewer);
      viewer.dispose();
      viewerRef.current = null;
    };
    // Recreate only when the model or variant changes. A new skinUrl is loaded
    // in place below so camera, zoom, spin and walking progress survive edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, variant]);

  // Load a new skinUrl into the existing viewer.
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.disposed) return;
    if (appliedSkinUrlRef.current === skinUrl) return;
    appliedSkinUrlRef.current = skinUrl;
    const modelName = model === "slim" ? "slim" : "default";
    const loaded = viewer.loadSkin(skinUrl, { model: modelName });
    const pending = Promise.resolve(loaded).then(() => {
      // The base skin changed: drop any stale edited texture unless an override is active.
      if (viewer.disposed) return;
      const override = textureOverrideRef.current;
      if (override) {
        paintTextureInPlace(viewer, override, model);
        applyVoxelOuterLayers(viewer, model === "slim", viewer.skinCanvas);
      } else {
        if (ensureCanvasArmModel(viewer.skinCanvas, model)) {
          const map = viewer.playerObject.skin.map;
          if (map) map.needsUpdate = true;
        }
        applyVoxelOuterLayers(viewer, model === "slim");
      }
    });
    skinLoadRef.current = pending;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skinUrl, model, variant]);

  // Edited pixels: repaint the skin texture in place.
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.disposed) return;
    let cancelled = false;
    const hadOverride = overrideAppliedRef.current;
    const apply = () => {
      if (cancelled || viewer.disposed) return;
      if (textureOverride) {
        paintTextureInPlace(viewer, textureOverride, model);
        applyVoxelOuterLayers(viewer, model === "slim", viewer.skinCanvas);
        overrideAppliedRef.current = true;
      } else if (hadOverride) {
        // Override cleared (e.g. a new skin): go back to the unmodified skinUrl.
        overrideAppliedRef.current = false;
        void Promise.resolve(viewer.loadSkin(skinUrl, { model: model === "slim" ? "slim" : "default" })).then(() => {
          if (viewer.disposed) return;
          if (ensureCanvasArmModel(viewer.skinCanvas, model)) {
            const map = viewer.playerObject.skin.map;
            if (map) map.needsUpdate = true;
          }
          applyVoxelOuterLayers(viewer, model === "slim");
        });
      }
    };
    void skinLoadRef.current.then(apply, apply);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [textureOverride, textureOverrideVersion]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.disposed) return;
    viewer.autoRotate = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.disposed) return;
    const current = viewer.animation;
    if (walkActive) {
      if (!(current instanceof NaturalWalkAnimation)) viewer.animation = new NaturalWalkAnimation();
    } else if (current instanceof NaturalWalkAnimation) {
      viewer.animation = null;
      resetPlayerPose(viewer.playerObject);
    }
    // skinUrl intentionally excluded: a texture change must not restart walking.
  }, [walkActive, model, variant]);

  useEffect(() => {
    if (angle === undefined) return;
    const viewer = viewerRef.current;
    if (!viewer || viewer.disposed) return;
    // Snap the camera back to the default front pose, then start the heading
    // on playerWrapper (the axis auto-rotate advances) so leftover orbit or a
    // previous playerObject heading cannot stack and jitter the view.
    viewer.controls.reset();
    viewer.resetCameraPose();
    viewer.playerObject.rotation.set(0, 0, 0);
    viewer.playerWrapper.rotation.y = headingFor(angle);
    viewer.zoom = zoomFor(angle);
    viewer.autoRotate = true;
    // skinUrl intentionally excluded: a texture change must not reset the camera.
  }, [angle, model]);

  // Static 2D fallback rendering: front or back face, repaints on skin,
  // edited-texture, angle, or model change. No viewer exists in this mode.
  useEffect(() => {
    if (!fallback2D) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let cancelled = false;
    const paint = (img: CanvasImageSource) => {
      if (cancelled) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = false;
      drawStaticSkin(ctx, img, model === "slim", angle === "back" ? "back" : "front");
    };
    if (textureOverride) {
      paint(textureOverride);
      return () => {
        cancelled = true;
      };
    }
    loadSkinImage2D(skinUrl)
      .then(paint)
      .catch((err) => {
        // Leave the previous frame rather than throwing; console only.
        console.info("SkinPreview3D: 2D fallback could not load the skin image.", err);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fallback2D, skinUrl, textureOverride, textureOverrideVersion, angle, model]);

  const figureClass =
    variant === "stage" ? "stage-preview-figure" : variant === "remix" ? "remix-preview-figure" : "preview-figure";

  if (fallback2D) {
    return (
      <div className={`${figureClass} is-fallback-2d`}>
        <canvas
          ref={canvasRef}
          className="skin-card-canvas"
          width={16}
          height={32}
          style={{ imageRendering: "pixelated" }}
          aria-label={ariaLabel || "Static 2D skin preview (3D rendering is unavailable in this browser)."}
          role="img"
        />
        <p className="helper">Static 2D preview: 3D rendering is unavailable here, so spin is paused. Front/Back still switch the view.</p>
      </div>
    );
  }

  return (
    <div className={figureClass}>
      <canvas
        ref={canvasRef}
        aria-label={ariaLabel || "3D skin preview that slowly auto-rotates. Drag to rotate, scroll or pinch to zoom."}
      />
    </div>
  );
}
