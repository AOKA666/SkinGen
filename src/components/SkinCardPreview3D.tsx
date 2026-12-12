import { useEffect, useRef, useState, type CSSProperties } from "react";
import { SkinViewer, WalkingAnimation } from "skinview3d";

/**
 * SkinCardPreview3D: compact 3D skin preview for the homepage example cards.
 *
 * Behavior:
 * - Renders a 64x64 skin PNG on a Minecraft player model that walks in
 *   place as soon as the card loads (no click required).
 * - Pointer drag orbits the model (pitch clamped) and mouse wheel zooms
 *   (distance clamped), both handled by skinview3d's OrbitControls.
 * - `autoWalk` defaults to true; the walk loop is skipped when the visitor
 *   prefers reduced motion (same convention as SkinPreview3D).
 *
 * Rendering follows the SkinPreview3D pattern: skinview3d owns the
 * requestAnimationFrame loop that draws the scene and advances the walking
 * arm/leg swing. Cards scrolled out of view pause their render loop so
 * eight instances stay cheap.
 */

/** Initial camera framing, matching the existing standing card previews. */
const DEFAULT_ZOOM = 0.9;
/** Wheel-zoom clamps on the OrbitControls dolly distance (three.js units). */
const MIN_DISTANCE = 40;
const MAX_DISTANCE = 160;
/** Drag-orbit pitch clamps: ~30 degrees above the horizon to ~30 below. */
const MIN_POLAR_ANGLE = Math.PI / 6;
const MAX_POLAR_ANGLE = (Math.PI * 5) / 6;
/** Fallback canvas size until the host element reports a real size. */
const FALLBACK_WIDTH = 220;
const FALLBACK_HEIGHT = 180;

export type SkinCardModel = "classic" | "slim";

/**
 * Shared decoded-skin cache. Each SkinViewer still owns its own WebGL
 * texture, but eight example cards would otherwise fetch and decode the
 * same PNG eight times, so the <img> is loaded once per URL and handed to
 * every viewer's loadSkin().
 */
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

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function modelTypeName(model: SkinCardModel): "default" | "slim" {
  return model === "slim" ? "slim" : "default";
}

/**
 * Interactive, auto-walking 3D preview for a single skin. Self-contained:
 * give it a sized container and it fills the container with its own
 * skinview3d viewer.
 */
export function SkinCardPreview3D({
  skinUrl,
  model = "classic",
  autoWalk = true,
  ariaLabel,
}: {
  /** URL of the 64x64 skin PNG to display. */
  skinUrl: string;
  /** Player arm width: "classic" (default) or "slim". */
  model?: SkinCardModel;
  /**
   * Play skinview3d's looping WalkingAnimation (arm/leg swing) as soon as
   * the card loads. Defaults to true. Skipped when the visitor prefers
   * reduced motion.
   */
  autoWalk?: boolean;
  /** Accessible description for the preview canvas. */
  ariaLabel?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewerRef = useRef<SkinViewer | null>(null);
  /** skinUrl the current viewer has already started loading. */
  const appliedSkinUrlRef = useRef<string | null>(null);
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const walkActive = autoWalk && !reducedMotion;

  // Create the viewer (one small WebGL context per card). skinview3d runs
  // the requestAnimationFrame render loop that also advances the walking
  // animation. Recreated only when the model type changes; a new skinUrl
  // loads in place below.
  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;

    const viewer = new SkinViewer({
      canvas,
      width: host.clientWidth || FALLBACK_WIDTH,
      height: host.clientHeight || FALLBACK_HEIGHT,
      model: modelTypeName(model),
      zoom: DEFAULT_ZOOM,
    });
    viewer.background = null;
    viewer.autoRotate = false;
    // Drag to orbit, wheel to zoom, never pan. Clamp pitch (polar angle)
    // and dolly distance so every card stays sensibly framed.
    viewer.controls.enableRotate = true;
    viewer.controls.enableZoom = true;
    viewer.controls.enablePan = false;
    viewer.controls.minDistance = MIN_DISTANCE;
    viewer.controls.maxDistance = MAX_DISTANCE;
    viewer.controls.minPolarAngle = MIN_POLAR_ANGLE;
    viewer.controls.maxPolarAngle = MAX_POLAR_ANGLE;
    viewerRef.current = viewer;
    appliedSkinUrlRef.current = null;

    const applySize = () => {
      if (viewer.disposed) return;
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (w > 0 && h > 0) {
        viewer.width = w;
        viewer.height = h;
      }
    };
    applySize();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(applySize) : null;
    if (ro) ro.observe(host);
    window.addEventListener("resize", applySize);

    return () => {
      window.removeEventListener("resize", applySize);
      ro?.disconnect();
      viewer.dispose();
      viewerRef.current = null;
    };
  }, [model]);

  // Pause the render loop while the card is scrolled out of view so eight
  // cards do not all run a requestAnimationFrame loop at once. skinview3d's
  // SkinViewer exposes a `paused` flag; the optional-property guard keeps
  // this safe on any 3.x build (cards just keep rendering if it is absent).
  useEffect(() => {
    const host = hostRef.current;
    const viewer = viewerRef.current;
    if (!host || !viewer || viewer.disposed) return;
    if (typeof IntersectionObserver === "undefined") return;
    const pausable = viewer as SkinViewer & { paused?: boolean };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          pausable.paused = !entry.isIntersecting;
        }
      },
      { threshold: 0.01 },
    );
    observer.observe(host);
    return () => {
      observer.disconnect();
      pausable.paused = false;
    };
  }, [model]);

  // Load (or swap) the skin texture into the existing viewer. The decoded
  // <img> comes from the shared cache so the eight cards reuse one decode.
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.disposed) return;
    if (appliedSkinUrlRef.current === skinUrl) return;
    appliedSkinUrlRef.current = skinUrl;
    let cancelled = false;
    loadSkinImage(skinUrl)
      .then((image) => {
        if (cancelled || viewer.disposed) return;
        return viewer.loadSkin(image, { model: modelTypeName(model) });
      })
      .catch(() => {
        // On failure, keep whatever texture is already on the canvas.
      });
    return () => {
      cancelled = true;
    };
  }, [skinUrl, model]);

  // Walk by default. Toggling autoWalk (or the reduced-motion preference)
  // starts or stops the looping arm/leg swing without rebuilding the viewer,
  // so the camera pose and zoom survive the change.
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.disposed) return;
    const current = viewer.animation;
    if (walkActive) {
      if (!(current instanceof WalkingAnimation)) viewer.animation = new WalkingAnimation();
    } else if (current instanceof WalkingAnimation) {
      viewer.animation = null;
    }
  }, [walkActive, model]);

  const hostStyle: CSSProperties = { width: "100%", height: "100%" };
  const canvasStyle: CSSProperties = { display: "block" };

  return (
    <div ref={hostRef} className="skin-card-preview-3d" style={hostStyle}>
      <canvas
        ref={canvasRef}
        style={canvasStyle}
        aria-label={ariaLabel || "Walking 3D skin preview. Drag to rotate, scroll to zoom."}
      />
    </div>
  );
}
