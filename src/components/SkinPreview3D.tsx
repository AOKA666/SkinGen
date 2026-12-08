import { useEffect, useRef, useState } from "react";
import { SkinViewer, WalkingAnimation } from "skinview3d";

export type PreviewAngle = "front" | "back" | "arms";

// skinview3d autoRotateSpeed is radians per second (library default is 1.0, ~6.3s/orbit).
// A leisurely full orbit of 30 seconds: 2π / 30 ≈ 0.2094 rad/s.
const AUTO_ROTATE_SPEED = (Math.PI * 2) / 30;
const STAGE_ZOOM = 0.86;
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

export function SkinPreview3D({
  skinUrl,
  model,
  angle,
  autoRotate = true,
  onUserPause,
  variant = "card",
  walking = false,
}: {
  skinUrl: string;
  model: "classic" | "slim";
  angle?: PreviewAngle;
  autoRotate?: boolean;
  onUserPause?: () => void;
  variant?: "card" | "stage";
  /**
   * Play skinview3d's WalkingAnimation (limb swing) on the character.
   * Independent of autoRotate, which orbits playerWrapper. Skipped when the
   * user prefers reduced motion.
   */
  walking?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewerRef = useRef<SkinViewer | null>(null);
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
    const startWidth = variant === "stage" ? parent?.clientWidth || 480 : Math.min(parent?.clientWidth || 320, 420);
    const startHeight =
      variant === "stage" ? parent?.clientHeight || 420 : Math.min(240, Math.round(startWidth * 0.75));
    const viewer = new SkinViewer({
      canvas,
      width: startWidth,
      height: startHeight,
      skin: skinUrl,
      model: model === "slim" ? "slim" : "default",
      zoom: variant === "stage" ? STAGE_ZOOM : CARD_ZOOM_FRONT,
    });
    viewer.controls.enableRotate = true;
    viewer.controls.enableZoom = true;
    viewer.controls.enablePan = false;
    viewer.autoRotateSpeed = AUTO_ROTATE_SPEED;
    viewer.autoRotate = autoRotateRef.current;
    viewer.background = null;
    viewerRef.current = viewer;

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
      if (variant === "stage") {
        const w = host.clientWidth || 480;
        const h = host.clientHeight || 420;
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
    // Recreate when the skin URL or model changes so a fresh texture is loaded cleanly.
  }, [skinUrl, model, variant]);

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
  }, [walkActive, skinUrl, model, variant]);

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
  }, [angle, skinUrl, model]);

  return (
    <div className={variant === "stage" ? "stage-preview-figure" : "preview-figure"}>
      <canvas
        ref={canvasRef}
        aria-label="3D skin preview that slowly auto-rotates. Drag to rotate, scroll or pinch to zoom."
      />
    </div>
  );
}
