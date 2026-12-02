import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { InnerChrome } from "../components/Layout";
import { PixelEditor, exportEditorPng, importEditorPng } from "../components/PixelEditor";
import { SkinPreview3D, type PreviewAngle } from "../components/SkinPreview3D";
import { ApiError, requestExport } from "../lib/api";
import type { SkinModel } from "@contracts/types";

/**
 * /editor is the same tool as the homepage (edit / preview / download).
 * Index/canonical is [待确认] — this preview treats the route as noindex
 * and does not invent a canonical.
 */
export default function EditorPage() {
  const [skinUrl, setSkinUrl] = useState<string | null>("/assets/skins/blank-classic-64.png");
  const [model, setModel] = useState<SkinModel>("classic");
  const [angle, setAngle] = useState<PreviewAngle>("front");
  const [msg, setMsg] = useState("");
  const importRef = useRef<HTMLInputElement>(null);

  const download = async (format: "png" | "mcpack") => {
    const canvas = document.querySelector(".editor-canvas-wrap canvas") as HTMLCanvasElement | null;
    const dataUrl = exportEditorPng(canvas);
    if (!dataUrl) {
      setMsg("请先导入或绘制一张 64×64 皮肤。");
      return;
    }
    const pngBase64 = dataUrl.includes(",") ? dataUrl.slice(dataUrl.indexOf(",") + 1) : dataUrl;
    try {
      const res = await requestExport({ format, model, pngBase64 });
      const file = await fetch(res.export.download_url, { credentials: "same-origin" });
      if (!file.ok) throw new Error("The download is not available.");
      const blob = await file.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = format === "mcpack" ? "skingen-skin.mcpack" : "skingen-skin.png";
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "下载失败。");
    }
  };

  return (
    <InnerChrome>
      <main id="main" className="wrap">
        <div className="page-head">
          <p className="kicker">与首页相同的工具</p>
          <h1>编辑并预览你的皮肤</h1>
        </div>
        <div className="prose">
          <p>
            导入一张 64×64 皮肤 PNG，在 3D 中预览并编辑像素，然后下载干净的文件。导入和编辑不会消耗生成次数。这个页面不是公开图库。
          </p>
        </div>
        <div className="btn-row" style={{ margin: "12px 0 20px" }}>
          <button type="button" className="btn btn-primary" onClick={() => importRef.current?.click()}>
            导入皮肤 PNG
          </button>
          <button type="button" className="btn" onClick={() => void download("png")}>
            下载 PNG
          </button>
          <button type="button" className="btn" onClick={() => void download("mcpack")}>
            下载 .mcpack
          </button>
          <Link className="btn" to="/">
            Back to the generator
          </Link>
        </div>
        {msg && <p className="callout callout-error">{msg}</p>}
        <div className="studio-result">
          <div>
            <div className="toggle">
              <div className="toggle-label">纤细或经典</div>
              <div className="chips" role="group" aria-label="纤细或经典">
                <button type="button" className={`chip${model === "slim" ? " is-on" : ""}`} onClick={() => setModel("slim")}>
                  纤细
                </button>
                <button
                  type="button"
                  className={`chip${model === "classic" ? " is-on" : ""}`}
                  onClick={() => setModel("classic")}
                >
                  经典
                </button>
              </div>
            </div>
          </div>
          <div className="studio-panes">
            <div className="preview-card">
              <div className="panel-head">
                <span>预览</span>
                <span>64×64 PNG</span>
              </div>
              <div className="preview">
                <p className="helper">预览会自行缓慢旋转。拖动可转动，放大后查看正面、背面和手臂，再下载。</p>
                {skinUrl && <SkinPreview3D skinUrl={skinUrl} model={model} angle={angle} />}
                <div className="chips">
                  {(["front", "back", "arms"] as PreviewAngle[]).map((a) => (
                    <button key={a} type="button" className={`chip${angle === a ? " is-on" : ""}`} onClick={() => setAngle(a)}>
                      {a === "front" ? "正面" : a === "back" ? "背面" : "手臂"}
                    </button>
                  ))}
                </div>
                <p className="preview-note">
                  预览会自行缓慢旋转——拖动可接管视角，滚动或捏合可缩放。这是实时 WebGL 预览，不是静态图。
                </p>
              </div>
            </div>
            <div className="editor-card">
              <div className="panel-head">
                <span>像素编辑器</span>
                <span>底层 / 叠加层</span>
              </div>
              <PixelEditor skinUrl={skinUrl} />
            </div>
          </div>
        </div>
        <input
          ref={importRef}
          type="file"
          accept="image/png"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const canvas = document.querySelector(".editor-canvas-wrap canvas") as HTMLCanvasElement | null;
            try {
              await importEditorPng(canvas, file);
              setSkinUrl(URL.createObjectURL(file));
              setMsg("");
            } catch {
              setMsg("This file does not look like a standard 64×64 skin PNG.");
            }
          }}
        />
      </main>
    </InnerChrome>
  );
}
