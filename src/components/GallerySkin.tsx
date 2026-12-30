import { useEffect, useRef } from "react";
import { SkinViewer } from "skinview3d";
import { parts, rect, type PartKey } from "@shared/param-skin/uv";

// One offscreen WebGL scene for the entire gallery. Each card keeps its latest
// frame, so idle models cost no animation frames or extra WebGL contexts.
// When WebGL is unavailable, every card falls back to a crisp centered Canvas2D
// character preview (front or back) instead of staying blank.
let viewer: SkinViewer | undefined;
let texture: HTMLImageElement | undefined;
let webglUnavailable = false;
let users = 0;
const models = new Map<string, "classic" | "slim">();

const PLACEMENT_2D: Record<string, [number, number]> = {
  head: [4, 0],
  rArm: [0, 8],
  lArm: [12, 8],
  body: [4, 8],
  rLeg: [4, 20],
  lLeg: [8, 20],
};

function detectModel2D(image: HTMLImageElement): "classic" | "slim" {
  try {
    const key = new URL(image.src).pathname;
    const cached = models.get(key);
    if (cached) return cached;
    const probe = document.createElement("canvas");
    probe.width = image.naturalWidth || 64;
    probe.height = image.naturalHeight || 64;
    const pctx = probe.getContext("2d");
    if (!pctx || probe.width < 64 || probe.height < 64) return "classic";
    pctx.drawImage(image, 0, 0);
    // Standard Minecraft slim skins leave the 4th column of the right arm front transparent.
    const alpha = pctx.getImageData(54, 20, 2, 12).data;
    let transparent = 0;
    for (let i = 3; i < alpha.length; i += 4) {
      if (alpha[i] === 0) transparent++;
    }
    const detected = transparent >= 20 ? "slim" : "classic";
    models.set(key, detected);
    return detected;
  } catch {
    return "classic";
  }
}

function draw2D(canvas: HTMLCanvasElement, image: HTMLImageElement, w: number, h: number, back: boolean, model?: "classic" | "slim") {
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const slim = (model ?? detectModel2D(image)) === "slim";
  const sprite = document.createElement("canvas");
  sprite.width = 16;
  sprite.height = 32;
  const sctx = sprite.getContext("2d");
  if (!sctx) return;
  sctx.imageSmoothingEnabled = false;
  const P = parts(slim);
  const face: "front" | "back" = back ? "back" : "front";
  const order: PartKey[] = ["body", "rArm", "lArm", "rLeg", "lLeg", "head"];
  const drawFace = (key: PartKey) => {
    const at = PLACEMENT_2D[key];
    if (!at) return;
    const [sx, sy, fw, fh] = rect(P[key], face);
    sctx.drawImage(image, sx, sy, fw, fh, at[0], at[1], fw, fh);
  };
  for (const key of order) drawFace(key);
  for (const key of order) {
    const overlay = (key + "O") as PartKey;
    if (P[overlay]) drawFace(overlay);
  }
  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = false;
  const pad = Math.min(w, h) * 0.06;
  const maxW = Math.max(16, w - pad * 2);
  const maxH = Math.max(32, h - pad * 2);
  const factor = Math.min(maxW / 16, maxH / 32);
  const drawW = Math.max(16, Math.round(16 * factor));
  const drawH = Math.max(32, Math.round(32 * factor));
  const dx = Math.round((w - drawW) / 2);
  const dy = Math.round((h - drawH) / 2);
  ctx.drawImage(sprite, 0, 0, 16, 32, dx, dy, drawW, drawH);
}

export function galleryModel(url: string) {
  return models.get(url) ?? "classic";
}

function applyWalkPose(scene: SkinViewer, walkPhase: number, walking: boolean) {
  const skin = scene.playerObject.skin;
  // Keep vertical position locked to 0 (matching skinview3d's WalkingAnimation);
  // rectified vertical bobbing causes sharp upward/downward jitter on every step.
  scene.playerObject.position.y = 0;
  if (!walking) {
    skin.leftLeg.rotation.x = 0;
    skin.rightLeg.rotation.x = 0;
    skin.leftArm.rotation.x = 0;
    skin.rightArm.rotation.x = 0;
    skin.leftArm.rotation.z = 0;
    skin.rightArm.rotation.z = 0;
    skin.head.rotation.x = 0;
    skin.head.rotation.y = 0;
    return;
  }
  const legSwing = Math.sin(walkPhase) * 0.5;
  const armSwing = Math.sin(walkPhase + Math.PI) * 0.5;
  const basicArmZ = Math.PI * 0.02;
  skin.leftLeg.rotation.x = legSwing;
  skin.rightLeg.rotation.x = -legSwing;
  skin.leftArm.rotation.x = armSwing;
  skin.rightArm.rotation.x = -armSwing;
  skin.leftArm.rotation.z = Math.cos(walkPhase) * 0.03 + basicArmZ;
  skin.rightArm.rotation.z = Math.cos(walkPhase + Math.PI) * 0.03 - basicArmZ;
  skin.head.rotation.y = Math.sin(walkPhase / 4) * 0.12;
  skin.head.rotation.x = Math.sin(walkPhase / 5) * 0.05;
}

function draw(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  yaw: number,
  pitch: number,
  walkPhase = 0,
  walking = false,
  model?: "classic" | "slim",
) {
  const scale = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.round(canvas.clientWidth * scale);
  const h = Math.round(canvas.clientHeight * scale);
  if (!w || !h) return;
  const showBack = Math.cos(yaw) < 0;
  if (webglUnavailable) {
    draw2D(canvas, image, w, h, showBack, model);
    return;
  }
  try {
    const scene =
      viewer ??= new SkinViewer({
        width: w,
        height: h,
        pixelRatio: 1,
        renderPaused: true,
        preserveDrawingBuffer: true,
      });
    if (scene.renderer.getContext().isContextLost()) {
      throw new Error("WebGL context lost");
    }
    if (scene.width !== w || scene.height !== h) scene.setSize(w, h);
    if (texture !== image) {
      scene.loadSkin(image, { model: model === "classic" ? "default" : model ?? "auto-detect" });
      texture = image;
      models.set(new URL(image.src).pathname, scene.playerObject.skin.modelType === "slim" ? "slim" : "classic");
    }
    scene.zoom = Math.min(0.93, (1.55 * w) / h);
    applyWalkPose(scene, walkPhase, walking);
    scene.playerObject.rotation.set(pitch, yaw, 0, "XYZ");
    scene.render();
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(scene.canvas, 0, 0);
  } catch (err) {
    console.info("GallerySkin: WebGL unavailable, using static 2D fallback.", err);
    webglUnavailable = true;
    viewer?.dispose();
    viewer = texture = undefined;
    draw2D(canvas, image, w, h, showBack, model);
  }
}

export function GallerySkin({ url, label, spin = false, walking = false, pose, pause, model, onUnavailable }: {
  model?: "classic" | "slim"; onUnavailable?: () => void;
  url: string; label: string; spin?: boolean; walking?: boolean; pose?: { back: boolean }; pause?: () => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const state = useRef({ yaw: -0.38, pitch: 0.09, spin, walking, walkPhase: 0, refresh: () => {} });
  useEffect(() => {
    const s = state.current;
    s.spin = spin;
    s.walking = walking;
    s.refresh();
  }, [spin, walking]);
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
        const dt = last ? Math.min(50, time - last) : 0;
        if (s.spin && dt) s.yaw += dt * (2 * Math.PI / 5000);
        if (s.walking && dt) s.walkPhase += dt * 0.0052;
        last = time;
        draw(canvas, image, s.yaw, s.pitch, s.walkPhase, s.walking, model);
        if (s.spin || s.walking) refresh();
      });
    }
    s.refresh = refresh;
    image.onload = () => { ready = true; refresh(); };
    image.onerror = onUnavailable ?? null;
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
      image.onload = image.onerror = null;
      cancelAnimationFrame(frame);
      if (--users === 0) {
        viewer?.dispose();
        viewer = texture = undefined;
      }
    };
  }, [url, model, onUnavailable]);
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
