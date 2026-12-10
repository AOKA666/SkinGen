import { useEffect, useRef, useState } from "react";
import { SkinViewer, WalkingAnimation } from "skinview3d";

export type PreviewAngle = "front" | "back" | "arms";

// skinview3d autoRotateSpeed is radians per second (library default is 1.0, ~6.3s/orbit).
// A leisurely full orbit of 30 seconds: 2π / 30 ≈ 0.2094 rad/s.
const AUTO_ROTATE_SPEED = (Math.PI * 2) / 30;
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

/** Copy edited pixels into the viewer's skin canvas and flag the GPU texture for upload. */
function paintTextureInPlace(viewer: SkinViewer, source: HTMLCanvasElement) {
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
    const viewer = new SkinViewer({
      canvas,
      width: startWidth,
      height: startHeight,
      model: model === "slim" ? "slim" : "default",
      zoom: variant === "stage" ? STAGE_ZOOM : variant === "remix" ? REMIX_ZOOM : CARD_ZOOM_FRONT,
    });
    if (variant === "remix") {
      viewer.playerWrapper.rotation.y = 0.35;
    }
    viewer.controls.enableRotate = true;
    viewer.controls.enableZoom = true;
    viewer.controls.enablePan = false;
    viewer.autoRotateSpeed = AUTO_ROTATE_SPEED;
    viewer.autoRotate = autoRotateRef.current;
    viewer.background = null;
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
      if (override) paintTextureInPlace(viewer, override);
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
        paintTextureInPlace(viewer, textureOverride);
        overrideAppliedRef.current = true;
      } else if (hadOverride) {
        // Override cleared (e.g. a new skin): go back to the unmodified skinUrl.
        overrideAppliedRef.current = false;
        void Promise.resolve(viewer.loadSkin(skinUrl, { model: model === "slim" ? "slim" : "default" }));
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
      if (!(current instanceof WalkingAnimation)) viewer.animation = new WalkingAnimation();
    } else if (current instanceof WalkingAnimation) {
      viewer.animation = null;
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

  const figureClass =
    variant === "stage" ? "stage-preview-figure" : variant === "remix" ? "remix-preview-figure" : "preview-figure";

  return (
    <div className={figureClass}>
      <canvas
        ref={canvasRef}
        aria-label={ariaLabel || "3D skin preview that slowly auto-rotates. Drag to rotate, scroll or pinch to zoom."}
      />
    </div>
  );
}
