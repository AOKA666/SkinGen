import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { InnerChrome } from "../components/Layout";
import { ParamDesignPanel } from "../components/ParamDesignPanel";
import { PixelEditor, exportEditorPng, importEditorPng } from "../components/PixelEditor";
import { SkinPreview3D, type PreviewAngle } from "../components/SkinPreview3D";
import { ApiError, apiErrorMessage, getSession, requestExport } from "../lib/api";
import { assembleSpecBlobs } from "../lib/param-skin-client";
import { PARAM_PRESETS, PRESETS, type ParamPresetLook } from "../lib/presets";
import { applySession, useWorkbench } from "../lib/workbench-store";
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
  const [paramBusy, setParamBusy] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  const lastBlobUrlRef = useRef<string | null>(null);
  const session = useWorkbench().session;
  const signedIn = session?.subject.subject_type === "user";

  // Session rides the same workbench store as the homepage tool, so the
  // parameter panel unlocks for members and stays preset-only for guests.
  useEffect(() => {
    let cancelled = false;
    getSession()
      .then((s) => {
        if (!cancelled) applySession(s);
      })
      .catch(() => {
        /* guest or offline — the panel stays in guest mode */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const applySkinUrl = (url: string, name: string) => {
    if (lastBlobUrlRef.current && lastBlobUrlRef.current !== url) {
      URL.revokeObjectURL(lastBlobUrlRef.current);
    }
    if (url.startsWith("blob:")) lastBlobUrlRef.current = url;
    setSkinUrl(url);
    setMsg(`${name} loaded — preview, edit, and download stay free.`);
  };

  const applyParamPreset = async (preset: ParamPresetLook) => {
    if (paramBusy) return;
    setParamBusy(true);
    setMsg("");
    try {
      const result = await assembleSpecBlobs(preset.spec);
      applySkinUrl(URL.createObjectURL(result.worn), preset.name);
      setModel(result.spec.slim ? "slim" : "classic");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "That preset could not be rendered.");
    } finally {
      setParamBusy(false);
    }
  };

  const download = async (format: "png" | "mcpack") => {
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
        <section className="editor-presets" aria-label="Preset skin looks">
          <div className="panel-head">
            <span>Preset looks</span>
            <span>Free · no sign-in needed</span>
          </div>
          <div className="preset-grid">
            {PARAM_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="preset-tile"
                disabled={paramBusy}
                onClick={() => void applyParamPreset(preset)}
              >
                <span
                  className="preset-swatch"
                  style={{
                    background: `linear-gradient(135deg, ${preset.spec.top.color} 0 36%, ${preset.spec.hat.color} 36% 54%, ${preset.spec.skin} 54% 70%, ${preset.spec.bottom.color} 70% 100%)`,
                  }}
                  aria-hidden="true"
                />
                <span className="preset-name">{preset.name}</span>
                <span className="preset-badge">New</span>
              </button>
            ))}
            {PRESETS.map((look) => (
              <button
                key={look.id}
                type="button"
                className="preset-tile"
                disabled={paramBusy}
                onClick={() => applySkinUrl(look.skin, look.name)}
              >
                <img src={look.card} alt="" width={56} height={70} loading="lazy" />
                <span className="preset-name">{look.name}</span>
              </button>
            ))}
          </div>
        </section>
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
        <div className="editor-param-card editor-card">
          <div className="panel-head">
            <span>Custom parameters</span>
            <span>{signedIn ? "Member · unlocked" : "Presets only · log in to customize"}</span>
          </div>
          <ParamDesignPanel
            busy={paramBusy}
            onApply={(result) => {
              applySkinUrl(URL.createObjectURL(result.worn), result.name);
              setModel(result.spec.slim ? "slim" : "classic");
            }}
          />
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
