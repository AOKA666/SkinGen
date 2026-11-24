import { useEffect, useRef } from "react";
import { SkinViewer } from "skinview3d";

export type PreviewAngle = "front" | "back" | "arms";

// skinview3d autoRotateSpeed is radians per second (library default is 1.0, ~6.3s/orbit).
// A leisurely full orbit of 30 seconds: 2π / 30 ≈ 0.2094 rad/s.
const AUTO_ROTATE_SPEED = (Math.PI * 2) / 30;

function headingFor(angle: PreviewAngle): number {
  if (angle === "back") return Math.PI;
  if (angle === "arms") return Math.PI / 2;
  return 0;
}

function zoomFor(angle: PreviewAngle): number {
  return angle === "arms" ? 1.35 : 0.9;
}

export function SkinPreview3D({
  skinUrl,
  model,
  angle,
}: {
  skinUrl: string;
  model: "classic" | "slim";
  angle: PreviewAngle;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewerRef = useRef<SkinViewer | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const viewer = new SkinViewer({
      canvas,
      width: canvas.clientWidth || 320,
      height: 240,
      skin: skinUrl,
      model: model === "slim" ? "slim" : "default",
      zoom: 0.9,
    });
    viewer.controls.enableRotate = true;
    viewer.controls.enableZoom = true;
    viewer.controls.enablePan = false;
    viewer.autoRotateSpeed = AUTO_ROTATE_SPEED;
    viewer.autoRotate = true;
    viewerRef.current = viewer;

    const pauseAutoRotate = () => {
      if (viewer.disposed) return;
      viewer.autoRotate = false;
    };
    // Pointer/drag takes over immediately. Wheel-only zoom does not pause rotation.
    // Do not resume after the pointer is released.
    canvas.addEventListener("pointerdown", pauseAutoRotate);

    const onResize = () => {
      if (viewer.disposed) return;
      const w = canvas.parentElement?.clientWidth || 320;
      viewer.width = Math.min(w, 420);
      viewer.height = Math.min(240, Math.round(viewer.width * 0.75));
    };
    onResize();
    window.addEventListener("resize", onResize);
    return () => {
      canvas.removeEventListener("pointerdown", pauseAutoRotate);
      window.removeEventListener("resize", onResize);
      viewer.dispose();
      viewerRef.current = null;
    };
    // Recreate when the skin URL changes so a fresh texture is loaded cleanly.
  }, [skinUrl, model]);

  useEffect(() => {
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
    <div className="preview-figure">
      <canvas
        ref={canvasRef}
        aria-label="3D skin preview that slowly auto-rotates. Drag to rotate, scroll or pinch to zoom."
      />
    </div>
  );
}
