import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { InnerChrome } from "../components/Layout";
import { PixelEditor, exportEditorPng, importEditorPng } from "../components/PixelEditor";
import { SkinPreview3D, type PreviewAngle } from "../components/SkinPreview3D";
import { ApiError, apiErrorMessage, requestExport } from "../lib/api";
import { track } from "../lib/site-events";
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
    track("export_clicked", { format, page: "editor" });
    const canvas = document.querySelector(".editor-canvas-wrap canvas") as HTMLCanvasElement | null;
    const dataUrl = exportEditorPng(canvas);
    if (!dataUrl) {
      setMsg("Import or paint a 64×64 skin first.");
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
      setMsg(
        err instanceof ApiError
          ? apiErrorMessage(err.code, err.message)
          : "The download could not be prepared. Please try again.",
      );
    }
  };

  return (
    <InnerChrome>
      <main id="main" className="wrap">
        <div className="page-head">
          <p className="kicker">Same tool as the homepage</p>
          <h1>Edit and preview your skin</h1>
        </div>
        <div className="prose">
          <p>
            Import a 64×64 skin PNG, preview it in 3D, edit pixels, then download a clean file. Importing and editing do
            not use a generation. SkinGen is not a public gallery.
          </p>
        </div>
        <div className="btn-row" style={{ margin: "12px 0 8px" }}>
          <button type="button" className="btn btn-primary" onClick={() => importRef.current?.click()}>
            Import a skin PNG
          </button>
          <button type="button" className="btn" onClick={() => void download("png")}>
            Download PNG
          </button>
          <button type="button" className="btn" onClick={() => void download("mcpack")}>
            Download .mcpack
          </button>
          <Link className="btn" to="/">
            Back to the generator
          </Link>
        </div>
        <aside className="pricing-upsell" aria-label="Paid generation plans">
          <div>
            <p className="pricing-upsell-title">Need more Emerald?</p>
            <p className="pricing-upsell-copy">
              View one-time paid plans for $5.00 (20 Emerald) or $15.00 (100 Emerald). There is no automatic renewal.
            </p>
          </div>
          <Link className="btn btn-primary" to="/pricing">
            View pricing
          </Link>
        </aside>
        {msg && <p className="callout callout-error">{msg}</p>}
        <div className="studio-result">
          <div>
            <div className="toggle">
              <div className="toggle-label">Slim or Classic</div>
              <div className="chips" role="group" aria-label="Slim or Classic">
                <button type="button" className={`chip${model === "slim" ? " is-on" : ""}`} onClick={() => setModel("slim")}>
                  Slim
                </button>
                <button
                  type="button"
                  className={`chip${model === "classic" ? " is-on" : ""}`}
                  onClick={() => setModel("classic")}
                >
                  Classic
                </button>
              </div>
            </div>
          </div>
          <div className="studio-panes">
            <div className="preview-card">
              <div className="panel-head">
                <span>Preview</span>
                <span>64×64 PNG</span>
              </div>
              <div className="preview">
                <p className="helper">The preview slowly rotates on its own. Drag to turn it, zoom in, and check the front, back, and arms before you download.</p>
                {skinUrl && <SkinPreview3D skinUrl={skinUrl} model={model} angle={angle} />}
                <div className="chips">
                  {(["front", "back", "arms"] as PreviewAngle[]).map((a) => (
                    <button key={a} type="button" className={`chip${angle === a ? " is-on" : ""}`} onClick={() => setAngle(a)}>
                      {a === "front" ? "Front" : a === "back" ? "Back" : "Arms"}
                    </button>
                  ))}
                </div>
                <p className="preview-note">
                  It slowly rotates on its own — drag to take over, or scroll or pinch to zoom. This is a live WebGL preview, not a static image.
                </p>
              </div>
            </div>
            <div className="editor-card">
              <div className="panel-head">
                <span>Pixel editor</span>
                <span>Base / Overlay</span>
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
