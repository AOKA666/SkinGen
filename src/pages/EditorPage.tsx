import { useStarter } from "../lib/use-starter";
import { Tips, selectedSkin } from "./Tools";
import tools from "../../shared/tools.json";
import { track } from "../lib/site-events";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { InnerChrome } from "../components/Layout";
import { exportEditorPng, importEditorPng } from "../components/PixelEditor";
import { SkinEditor3D } from "../components/SkinEditor3D";
import { FREE_BUILDER_PRESETS } from "../components/FreeSkinBuilder";
import { ApiError, apiErrorMessage, requestExport } from "../lib/api";
import { pixelsToPngBlob } from "../lib/param-skin-client";
import { render, sanitize } from "@shared/param-skin/index.ts";
import QuotaBadge from "../components/QuotaBadge";
import { ShareSkinModal } from "../components/ShareSkinModal";
import { clearGlobalError, reportGlobalError, useWorkbench } from "../lib/workbench-store";
import type { SkinModel } from "@contracts/types";

/**
 * /editor — direct 3D Minecraft skin editor (paint on the 3D character, no 2D UV guesswork).
 */
const BLANK_SKIN_URL = "/assets/skins/blank-classic-64.png";

export default function EditorPage() {
  const { hash } = useLocation();
  const params = new URLSearchParams(hash.slice(1));
  const job = params.get("skin");
  const shareId = params.get("share");
  const slim = params.get("model") === "slim";
  return <Editor key={hash} job={job} shareId={shareId} slim={slim} />;
}

function Editor({ job, shareId, slim }: { job: string | null; shareId: string | null; slim: boolean }) {
  const tool = tools.find(t => t.path === location.pathname);
  const sample = tool ? selectedSkin() : undefined;
  const [status, setStatus] = useState(job || shareId ? "loading" : "ready");
  const [skinUrl, setSkinUrl] = useState<string | null>(sample?.skin ?? BLANK_SKIN_URL);
  const [skinLabel, setSkinLabel] = useState<string>(sample?.title ?? "Blank template");
  const [model, setModel] = useState<SkinModel>((job || shareId) && slim ? "slim" : "classic");
  const [shareOpen, setShareOpen] = useState(false);
  const { gate } = useWorkbench();
  const showStarter = useStarter(Boolean(gate?.kind === "gems"));
  const importRef = useRef<HTMLInputElement>(null);
  const ownedBlobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (ownedBlobUrlRef.current) URL.revokeObjectURL(ownedBlobUrlRef.current);
    };
  }, []);

  const setManagedBlobUrl = (blob: Blob, label: string) => {
    const next = URL.createObjectURL(blob);
    if (ownedBlobUrlRef.current) URL.revokeObjectURL(ownedBlobUrlRef.current);
    ownedBlobUrlRef.current = next;
    setSkinUrl(next);
    setSkinLabel(label);
    clearGlobalError();
  };

  useEffect(() => {
    const fetchUrl = job
      ? "/api/jobs/" + encodeURIComponent(job) + "/asset"
      : shareId
        ? "/api/share/" + encodeURIComponent(shareId) + "/skin.png"
        : null;
    if (!fetchUrl) return;
    const controller = new AbortController();
    fetch(fetchUrl, {
      cache: "no-store", signal: controller.signal,
    }).then(async response => {
      if (!response.ok || !response.headers.get("content-type")?.startsWith("image/png")) throw new Error();
      const blob = await response.blob();
      const bitmap = await createImageBitmap(blob);
      const valid = bitmap.width === 64 && bitmap.height === 64;
      bitmap.close();
      if (!valid) throw new Error();
      if (controller.signal.aborted) return;
      setManagedBlobUrl(blob, shareId ? "Shared skin" : "My skins");
      setStatus("ready");
    }).catch(() => {
      if (!controller.signal.aborted) setStatus("error");
    });
    return () => controller.abort();
  }, [job, shareId]);

  if (status !== "ready") return (
    <InnerChrome>
      <main id="main" className="wrap-narrow">
        {status === "loading" ? <p role="status">Loading your skin...</p> : (
          <div className="page-head">
            <p role="alert">Could not open this skin. Check your connection, sign-in and skin expiration.</p>
            <Link className="btn" to="/account">Back to My skins</Link>
          </div>
        )}
      </main>
      {tool && <Tips tool={tool} />}
    </InnerChrome>
  );

  const loadStarterPreset = async (index = 0) => {
    const preset = FREE_BUILDER_PRESETS[index] ?? FREE_BUILDER_PRESETS[0]!;
    const clean = sanitize(preset.spec);
    setModel(clean.slim ? "slim" : "classic");
    const { pixels } = render(clean, false);
    const blob = await pixelsToPngBlob(pixels, 64, 64);
    setManagedBlobUrl(blob, preset.name);
  };

  const download = async (format: "png" | "mcpack") => {
    const canvas = document.querySelector(".editor-canvas-wrap canvas") as HTMLCanvasElement | null;
    const dataUrl = exportEditorPng(canvas);
    if (!dataUrl) {
      reportGlobalError("Import or paint a 64×64 skin first.");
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
      track("download", { format });
      a.remove();
      clearGlobalError();
    } catch (err) {
      reportGlobalError(
        err instanceof ApiError
          ? apiErrorMessage(err.code, err.message)
          : "The download could not be prepared. Please try again.",
        () => void download(format),
      );
    }
  };

  return (
    <InnerChrome>
      <main id="main" className="wrap editor-page-main">
        <div className="editor-page-topbar">
          <div className="editor-page-title">
            <h1>{tool?.h ?? "3D Skin Editor"}</h1>
            {job && (
              <span className="editor-page-hint">
                Download edits before leaving · Original in <Link to="/account">My skins</Link>
              </span>
            )}
          </div>
          <div className="editor-page-actions">
            <button type="button" className="btn btn-mini" onClick={() => importRef.current?.click()}>
              Import PNG
            </button>
            <button type="button" className="btn btn-mini" onClick={() => void loadStarterPreset(0)}>
              Hero starter
            </button>
            <button type="button" className="btn btn-mini" onClick={() => void loadStarterPreset(1)}>
              Web Hero
            </button>
            <button type="button" className="btn btn-mini" onClick={() => setShareOpen(true)}>
              Share
            </button>
            <button type="button" className="btn btn-mini" onClick={() => void download("mcpack")}>
              .mcpack
            </button>
            <button type="button" className="btn btn-primary btn-mini" onClick={() => void download("png")}>
              Download PNG
            </button>
            <Link className="btn btn-mini" to="/">
              Generator
            </Link>
          </div>
        </div>
        {gate?.kind === "gems" && (
          <div className="error-banner" role="alert">
            <div className="callout">
              <p className="title">Not enough Emerald gems</p>
              <p>
                Each custom generation costs {gate.cost} Emerald gem{gate.cost === 1 ? "" : "s"}, and your wallet has{" "}
                {gate.balance}. Top up gems to keep creating custom skins — preset skins and 3D editing stay free.
              </p>
              <div className="btn-row">
                {showStarter && (<Link className="btn btn-primary" to="/pricing?buy=emerald_10">First purchase · 10 Emeralds — $0.99</Link>)}
                <Link className="btn btn-primary" to="/pricing?buy=emerald_20">
                  20 Emeralds — $5.00
                </Link>
                <Link className="btn btn-primary" to="/pricing?buy=emerald_100">
                  100 Emeralds — $15.00
                </Link>
                <Link className="btn" to={gate.pricingHref}>
                  View pricing
                </Link>
              </div>
            </div>
          </div>
        )}

        <div className="editor3d-page-card">
          <div className="panel-head">
            <span>3D Direct Editor · {skinLabel}</span>
            <div className="chips" role="group" aria-label="Slim or Classic">
              <button
                type="button"
                className={`chip${model === "classic" ? " is-on" : ""}`}
                onClick={() => setModel("classic")}
              >
                Classic (4px)
              </button>
              <button
                type="button"
                className={`chip${model === "slim" ? " is-on" : ""}`}
                onClick={() => setModel("slim")}
              >
                Slim (3px)
              </button>
            </div>
          </div>
          <SkinEditor3D skinUrl={skinUrl} model={model} />
        </div>

        <div className="editor-page-footer-info">
          <div className="prose">
            <p>
              {tool?.description ??
                "Paint, fill, erase, and add or remove 3D overlay voxels directly on the Minecraft character — no confusing unwrapped UV sheet. Import any 64×64 PNG or load a free starter preset above, then export PNG or .mcpack."}
            </p>
          </div>
          <QuotaBadge />
        </div>

        <ShareSkinModal
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          model={model}
          defaultTitle={skinLabel === "Blank template" ? null : skinLabel}
          skinSource={
            (document.querySelector(".editor-canvas-wrap canvas") as HTMLCanvasElement | null) || skinUrl
          }
          includePngBytes
          analyticsSource="editor"
        />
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
              setManagedBlobUrl(file, file.name);
            } catch {
              reportGlobalError("This file does not look like a standard 64×64 skin PNG.", () =>
                importRef.current?.click(),
              );
            }
          }}
        />
      </main>
      {tool && <Tips tool={tool} />}
    </InnerChrome>
  );
}
