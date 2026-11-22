import { useEffect, useRef, useState } from "react";

export type EditorTool = "pencil" | "eraser" | "fill" | "eyedropper";
export type EditorLayer = "base" | "overlay";

interface Props {
  skinUrl: string | null;
  onPixelsChange?: () => void;
}

const SIZE = 64;
const SCALE = 8;

function createLayer(fillOpaque = true): ImageData {
  const data = new ImageData(SIZE, SIZE);
  if (fillOpaque) {
    // Transparent by default except we keep whatever is loaded.
  }
  return data;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load skin"));
    img.src = url;
  });
}

function getIndex(x: number, y: number): number {
  return (y * SIZE + x) * 4;
}

function colorAt(data: ImageData, x: number, y: number): [number, number, number, number] {
  const i = getIndex(x, y);
  return [data.data[i], data.data[i + 1], data.data[i + 2], data.data[i + 3]];
}

function putPixel(data: ImageData, x: number, y: number, c: [number, number, number, number]) {
  const i = getIndex(x, y);
  data.data[i] = c[0];
  data.data[i + 1] = c[1];
  data.data[i + 2] = c[2];
  data.data[i + 3] = c[3];
}

function same(a: [number, number, number, number], b: [number, number, number, number]): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

function flood(data: ImageData, x: number, y: number, next: [number, number, number, number]) {
  const start = colorAt(data, x, y);
  if (same(start, next)) return;
  const stack = [[x, y]];
  const seen = new Uint8Array(SIZE * SIZE);
  while (stack.length) {
    const [cx, cy] = stack.pop()!;
    if (cx < 0 || cy < 0 || cx >= SIZE || cy >= SIZE) continue;
    const key = cy * SIZE + cx;
    if (seen[key]) continue;
    if (!same(colorAt(data, cx, cy), start)) continue;
    seen[key] = 1;
    putPixel(data, cx, cy, next);
    stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
  }
}

export function PixelEditor({ skinUrl, onPixelsChange }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const baseRef = useRef<ImageData>(createLayer());
  const overlayRef = useRef<ImageData>(createLayer());
  const [tool, setTool] = useState<EditorTool>("pencil");
  const [symmetry, setSymmetry] = useState(false);
  const [activeLayer, setActiveLayer] = useState<EditorLayer>("base");
  const [showBase, setShowBase] = useState(true);
  const [showOverlay, setShowOverlay] = useState(true);
  const [color, setColor] = useState("#2c261f");
  const drawing = useRef(false);

  const redraw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, SIZE, SIZE);
    const tmp = document.createElement("canvas");
    tmp.width = SIZE;
    tmp.height = SIZE;
    const tctx = tmp.getContext("2d")!;
    if (showBase) {
      tctx.putImageData(baseRef.current, 0, 0);
      ctx.drawImage(tmp, 0, 0);
    }
    if (showOverlay) {
      tctx.clearRect(0, 0, SIZE, SIZE);
      tctx.putImageData(overlayRef.current, 0, 0);
      ctx.drawImage(tmp, 0, 0);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!skinUrl) return;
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
        const full = ctx.getImageData(0, 0, SIZE, SIZE);
        // A standard skin keeps base in the upper/body regions and overlay in the
        // second 32-pixel band. We still treat the whole file as one paintable
        // 64×64 with a user-selected active layer (base vs overlay copies).
        baseRef.current = full;
        overlayRef.current = new ImageData(new Uint8ClampedArray(full.data), SIZE, SIZE);
        // Overlay starts as a transparent copy of empty overlay pixels only when
        // the source has a real overlay; for editing we keep the same pixels and
        // let the user choose which layer to paint. To avoid doubling, clear
        // overlay to transparent on first load, then the visible composite is base.
        const ov = new ImageData(SIZE, SIZE);
        overlayRef.current = ov;
        redraw();
        onPixelsChange?.();
      } catch {
        /* leave blank */
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skinUrl]);

  const layer = () => (activeLayer === "base" ? baseRef.current : overlayRef.current);

  const paintAt = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
    const data = layer();
    const hex = color.replace("#", "");
    const rgb: [number, number, number, number] = [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
      255,
    ];
    const apply = (px: number, py: number) => {
      if (tool === "pencil") putPixel(data, px, py, rgb);
      else if (tool === "eraser") putPixel(data, px, py, [0, 0, 0, 0]);
      else if (tool === "fill") flood(data, px, py, rgb);
      else if (tool === "eyedropper") {
        const c = colorAt(data, px, py);
        if (c[3] > 0) {
          const h = `#${c[0].toString(16).padStart(2, "0")}${c[1].toString(16).padStart(2, "0")}${c[2]
            .toString(16)
            .padStart(2, "0")}`;
          setColorHex(h);
        }
      }
    };
    apply(x, y);
    if (symmetry) apply(SIZE - 1 - x, y);
    redraw();
    onPixelsChange?.();
  };

  const setColorHex = (h: string) => setColor(h);

  const posFromEvent = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * SIZE);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * SIZE);
    return { x, y };
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = tool !== "fill" && tool !== "eyedropper";
    const { x, y } = posFromEvent(e);
    paintAt(x, y);
    if (tool === "fill" || tool === "eyedropper") drawing.current = false;
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const { x, y } = posFromEvent(e);
    paintAt(x, y);
  };
  const onUp = () => {
    drawing.current = false;
  };

  const exportPngDataUrl = (): string => {
    const c = document.createElement("canvas");
    c.width = SIZE;
    c.height = SIZE;
    const ctx = c.getContext("2d")!;
    const tmp = document.createElement("canvas");
    tmp.width = SIZE;
    tmp.height = SIZE;
    const tctx = tmp.getContext("2d")!;
    tctx.putImageData(baseRef.current, 0, 0);
    ctx.drawImage(tmp, 0, 0);
    tctx.clearRect(0, 0, SIZE, SIZE);
    tctx.putImageData(overlayRef.current, 0, 0);
    ctx.drawImage(tmp, 0, 0);
    return c.toDataURL("image/png");
  };

  const importFile = async (file: File) => {
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url);
      if (img.naturalWidth !== 64 || img.naturalHeight !== 64) {
        throw new Error("not-64");
      }
      const c = document.createElement("canvas");
      c.width = SIZE;
      c.height = SIZE;
      const ctx = c.getContext("2d")!;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0);
      baseRef.current = ctx.getImageData(0, 0, SIZE, SIZE);
      overlayRef.current = new ImageData(SIZE, SIZE);
      redraw();
      onPixelsChange?.();
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  // Expose methods via dataset hook: parent gets a ref-like callback through window? Better use imperative handle.
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    (el as HTMLCanvasElement & { __export?: () => string; __import?: (f: File) => Promise<void> }).__export = exportPngDataUrl;
    (el as HTMLCanvasElement & { __export?: () => string; __import?: (f: File) => Promise<void> }).__import = importFile;
  });

  return (
    <div className="editor-pane">
      <p className="helper">
        Edit pixels here — pencil, eraser, fill, eyedropper, and horizontal symmetry, plus base and overlay layers.
      </p>
      <div className="tool-row" role="toolbar" aria-label="Pixel tools">
        <button type="button" className={`tool${tool === "pencil" ? " is-on" : ""}`} onClick={() => setTool("pencil")}>
          Pencil
        </button>
        <button type="button" className={`tool${tool === "eraser" ? " is-on" : ""}`} onClick={() => setTool("eraser")}>
          Eraser
        </button>
        <button type="button" className={`tool${tool === "fill" ? " is-on" : ""}`} onClick={() => setTool("fill")}>
          Fill
        </button>
        <button type="button" className={`tool${tool === "eyedropper" ? " is-on" : ""}`} onClick={() => setTool("eyedropper")}>
          Eyedropper
        </button>
        <button
          type="button"
          className={`tool${symmetry ? " is-on" : ""}`}
          aria-pressed={symmetry}
          onClick={() => setSymmetry((v) => !v)}
        >
          Horizontal symmetry
        </button>
      </div>
      <div className="layer-row">
        <button
          type="button"
          className={`chip${activeLayer === "base" ? " is-on" : ""}`}
          onClick={() => {
            setActiveLayer("base");
            setShowBase(true);
          }}
        >
          Base
        </button>
        <button
          type="button"
          className={`chip${activeLayer === "overlay" ? " is-on" : ""}`}
          onClick={() => {
            setActiveLayer("overlay");
            setShowOverlay(true);
          }}
        >
          Overlay
        </button>
        <label className="helper" style={{ margin: 0 }}>
          <input type="checkbox" checked={showBase} onChange={(e) => { setShowBase(e.target.checked); queueMicrotask(redraw); }} /> Show
          base
        </label>
        <label className="helper" style={{ margin: 0 }}>
          <input
            type="checkbox"
            checked={showOverlay}
            onChange={(e) => {
              setShowOverlay(e.target.checked);
              queueMicrotask(redraw);
            }}
          />{" "}
          Show overlay
        </label>
      </div>
      <div className="color-row">
        <label>
          Color <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        </label>
      </div>
      <div className="editor-canvas-wrap">
        <canvas
          ref={canvasRef}
          className="editor-grid"
          width={SIZE}
          height={SIZE}
          style={{ width: SIZE * 4, maxWidth: "100%", height: "auto" }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerLeave={onUp}
        />
      </div>
    </div>
  );
}

export function exportEditorPng(canvas: HTMLCanvasElement | null): string | null {
  const ext = canvas as (HTMLCanvasElement & { __export?: () => string }) | null;
  return ext?.__export ? ext.__export() : null;
}

export async function importEditorPng(canvas: HTMLCanvasElement | null, file: File): Promise<void> {
  const ext = canvas as (HTMLCanvasElement & { __import?: (f: File) => Promise<void> }) | null;
  if (!ext?.__import) throw new Error("Editor is not ready");
  await ext.__import(file);
}

void SCALE;
