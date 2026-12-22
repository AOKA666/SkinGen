import { useEffect, useRef } from "react";
import { SkinViewer } from "skinview3d";

// One offscreen WebGL scene for the entire gallery. Each card keeps its latest
// frame, so idle models cost no animation frames or extra WebGL contexts.
let viewer: SkinViewer | undefined;
let texture: HTMLImageElement | undefined;
let users = 0;
const models = new Map<string, "classic" | "slim">();

export function galleryModel(url: string) {
  return models.get(url) ?? "classic";
}

function draw(canvas: HTMLCanvasElement, image: HTMLImageElement, yaw: number, pitch: number) {
  const scale = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.round(canvas.clientWidth * scale);
  const h = Math.round(canvas.clientHeight * scale);
  if (!w || !h) return;
  const scene = viewer ??= new SkinViewer({ width: w, height: h, pixelRatio: 1, renderPaused: true });
  if (scene.width !== w || scene.height !== h) scene.setSize(w, h);
  if (texture !== image) {
    scene.loadSkin(image, { model: "auto-detect" });
    texture = image;
    models.set(new URL(image.src).pathname, scene.playerObject.skin.modelType === "slim" ? "slim" : "classic");
  }
  scene.zoom = Math.min(0.93, 1.55 * w / h);
  scene.playerObject.rotation.set(pitch, yaw, 0, "XYZ");
  scene.render();
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(scene.canvas, 0, 0);
}

export function GallerySkin({ url, label, spin = false, pose, pause }: {
  url: string; label: string; spin?: boolean; pose?: { back: boolean }; pause?: () => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const state = useRef({ yaw: -0.38, pitch: 0.09, spin, refresh: () => {} });
  useEffect(() => {
    const s = state.current;
    s.spin = spin;
    s.refresh();
  }, [spin]);
  useEffect(() => {
    if (!pose) return;
    const s = state.current;
    s.yaw = pose.back ? Math.PI : 0;
    s.pitch = 0;
    s.refresh();
  }, [pose]);
  useEffect(() => {
    users++;
    const canvas = ref.current!;
    const s = state.current;
    const image = new Image();
    let visible = false, ready = false, frame = 0, last = 0;
    function refresh() {
      if (!visible || !ready || frame) return;
      frame = requestAnimationFrame(time => {
        frame = 0;
        if (!visible) return;
        if (s.spin && last) s.yaw += Math.min(50, time - last) * 0.00065;
        last = time;
        draw(canvas, image, s.yaw, s.pitch);
        if (s.spin) refresh();
      });
    }
    s.refresh = refresh;
    image.onload = () => { ready = true; refresh(); };
    image.src = url;
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      last = 0;
      refresh();
    });
    observer.observe(canvas);
    const resize = new ResizeObserver(refresh);
    resize.observe(canvas);
    return () => {
      observer.disconnect();
      resize.disconnect();
      image.onload = null;
      cancelAnimationFrame(frame);
      if (--users === 0) {
        viewer?.dispose();
        viewer = texture = undefined;
      }
    };
  }, [url]);
  const drag = useRef([0, 0]);
  function rotate(dx: number, dy: number) {
    const s = state.current;
    s.spin = false;
    pause?.();
    s.yaw += dx * 0.022;
    s.pitch = Math.max(-0.7, Math.min(0.7, s.pitch + dy * 0.012));
    s.refresh();
  }
  return <canvas ref={ref} className="gallery-skin" tabIndex={0}
    aria-label={label + ". Drag or use arrow keys to rotate."}
    onPointerDown={e => {
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = [e.clientX, e.clientY];
      rotate(0, 0);
    }}
    onPointerMove={e => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      rotate(e.clientX - drag.current[0], e.clientY - drag.current[1]);
      drag.current = [e.clientX, e.clientY];
    }}
    onKeyDown={e => {
      if (!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key)) return;
      e.preventDefault();
      rotate(e.key === "ArrowLeft" ? -12 : e.key === "ArrowRight" ? 12 : 0,
        e.key === "ArrowUp" ? -10 : e.key === "ArrowDown" ? 10 : 0);
    }}
  />;
}
