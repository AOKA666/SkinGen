import { useCallback, useEffect, useRef, useState } from "react";
import { SkinViewer } from "skinview3d";
import { DirectionalLight, Raycaster, Vector2, type Object3D } from "three";
import type { PartKey } from "@shared/param-skin/uv";
import { ensureSkinArmModelRgba } from "@shared/param-skin/model-convert";
import { getEditorPixelCache, setEditorPixelCache } from "../lib/editor-pixel-cache";
import { applyVoxelOuterLayers, clearVoxelOuterLayers } from "../lib/voxel-outer-layer";
import { NaturalWalkAnimation, resetPlayerPose } from "../lib/walk-animation";
import {
  FACE_LABELS,
  PART_LABELS,
  clearPartOverlay,
  floodFillFace,
  mirrorTexelHit,
  overlayToBaseTexel,
  uvToTexelHit,
  type TexelHit,
} from "../lib/skin-editor-math";
import type { EditorPixelsSnapshot } from "./PixelEditor";

export type Editor3DTool = "pencil" | "eraser" | "fill" | "eyedropper" | "rotate";
export type Editor3DLayer = "auto" | "base" | "overlay";
export type CameraPreset = "iso" | "front" | "back" | "left" | "right" | "top";

type BodyGroupKey = "head" | "body" | "rightArm" | "leftArm" | "rightLeg" | "leftLeg";

const BODY_GROUPS: Array<{ key: BodyGroupKey; label: string; base: PartKey; overlay: PartKey }> = [
  { key: "head", label: "Head", base: "head", overlay: "headO" },
  { key: "body", label: "Torso", base: "body", overlay: "bodyO" },
  { key: "rightArm", label: "R Arm", base: "rArm", overlay: "rArmO" },
  { key: "leftArm", label: "L Arm", base: "lArm", overlay: "lArmO" },
  { key: "rightLeg", label: "R Leg", base: "rLeg", overlay: "rLegO" },
  { key: "leftLeg", label: "L Leg", base: "lLeg", overlay: "lLegO" },
];

const QUICK_PALETTE = [
  "#191c26",
  "#f4f6fb",
  "#e3b38c",
  "#c98f66",
  "#c82328",
  "#1b5eb8",
  "#f2c429",
  "#2f8f5b",
  "#7c52a8",
  "#e4722e",
];

const SIZE = 64;
const MAX_UNDO = 40;

function hexToRgba(hex: string): [number, number, number, number] {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return [44, 38, 31, 255];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
    255,
  ];
}

function rgbaToHex(r: number, g: number, b: number): string {
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load skin image"));
    img.src = url;
  });
}

function cloneBytes(src: Uint8ClampedArray): Uint8ClampedArray {
  return new Uint8ClampedArray(src);
}

interface Props {
  skinUrl: string | null;
  model: "classic" | "slim";
  restoreFromCache?: boolean;
  compact?: boolean;
  onPixelsChange?: () => void;
  onSnapshot?: (snapshot: EditorPixelsSnapshot) => void;
}

export function SkinEditor3D({
  skinUrl,
  model,
  restoreFromCache = false,
  compact = false,
  onPixelsChange,
  onSnapshot,
}: Props) {
  const stageCanvasRef = useRef<HTMLCanvasElement>(null);
  const uvCanvasRef = useRef<HTMLCanvasElement>(null);
  const viewerRef = useRef<SkinViewer | null>(null);
  const raycasterRef = useRef<Raycaster>(new Raycaster());

  // Ground-truth 64x64 texture pixels + initial copy for base-eraser / reset.
  const pixelsRef = useRef<Uint8ClampedArray>(new Uint8ClampedArray(SIZE * SIZE * 4));
  const initialRef = useRef<Uint8ClampedArray>(new Uint8ClampedArray(SIZE * SIZE * 4));
  const undoRef = useRef<Uint8ClampedArray[]>([]);
  const redoRef = useRef<Uint8ClampedArray[]>([]);
  const fullCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [tool, setTool] = useState<Editor3DTool>("pencil");
  const [brushSize, setBrushSize] = useState<1 | 2>(1);
  const [activeLayer, setActiveLayer] = useState<Editor3DLayer>("auto");
  const [showBase, setShowBase] = useState(true);
  const [showOverlay, setShowOverlay] = useState(true);
  const [symmetry, setSymmetry] = useState(false);
  const [color, setColor] = useState("#c82328");
  const [recentColors, setRecentColors] = useState<string[]>([]);
  const [visibleParts, setVisibleParts] = useState<Record<BodyGroupKey, boolean>>({
    head: true,
    body: true,
    rightArm: true,
    leftArm: true,
    rightLeg: true,
    leftLeg: true,
  });
  const [hoverInfo, setHoverInfo] = useState<string>("");
  const [walking, setWalking] = useState(false);
  const [showUvRef, setShowUvRef] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [webglFailed, setWebglFailed] = useState(false);

  // Refs synced to latest state for zero-stale-closure pointer handlers.
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const brushRef = useRef(brushSize);
  brushRef.current = brushSize;
  const layerRef = useRef(activeLayer);
  layerRef.current = activeLayer;
  const walkingRef = useRef(walking);
  walkingRef.current = walking;
  const symmetryRef = useRef(symmetry);
  symmetryRef.current = symmetry;
  const showBaseRef = useRef(showBase);
  showBaseRef.current = showBase;
  const showOverlayRef = useRef(showOverlay);
  showOverlayRef.current = showOverlay;
  const strokeLayerRef = useRef<"base" | "overlay" | null>(null);
  const colorRef = useRef(color);
  colorRef.current = color;
  const modelRef = useRef(model);
  modelRef.current = model;
  const visiblePartsRef = useRef(visibleParts);
  visiblePartsRef.current = visibleParts;
  const skinUrlRef = useRef(skinUrl);
  skinUrlRef.current = skinUrl;
  const onPixelsChangeRef = useRef(onPixelsChange);
  onPixelsChangeRef.current = onPixelsChange;
  const onSnapshotRef = useRef(onSnapshot);
  onSnapshotRef.current = onSnapshot;

  const paintingRef = useRef(false);
  const strokePushedUndoRef = useRef(false);
  const hoverHitRef = useRef<TexelHit | null>(null);
  const lastPaintedKeyRef = useRef<string>("");

  const formatHoverInfo = useCallback((hit: TexelHit | null): string => {
    if (!hit) return "";
    const baseLabel = `${PART_LABELS[hit.partKey]} · ${FACE_LABELS[hit.face]} (${hit.lx}, ${hit.ly})`;
    if (!hit.partKey.endsWith("O")) return baseLabel;
    const alpha = pixelsRef.current[(hit.ty * SIZE + hit.tx) * 4 + 3];
    if (toolRef.current === "eraser") {
      return alpha >= 40 ? `${baseLabel} · Click to delete overlay` : `${baseLabel} · Empty overlay`;
    }
    if (toolRef.current === "pencil" || toolRef.current === "fill") {
      return alpha < 40 ? `${baseLabel} · Click to add 3D overlay` : baseLabel;
    }
    return baseLabel;
  }, []);

  const ensureFullCanvas = useCallback((): HTMLCanvasElement => {
    if (!fullCanvasRef.current) {
      const c = document.createElement("canvas");
      c.width = SIZE;
      c.height = SIZE;
      fullCanvasRef.current = c;
    }
    const ctx = fullCanvasRef.current.getContext("2d")!;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(pixelsRef.current), SIZE, SIZE), 0, 0);
    return fullCanvasRef.current;
  }, []);

  /** Upload current 64x64 pixels to SkinViewer's GPU texture (plus optional live 3D hover highlight). */
  const uploadToViewer = useCallback((hoverHit: TexelHit | null = hoverHitRef.current) => {
    const viewer = viewerRef.current;
    const uvCanvas = uvCanvasRef.current;

    // Keep hidden/optional 2D UV export canvas synced with clean ground-truth pixels (never hover tint).
    if (uvCanvas) {
      const uctx = uvCanvas.getContext("2d");
      if (uctx) {
        uctx.putImageData(new ImageData(new Uint8ClampedArray(pixelsRef.current), SIZE, SIZE), 0, 0);
      }
    }

    if (!viewer || viewer.disposed) return;
    const target = viewer.skinCanvas;
    if (target.width !== SIZE || target.height !== SIZE) {
      target.width = SIZE;
      target.height = SIZE;
    }
    const ctx = target.getContext("2d");
    if (!ctx) return;
    const display = new Uint8ClampedArray(pixelsRef.current);

    // Draw crisp non-destructive hover cursor right on the 3D surface texel.
    if (hoverHit && toolRef.current !== "rotate" && !walkingRef.current) {
      const hits = symmetryRef.current
        ? [hoverHit, mirrorTexelHit(hoverHit, modelRef.current === "slim")]
        : [hoverHit];
      const [br, bg, bb] = hexToRgba(colorRef.current);
      const activeTool = toolRef.current;
      for (const h of hits) {
        const size = activeTool === "pencil" || activeTool === "eraser" ? brushRef.current : 1;
        const isOverlay = h.partKey.endsWith("O");
        for (let dy = 0; dy < size; dy++) {
          for (let dx = 0; dx < size; dx++) {
            const px = h.tx + dx;
            const py = h.ty + dy;
            if (px >= h.rx + h.rw || py >= h.ry + h.rh) continue;
            const i = (py * SIZE + px) * 4;
            if (display[i + 3] < 40) {
              // Only preview a raised 3D voxel block when ADDING/filling overlay; never show ghost blocks when erasing!
              if (activeTool === "pencil" || activeTool === "fill") {
                display[i] = br;
                display[i + 1] = bg;
                display[i + 2] = bb;
                display[i + 3] = 200;
              }
            } else if (activeTool === "eraser" && isOverlay) {
              // Highlight existing 3D overlay voxel in crisp coral-red so deletion target is unmistakable.
              display[i] = Math.round(display[i] * 0.42 + 239 * 0.58);
              display[i + 1] = Math.round(display[i + 1] * 0.42 + 68 * 0.58);
              display[i + 2] = Math.round(display[i + 2] * 0.42 + 68 * 0.58);
              display[i + 3] = 255;
            } else {
              // Existing pixel: bright crisp highlight blend.
              const tr = activeTool === "pencil" || activeTool === "fill" ? br : 255;
              const tg = activeTool === "pencil" || activeTool === "fill" ? bg : 255;
              const tb = activeTool === "pencil" || activeTool === "fill" ? bb : 255;
              display[i] = Math.round(display[i] * 0.45 + tr * 0.55);
              display[i + 1] = Math.round(display[i + 1] * 0.45 + tg * 0.55);
              display[i + 2] = Math.round(display[i + 2] * 0.45 + tb * 0.55);
              display[i + 3] = 255;
            }
          }
        }
      }
    }

    ctx.putImageData(new ImageData(display, SIZE, SIZE), 0, 0);
    const map = viewer.playerObject.skin.map;
    if (map) map.needsUpdate = true;
    // Keep 3D extruded voxels synced live with painted pixels + overlay hover preview!
    if (showOverlayRef.current) {
      applyVoxelOuterLayers(viewer, modelRef.current === "slim", target);
    } else {
      clearVoxelOuterLayers(viewer);
      viewer.playerObject.skin.setOuterLayerVisible(false);
    }
  }, []);

  const commitSnapshot = useCallback(
    (persist: boolean) => {
      const full = ensureFullCanvas();
      if (persist && restoreFromCache && skinUrlRef.current) {
        setEditorPixelCache({
          sourceSkinUrl: skinUrlRef.current,
          base: cloneBytes(pixelsRef.current),
          overlay: new Uint8ClampedArray(SIZE * SIZE * 4),
          fullDataUrl: full.toDataURL("image/png"),
        });
      }
      onSnapshotRef.current?.({ full, visible: full });
      if (persist) onPixelsChangeRef.current?.();
    },
    [ensureFullCanvas, restoreFromCache],
  );

  const pushUndoSnapshot = useCallback((snapshot: Uint8ClampedArray) => {
    undoRef.current.push(snapshot);
    if (undoRef.current.length > MAX_UNDO) undoRef.current.shift();
    redoRef.current = [];
    setCanUndo(true);
    setCanRedo(false);
  }, []);

  const pushUndo = useCallback(() => {
    pushUndoSnapshot(cloneBytes(pixelsRef.current));
  }, [pushUndoSnapshot]);

  const handleUndo = useCallback(() => {
    const prev = undoRef.current.pop();
    if (!prev) return;
    redoRef.current.push(cloneBytes(pixelsRef.current));
    pixelsRef.current = prev;
    setCanUndo(undoRef.current.length > 0);
    setCanRedo(true);
    uploadToViewer();
    commitSnapshot(true);
  }, [commitSnapshot, uploadToViewer]);

  const handleRedo = useCallback(() => {
    const next = redoRef.current.pop();
    if (!next) return;
    undoRef.current.push(cloneBytes(pixelsRef.current));
    pixelsRef.current = next;
    setCanUndo(true);
    setCanRedo(redoRef.current.length > 0);
    uploadToViewer();
    commitSnapshot(true);
  }, [commitSnapshot, uploadToViewer]);

  const handleReset = useCallback(() => {
    pushUndo();
    pixelsRef.current = cloneBytes(initialRef.current);
    uploadToViewer();
    commitSnapshot(true);
  }, [commitSnapshot, pushUndo, uploadToViewer]);

  const handleClearVisibleOverlay = useCallback(() => {
    const slim = modelRef.current === "slim";
    const before = cloneBytes(pixelsRef.current);
    let anyChanged = false;
    for (const g of BODY_GROUPS) {
      if (!visiblePartsRef.current[g.key]) continue;
      if (clearPartOverlay(pixelsRef.current, g.overlay, slim)) anyChanged = true;
    }
    if (!anyChanged) return;
    pushUndoSnapshot(before);
    uploadToViewer(hoverHitRef.current);
    setHoverInfo(formatHoverInfo(hoverHitRef.current));
    commitSnapshot(true);
  }, [commitSnapshot, formatHoverInfo, pushUndoSnapshot, uploadToViewer]);

  const rememberColor = useCallback((hex: string) => {
    const lower = hex.toLowerCase();
    setRecentColors((prev) => [lower, ...prev.filter((c) => c !== lower)].slice(0, 8));
  }, []);

  const setCameraPreset = useCallback((preset: CameraPreset) => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.disposed) return;
    viewer.controls.reset();
    viewer.resetCameraPose();
    viewer.playerObject.rotation.set(0, 0, 0);
    viewer.zoom = 0.92;
    if (preset === "front") {
      viewer.playerWrapper.rotation.set(0, 0, 0);
    } else if (preset === "back") {
      viewer.playerWrapper.rotation.set(0, Math.PI, 0);
    } else if (preset === "left") {
      viewer.playerWrapper.rotation.set(0, -Math.PI / 2, 0);
    } else if (preset === "right") {
      viewer.playerWrapper.rotation.set(0, Math.PI / 2, 0);
    } else if (preset === "top") {
      viewer.playerWrapper.rotation.set(0.85, 0, 0);
    } else {
      viewer.playerWrapper.rotation.set(0.12, 0.55, 0);
    }
  }, []);

  // Initialize SkinViewer for 3D direct painting.
  useEffect(() => {
    const canvas = stageCanvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    const width = parent?.clientWidth || (compact ? 420 : 520);
    const height = compact ? 420 : 480;

    let viewer: SkinViewer;
    try {
      viewer = new SkinViewer({
        canvas,
        width,
        height,
        model: model === "slim" ? "slim" : "default",
        zoom: 0.92,
      });
    } catch {
      setWebglFailed(true);
      viewerRef.current = null;
      return;
    }

    viewer.background = null;
    viewer.autoRotate = false;
    viewer.animation = null;
    viewer.controls.enableRotate = true;
    viewer.controls.enableZoom = true;
    viewer.controls.enablePan = false;
    viewer.playerWrapper.rotation.set(0.1, 0.45, 0);

    // Match SkinPreview3D's bright 360° camera-attached daylight studio lighting without clipping pale skin/hair.
    viewer.globalLight.intensity = 2.35;
    viewer.cameraLight.intensity = 0.2;
    const keyLight = new DirectionalLight(0xfffcf5, 1.05);
    keyLight.position.set(12, 14, 18);
    const fillLight = new DirectionalLight(0xe4efff, 0.5);
    fillLight.position.set(-16, 8, 12);
    viewer.camera.add(keyLight, keyLight.target, fillLight, fillLight.target);

    // Tag every mesh with its official Minecraft PartKey for exact raycast mapping.
    const skin = viewer.playerObject.skin;
    for (const group of BODY_GROUPS) {
      const bp = skin[group.key];
      bp.innerLayer.userData.partKey = group.base;
      bp.outerLayer.userData.partKey = group.overlay;
    }

    // Initialize texture immediately so playerObject.skin.map exists.
    const initCanvas = ensureFullCanvas();
    viewer.loadSkin(initCanvas, { model: model === "slim" ? "slim" : "default" });
    viewerRef.current = viewer;

    const applySize = () => {
      if (viewer.disposed) return;
      const host = canvas.parentElement;
      if (!host) return;
      const w = host.clientWidth || width;
      const vh = typeof window !== "undefined" ? window.innerHeight : 820;
      const maxH = Math.max(360, Math.min(460, Math.round(vh * 0.54)));
      const h = Math.max(compact ? 350 : 360, Math.min(maxH, Math.round(w * 0.85)));
      viewer.width = w;
      viewer.height = h;
    };
    applySize();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(applySize) : null;
    if (ro && parent) ro.observe(parent);
    window.addEventListener("resize", applySize);

    return () => {
      window.removeEventListener("resize", applySize);
      ro?.disconnect();
      clearVoxelOuterLayers(viewer);
      viewer.dispose();
      viewerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, compact]);

  // Toggle walking animation cleanly and reset limbs to neutral standing pose when stopped for pixel-accurate painting.
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.disposed) return;
    if (walking) {
      if (hoverHitRef.current) {
        hoverHitRef.current = null;
        setHoverInfo("");
        uploadToViewer(null);
      }
      if (!(viewer.animation instanceof NaturalWalkAnimation)) {
        viewer.animation = new NaturalWalkAnimation();
      }
    } else {
      if (viewer.animation) viewer.animation = null;
      resetPlayerPose(viewer.playerObject);
    }
  }, [walking, model, uploadToViewer]);

  // Sync layer and body-part visibility onto the 3D rig (including extruded voxels).
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.disposed) return;
    const skin = viewer.playerObject.skin;
    skin.setInnerLayerVisible(showBase);
    if (showOverlay) {
      applyVoxelOuterLayers(viewer, modelRef.current === "slim", viewer.skinCanvas);
    } else {
      clearVoxelOuterLayers(viewer);
      skin.setOuterLayerVisible(false);
    }
    for (const g of BODY_GROUPS) {
      skin[g.key].visible = visibleParts[g.key];
    }
  }, [showBase, showOverlay, visibleParts, model]);

  // Load skin pixels whenever skinUrl changes.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!skinUrl) return;
      const cached = restoreFromCache ? getEditorPixelCache(skinUrl) : null;
      if (cached) {
        // Composite cached base + overlay into the unified 64x64 sheet if coming from legacy cache.
        const combined = cloneBytes(cached.base);
        for (let i = 0; i < combined.length; i += 4) {
          if (cached.overlay[i + 3] > 0) {
            combined[i] = cached.overlay[i];
            combined[i + 1] = cached.overlay[i + 1];
            combined[i + 2] = cached.overlay[i + 2];
            combined[i + 3] = cached.overlay[i + 3];
          }
        }
        const normalized = ensureSkinArmModelRgba(combined, modelRef.current).data;
        pixelsRef.current = normalized;
        initialRef.current = cloneBytes(normalized);
        undoRef.current = [];
        redoRef.current = [];
        setCanUndo(false);
        setCanRedo(false);
        uploadToViewer(null);
        commitSnapshot(false);
        return;
      }
      try {
        const img = await loadImage(skinUrl);
        if (cancelled) return;
        const c = document.createElement("canvas");
        c.width = SIZE;
        c.height = SIZE;
        const ctx = c.getContext("2d")!;
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, SIZE, SIZE);
        ctx.drawImage(img, 0, 0, SIZE, SIZE);
        const data = ctx.getImageData(0, 0, SIZE, SIZE).data;
        const normalized = ensureSkinArmModelRgba(data, modelRef.current).data;
        pixelsRef.current = normalized;
        initialRef.current = cloneBytes(normalized);
        undoRef.current = [];
        redoRef.current = [];
        setCanUndo(false);
        setCanRedo(false);
        uploadToViewer(null);
        commitSnapshot(false);
      } catch {
        /* ignore load error */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [skinUrl, model, restoreFromCache, commitSnapshot, uploadToViewer]);

  // Keyboard shortcuts: Ctrl+Z / Ctrl+Y / B / E / G / I.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === "b") {
          setWalking(false);
          setTool("pencil");
        } else if (k === "e") {
          setWalking(false);
          setTool("eraser");
        } else if (k === "g") {
          setWalking(false);
          setTool("fill");
        } else if (k === "i") {
          setWalking(false);
          setTool("eyedropper");
        } else if (k === "r") setTool("rotate");
        else if (k === "w") setWalking((v) => !v);
        else if (k === "a") {
          setWalking(false);
          setActiveLayer("overlay");
          setShowOverlay(true);
          setTool("pencil");
        } else if (k === "d") {
          setWalking(false);
          setActiveLayer("overlay");
          setShowOverlay(true);
          setTool("eraser");
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleRedo, handleUndo]);

  // Expose __export / __import hooks on uvCanvasRef for drop-in compatibility with existing download/import code.
  useEffect(() => {
    const el = uvCanvasRef.current as
      | (HTMLCanvasElement & { __export?: () => string; __import?: (f: File) => Promise<void> })
      | null;
    if (!el) return;
    el.__export = () => ensureFullCanvas().toDataURL("image/png");
    el.__import = async (file: File) => {
      const url = URL.createObjectURL(file);
      try {
        const img = await loadImage(url);
        if (img.naturalWidth !== 64 || img.naturalHeight !== 64) throw new Error("not-64");
        const c = document.createElement("canvas");
        c.width = SIZE;
        c.height = SIZE;
        const ctx = c.getContext("2d")!;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, SIZE, SIZE).data;
        pushUndo();
        pixelsRef.current = cloneBytes(data);
        initialRef.current = cloneBytes(data);
        uploadToViewer(null);
        commitSnapshot(true);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
  }, [commitSnapshot, ensureFullCanvas, pushUndo, uploadToViewer]);

  /** Raycast the 3D Minecraft character at a pointer event. */
  const raycastHit = useCallback(
    (clientX: number, clientY: number, forEyedropper = false): TexelHit | null => {
      const viewer = viewerRef.current;
      const canvas = stageCanvasRef.current;
      if (!viewer || viewer.disposed || !canvas) return null;

      const rectBounds = canvas.getBoundingClientRect();
      if (!rectBounds.width || !rectBounds.height) return null;
      const ndc = new Vector2(
        ((clientX - rectBounds.left) / rectBounds.width) * 2 - 1,
        -((clientY - rectBounds.top) / rectBounds.height) * 2 + 1,
      );

      const skin = viewer.playerObject.skin;
      const mode: Editor3DLayer = forEyedropper
        ? "auto"
        : strokeLayerRef.current ?? layerRef.current;
      const targets: Object3D[] = [];
      const savedOuterVis: Array<[Object3D, boolean]> = [];

      for (const g of BODY_GROUPS) {
        if (!visiblePartsRef.current[g.key]) continue;
        const bp = skin[g.key];
        if (mode === "auto") {
          if (showOverlayRef.current) {
            savedOuterVis.push([bp.outerLayer, bp.outerLayer.visible]);
            bp.outerLayer.visible = true;
            targets.push(bp.outerLayer);
          }
          if (showBaseRef.current) targets.push(bp.innerLayer);
        } else if (mode === "overlay") {
          savedOuterVis.push([bp.outerLayer, bp.outerLayer.visible]);
          bp.outerLayer.visible = true;
          targets.push(bp.outerLayer);
        } else {
          targets.push(bp.innerLayer);
        }
      }
      if (!targets.length) return null;

      try {
        viewer.playerWrapper.updateMatrixWorld(true);
        raycasterRef.current.setFromCamera(ndc, viewer.camera);
        const hits = raycasterRef.current.intersectObjects(targets, false);
        const slim = modelRef.current === "slim";

        for (const h of hits) {
          if (!h.uv) continue;
          const partKey = h.object.userData?.partKey as PartKey | undefined;
          if (!partKey) continue;
          const texHit = uvToTexelHit(partKey, h.uv.x, h.uv.y, slim);
          if (mode === "auto" && partKey.endsWith("O")) {
            // Skip transparent overlay pixels so Auto & Eyedropper fall through to visible Base beneath.
            const idx = (texHit.ty * SIZE + texHit.tx) * 4;
            if (pixelsRef.current[idx + 3] < 128) continue;
          }
          return texHit;
        }
        return null;
      } finally {
        // Restore flat outerLayer visibility immediately (voxel mesh stays visible!).
        for (const [obj, vis] of savedOuterVis) {
          obj.visible = vis;
        }
      }
    },
    [],
  );

  const applyToolAt = useCallback(
    (hit: TexelHit) => {
      const activeTool = toolRef.current;
      const slim = modelRef.current === "slim";
      const buf = pixelsRef.current;

      if (activeTool === "eyedropper") {
        let tx = hit.tx;
        let ty = hit.ty;
        let idx = (ty * SIZE + tx) * 4;
        if (buf[idx + 3] < 128 && hit.partKey.endsWith("O")) {
          const base = overlayToBaseTexel(hit, slim);
          tx = base.tx;
          ty = base.ty;
          idx = (ty * SIZE + tx) * 4;
        }
        if (buf[idx + 3] >= 128) {
          const picked = rgbaToHex(buf[idx], buf[idx + 1], buf[idx + 2]);
          setColor(picked);
          rememberColor(picked);
          setTool("pencil");
        }
        return;
      }

      const targets = symmetryRef.current ? [hit, mirrorTexelHit(hit, slim)] : [hit];
      const rgba = hexToRgba(colorRef.current);
      const before = strokePushedUndoRef.current ? null : cloneBytes(buf);

      if (activeTool === "fill") {
        let anyChanged = false;
        for (const t of targets) {
          if (floodFillFace(buf, t, rgba)) anyChanged = true;
        }
        if (anyChanged) {
          if (before) {
            pushUndoSnapshot(before);
            strokePushedUndoRef.current = true;
          }
          rememberColor(colorRef.current);
          uploadToViewer(hit);
          setHoverInfo(formatHoverInfo(hit));
          commitSnapshot(true);
        }
        return;
      }

      // Pencil or Eraser
      const size = brushRef.current;
      let changed = false;
      for (const t of targets) {
        const isOverlay = t.partKey.endsWith("O");
        for (let dy = 0; dy < size; dy++) {
          for (let dx = 0; dx < size; dx++) {
            const px = t.tx + dx;
            const py = t.ty + dy;
            if (px >= t.rx + t.rw || py >= t.ry + t.rh) continue;
            const i = (py * SIZE + px) * 4;
            let nr = rgba[0];
            let ng = rgba[1];
            let nb = rgba[2];
            let na = rgba[3];
            if (activeTool === "eraser") {
              if (isOverlay) {
                nr = 0;
                ng = 0;
                nb = 0;
                na = 0;
              } else {
                // Base eraser restores the original pixel so base layer never gets black holes in-game.
                nr = initialRef.current[i];
                ng = initialRef.current[i + 1];
                nb = initialRef.current[i + 2];
                na = initialRef.current[i + 3] || 255;
              }
            }
            if (buf[i] !== nr || buf[i + 1] !== ng || buf[i + 2] !== nb || buf[i + 3] !== na) {
              buf[i] = nr;
              buf[i + 1] = ng;
              buf[i + 2] = nb;
              buf[i + 3] = na;
              changed = true;
            }
          }
        }
      }
      if (changed) {
        if (before) {
          pushUndoSnapshot(before);
          strokePushedUndoRef.current = true;
        }
        if (activeTool === "pencil") rememberColor(colorRef.current);
        uploadToViewer(hit);
        setHoverInfo(formatHoverInfo(hit));
        commitSnapshot(true);
      }
    },
    [commitSnapshot, formatHoverInfo, pushUndoSnapshot, rememberColor, uploadToViewer],
  );

  // Use capture-phase pointer events on the canvas so painting intercepts BEFORE OrbitControls spins.
  useEffect(() => {
    const canvas = stageCanvasRef.current;
    if (!canvas) return;

    const onPointerDown = (e: PointerEvent) => {
      const viewer = viewerRef.current;
      if (!viewer || viewer.disposed) return;

      // Right-click, middle-click, Shift+drag, Rotate tool, or Walking preview → always orbit smoothly.
      if (e.button !== 0 || e.shiftKey || toolRef.current === "rotate" || walkingRef.current) {
        viewer.controls.enabled = true;
        return;
      }

      const hit = raycastHit(e.clientX, e.clientY, toolRef.current === "eyedropper");
      if (!hit) {
        // Clicked empty background → let OrbitControls smoothly rotate the 3D character!
        viewer.controls.enabled = true;
        return;
      }

      // Hit the 3D model → paint directly without orbiting!
      e.stopPropagation();
      viewer.controls.enabled = false;
      canvas.setPointerCapture(e.pointerId);
      hoverHitRef.current = hit;
      // Lock the stroke's layer on pointerDown in Auto mode so drags don't flicker between Base & Overlay.
      if (layerRef.current === "auto") {
        strokeLayerRef.current = hit.partKey.endsWith("O") ? "overlay" : "base";
      } else {
        strokeLayerRef.current = layerRef.current;
      }

      strokePushedUndoRef.current = false;
      applyToolAt(hit);
      lastPaintedKeyRef.current = `${hit.partKey}:${hit.tx},${hit.ty}`;
      paintingRef.current = toolRef.current === "pencil" || toolRef.current === "eraser";
    };

    const onPointerMove = (e: PointerEvent) => {
      const viewer = viewerRef.current;
      if (!viewer || viewer.disposed) return;

      if (paintingRef.current) {
        const hit = raycastHit(e.clientX, e.clientY, false);
        hoverHitRef.current = hit;
        if (hit) {
          const key = `${hit.partKey}:${hit.tx},${hit.ty}`;
          setHoverInfo(formatHoverInfo(hit));
          if (key !== lastPaintedKeyRef.current) {
            lastPaintedKeyRef.current = key;
            applyToolAt(hit);
          }
        }
        return;
      }

      if (toolRef.current === "rotate" || walkingRef.current) {
        if (hoverHitRef.current) {
          hoverHitRef.current = null;
          setHoverInfo("");
          uploadToViewer(null);
        }
        return;
      }

      const hit = raycastHit(e.clientX, e.clientY, toolRef.current === "eyedropper");
      const prev = hoverHitRef.current;
      const changed =
        (!prev && !!hit) ||
        (!!prev && !hit) ||
        (prev && hit && (prev.tx !== hit.tx || prev.ty !== hit.ty || prev.partKey !== hit.partKey));
      if (changed) {
        hoverHitRef.current = hit;
        setHoverInfo(formatHoverInfo(hit));
        uploadToViewer(hit);
      }
    };

    const stopPaint = () => {
      const viewer = viewerRef.current;
      paintingRef.current = false;
      strokeLayerRef.current = null;
      strokePushedUndoRef.current = false;
      lastPaintedKeyRef.current = "";
      if (viewer && !viewer.disposed) {
        viewer.controls.enabled = true;
      }
    };

    const onPointerLeave = () => {
      stopPaint();
      if (hoverHitRef.current) {
        hoverHitRef.current = null;
        setHoverInfo("");
        uploadToViewer(null);
      }
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    canvas.addEventListener("pointerdown", onPointerDown, true);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", stopPaint);
    canvas.addEventListener("pointercancel", stopPaint);
    canvas.addEventListener("pointerleave", onPointerLeave);
    canvas.addEventListener("contextmenu", onContextMenu);

    return () => {
      canvas.removeEventListener("pointerdown", onPointerDown, true);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", stopPaint);
      canvas.removeEventListener("pointercancel", stopPaint);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("contextmenu", onContextMenu);
    };
  }, [applyToolAt, formatHoverInfo, raycastHit, uploadToViewer]);

  const isAddingOverlay = activeLayer === "overlay" && (tool === "pencil" || tool === "fill");
  const isDeletingOverlay = activeLayer === "overlay" && tool === "eraser";
  const allPartsVisible = BODY_GROUPS.every((g) => visibleParts[g.key]);

  return (
    <div className={`editor3d-root${compact ? " is-compact" : ""}`}>
      <div className="editor3d-toolbar">
        <div className="editor3d-tool-group" role="toolbar" aria-label="3D paint tools">
          {(
            [
              ["pencil", "Pencil (B)"],
              ["eraser", "Eraser (E)"],
              ["fill", "Fill Face (G)"],
              ["eyedropper", "Pick (I)"],
              ["rotate", "Rotate (R)"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`tool${tool === id && !walking ? " is-on" : ""}`}
              onClick={() => {
                if (id !== "rotate") setWalking(false);
                setTool(id);
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="editor3d-tool-group">
          <button
            type="button"
            className={`chip${brushSize === 1 ? " is-on" : ""}`}
            onClick={() => setBrushSize(1)}
            title="1×1 pixel brush"
          >
            1px
          </button>
          <button
            type="button"
            className={`chip${brushSize === 2 ? " is-on" : ""}`}
            onClick={() => setBrushSize(2)}
            title="2×2 pixel brush"
          >
            2px
          </button>
          <button
            type="button"
            className={`chip${symmetry ? " is-on" : ""}`}
            aria-pressed={symmetry}
            onClick={() => setSymmetry((v) => !v)}
            title="Mirror strokes across left/right limbs and center axis"
          >
            3D Mirror
          </button>
          <button type="button" className="chip" disabled={!canUndo} onClick={handleUndo} title="Undo (Ctrl+Z)">
            Undo
          </button>
          <button type="button" className="chip" disabled={!canRedo} onClick={handleRedo} title="Redo (Ctrl+Y)">
            Redo
          </button>
          <button type="button" className="chip" onClick={handleReset} title="Reset to loaded skin">
            Reset
          </button>
        </div>
      </div>

      <div className="editor3d-palette-bar">
        <label className="color-chip">
          <span>Color</span>
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Brush color" />
        </label>
        <div className="swatch-row">
          {QUICK_PALETTE.map((hex) => (
            <button
              key={hex}
              type="button"
              className={`swatch${color.toLowerCase() === hex ? " is-on" : ""}`}
              style={{ background: hex }}
              aria-label={`Color ${hex}`}
              onClick={() => setColor(hex)}
            />
          ))}
          {recentColors
            .filter((c) => !QUICK_PALETTE.includes(c))
            .slice(0, 4)
            .map((hex) => (
              <button
                key={hex}
                type="button"
                className={`swatch${color.toLowerCase() === hex ? " is-on" : ""}`}
                style={{ background: hex }}
                aria-label={`Recent color ${hex}`}
                onClick={() => setColor(hex)}
              />
            ))}
        </div>
      </div>

      <div className="editor3d-layers-bar">
        <div className="editor3d-layer-group">
          <span className="free-label">3D Overlay:</span>
          <button
            type="button"
            className={`chip${isAddingOverlay && !walking ? " is-on" : ""}`}
            aria-pressed={isAddingOverlay && !walking}
            onClick={() => {
              setWalking(false);
              setActiveLayer("overlay");
              setShowOverlay(true);
              setTool("pencil");
            }}
            title="Click or drag anywhere on the 3D character to add new raised 3D overlay voxels (Shortcut: A)"
          >
            + Add Overlay (A)
          </button>
          <button
            type="button"
            className={`chip${isDeletingOverlay && !walking ? " is-on is-danger" : ""}`}
            aria-pressed={isDeletingOverlay && !walking}
            onClick={() => {
              setWalking(false);
              setActiveLayer("overlay");
              setShowOverlay(true);
              setTool("eraser");
            }}
            title="Click or drag any raised 3D overlay voxel to delete it without touching Base skin (Shortcut: D)"
          >
            - Delete Overlay (D)
          </button>
          <button
            type="button"
            className="chip"
            onClick={handleClearVisibleOverlay}
            title="Delete all 3D overlay pixels on currently visible body parts (can Undo)"
          >
            {allPartsVisible ? "Clear Overlay" : "Clear Visible Overlay"}
          </button>
        </div>
        <div className="editor3d-layer-group">
          <span className="free-label">Paint layer:</span>
          <button
            type="button"
            className={`chip${activeLayer === "auto" ? " is-on" : ""}`}
            onClick={() => {
              setActiveLayer("auto");
              setShowBase(true);
              setShowOverlay(true);
            }}
            title="Paint or erase directly on whatever you see: opaque 3D overlay pixels OR base skin beneath"
          >
            Auto (Visible)
          </button>
          <button
            type="button"
            className={`chip${activeLayer === "overlay" ? " is-on" : ""}`}
            onClick={() => {
              setActiveLayer("overlay");
              setShowOverlay(true);
            }}
            title="Edit strictly on the raised 3D outer layer (hair, clips, gloves, armor)"
          >
            Overlay (3D)
          </button>
          <button
            type="button"
            className={`chip${activeLayer === "base" ? " is-on" : ""}`}
            onClick={() => {
              setActiveLayer("base");
              setShowBase(true);
            }}
            title="Paint strictly on the inner body layer"
          >
            Base (Body)
          </button>
          <label className="free-check">
            <input type="checkbox" checked={showBase} onChange={(e) => setShowBase(e.target.checked)} />
            Show Base
          </label>
          <label className="free-check">
            <input type="checkbox" checked={showOverlay} onChange={(e) => setShowOverlay(e.target.checked)} />
            Show Overlay
          </label>
        </div>
      </div>

      <div className="editor3d-stage-wrap">
        {webglFailed ? (
          <div className="preview-empty">WebGL is unavailable in this browser. Enable hardware acceleration to paint in 3D.</div>
        ) : (
          <canvas
            ref={stageCanvasRef}
            className={`editor3d-canvas${tool === "rotate" || walking ? " is-rotate" : " is-paint"}`}
            aria-label="Interactive 3D Minecraft skin editor. Drag on the character to paint, drag background or right-drag to rotate, scroll to zoom."
          />
        )}
        <div className="editor3d-hud-top">
          <span className="editor3d-hud-pill">
            {walking
              ? "Walking preview · Drag to rotate · Click Stop Walk (W) to paint"
              : hoverInfo || "Drag on model to paint · Drag background or right-drag to rotate · Scroll to zoom"}
          </span>
        </div>
        <div className="editor3d-camera-bar" role="group" aria-label="Camera angles and animation">
          {(
            [
              ["front", "Front"],
              ["back", "Back"],
              ["left", "Left"],
              ["right", "Right"],
              ["top", "Top"],
              ["iso", "3/4"],
            ] as const
          ).map(([preset, label]) => (
            <button key={preset} type="button" className="chip" onClick={() => setCameraPreset(preset)}>
              {label}
            </button>
          ))}
          <button
            type="button"
            className={`chip is-walk${walking ? " is-on" : ""}`}
            aria-pressed={walking}
            onClick={() => setWalking((v) => !v)}
            title="Preview your skin walking in 3D (Shortcut: W)"
          >
            {walking ? "⏸ Stop Walk" : "▶ Walk"}
          </button>
        </div>
      </div>

      <div className="editor3d-parts-bar">
        <span className="free-label">Hide / isolate parts:</span>
        <div className="chips">
          {BODY_GROUPS.map((g) => (
            <button
              key={g.key}
              type="button"
              className={`chip${visibleParts[g.key] ? " is-on" : ""}`}
              aria-pressed={visibleParts[g.key]}
              onClick={() => setVisibleParts((prev) => ({ ...prev, [g.key]: !prev[g.key] }))}
            >
              {g.label}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-mini" onClick={() => setShowUvRef((v) => !v)}>
          {showUvRef ? "Hide 2D UV map" : "Peek 2D UV map"}
        </button>
      </div>

      {/* Keep export/import hook canvas mounted (hidden unless user expands 2D UV peek). */}
      <div className="editor-canvas-wrap" style={showUvRef ? undefined : { display: "none" }}>
        <canvas
          ref={uvCanvasRef}
          className="editor-grid"
          width={SIZE}
          height={SIZE}
          style={{ width: 256, height: 256, imageRendering: "pixelated" }}
          aria-label="Live 64x64 UV map preview"
        />
      </div>
    </div>
  );
}
