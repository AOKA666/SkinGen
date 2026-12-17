import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { InnerChrome } from "../components/Layout";
import { PixelEditor, exportEditorPng, importEditorPng } from "../components/PixelEditor";
import { SkinPreview3D, type PreviewAngle } from "../components/SkinPreview3D";
import { ApiError, apiErrorMessage, requestExport } from "../lib/api";
import { useWorkbench } from "../lib/workbench-store";
import type { SkinModel } from "@contracts/types";

/**
 * /editor is the same tool as the homepage (edit / preview / download).
 * Index/canonical is [待确认] — this preview treats the route as noindex
 * and does not invent a canonical.
 */
/** Built-in placeholder sheet; a skin of your own exists only after an import. */
const BLANK_SKIN_URL = "/assets/skins/blank-classic-64.png";

export default function EditorPage() {
  const [skinUrl, setSkinUrl] = useState<string | null>(BLANK_SKIN_URL);
  const [model, setModel] = useState<SkinModel>("classic");
  const [angle, setAngle] = useState<PreviewAngle>("front");
  const [msg, setMsg] = useState("");
  /** Retry for the fixed error banner: re-runs the failed download or reopens the import picker. */
  const [retryAction, setRetryAction] = useState<{ label: string; run: () => void } | null>(null);
  const [editorFlash, setEditorFlash] = useState(false);
  const { gate } = useWorkbench();
  const importRef = useRef<HTMLInputElement>(null);
  const editorCardRef = useRef<HTMLDivElement>(null);
  const editorFlashTimer = useRef<number | null>(null);

  // The prominent "Edit skin" entry stays disabled until a real skin is
  // loaded, so it never suggests editing before there is a skin to edit.
  const hasSkin = skinUrl !== null && skinUrl !== BLANK_SKIN_URL;

  useEffect(() => {
    return () => {
      if (editorFlashTimer.current != null) window.clearTimeout(editorFlashTimer.current);
    };
  }, []);

  const openEditor = () => {
    if (!hasSkin) return;
    editorCardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    setEditorFlash(true);
    if (editorFlashTimer.current != null) window.clearTimeout(editorFlashTimer.current);
    editorFlashTimer.current = window.setTimeout(() => setEditorFlash(false), 1500);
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
      setMsg("");
      setRetryAction(null);
    } catch (err) {
      setMsg(
        err instanceof ApiError
          ? apiErrorMessage(err.code, err.message)
          : "The download could not be prepared. Please try again.",
      );
      setRetryAction({ label: "Try again", run: () => void download(format) });
    }
  };

  return (
    <InnerChrome>
      <main id="main" className="wrap">
        <div className="page-head">
          <p className="kicker">Same tool as the homepage</p>
          <h1>Edit and preview your skin</h1>
        </div>
        {gate?.kind === "signin" && (
          <div className="callout" role="status">
            <p>
              Guest generation is temporarily unavailable for this session (for example an expired session or the daily
              guest budget pause). Sign in to keep generating — your first sign-in includes a free Emerald gem, and
              every custom generation uses one gem. Editing, previewing, and downloading stay available without an
              account.
            </p>
            <p>
              <Link className="btn btn-primary" to={gate.signInHref}>
                Sign in with Google
              </Link>
            </p>
          </div>
        )}
        {gate?.kind === "gems" && (
          <div className="error-banner" role="alert">
            <div className="callout">
            <p className="title">Not enough Emerald gems</p>
            <p>
              Each custom generation costs {gate.cost} Emerald gem{gate.cost === 1 ? "" : "s"}, and your wallet has{" "}
              {gate.balance}. Top up gems to keep creating custom skins — preset skins stay free.
            </p>
            <div className="btn-row">
              <Link className="btn btn-primary" to={gate.pricingHref}>
                20 Emeralds — $5.00
              </Link>
              <Link className="btn btn-primary" to={gate.pricingHref}>
                100 Emeralds — $15.00
              </Link>
              <Link className="btn" to={gate.pricingHref}>
                View pricing
              </Link>
            </div>
          </div>
          </div>
        )}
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
        {msg && (
          <div className="error-banner" role="alert">
            <div className="callout callout-error">
              <p>{msg}</p>
              <div className="btn-row">
                {retryAction && (
                  <button type="button" className="btn btn-primary" onClick={retryAction.run}>
                    {retryAction.label}
                  </button>
                )}
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setMsg("");
                    setRetryAction(null);
                  }}
                >
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        )}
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
            <div className="result-edit-cta-row">
              <button
                type="button"
                className="btn-edit-skin"
                aria-disabled={!hasSkin}
                title={hasSkin ? "Open the pixel editor" : "Import a skin PNG first"}
                onClick={openEditor}
              >
                <svg
                  viewBox="0 0 16 16"
                  width="18"
                  height="18"
                  aria-hidden="true"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M11.5 2.5l2 2L6 12H4v-2l7.5-7.5z" />
                  <path d="M10.2 3.8l2 2" />
                </svg>
                Edit skin
              </button>
              {!hasSkin && <p className="helper">Import a skin PNG first, then edit its pixels here.</p>}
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
            <div className={`editor-card${editorFlash ? " edit-target-flash" : ""}`} ref={editorCardRef}>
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
              setRetryAction(null);
            } catch {
              setMsg("This file does not look like a standard 64×64 skin PNG.");
              setRetryAction({ label: "Choose another file", run: () => importRef.current?.click() });
            }
          }}
        />
      </main>
    </InnerChrome>
  );
}
