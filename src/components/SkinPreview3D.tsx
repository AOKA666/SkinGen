import { useEffect, useRef } from "react";
import { SkinViewer } from "skinview3d";

export type PreviewAngle = "front" | "back" | "arms";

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
    viewer.autoRotate = false;
    viewerRef.current = viewer;

    const onResize = () => {
      if (viewer.disposed) return;
      const w = canvas.parentElement?.clientWidth || 320;
      viewer.width = Math.min(w, 420);
      viewer.height = Math.min(240, Math.round(viewer.width * 0.75));
    };
    onResize();
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      viewer.dispose();
      viewerRef.current = null;
    };
    // Recreate when the skin URL changes so a fresh texture is loaded cleanly.
  }, [skinUrl, model]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.disposed) return;
    viewer.resetCameraPose();
    if (angle === "front") {
      viewer.playerObject.rotation.y = 0;
      viewer.zoom = 0.9;
    } else if (angle === "back") {
      viewer.playerObject.rotation.y = Math.PI;
      viewer.zoom = 0.9;
    } else {
      viewer.playerObject.rotation.y = Math.PI / 2;
      viewer.zoom = 1.35;
    }
  }, [angle, skinUrl, model]);

  return (
    <div className="preview-figure">
      <canvas ref={canvasRef} aria-label="Rotatable, zoomable 3D skin preview" />
    </div>
  );
}
