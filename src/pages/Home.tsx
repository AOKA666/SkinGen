import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Footer, Nav, Skip } from "../components/Layout";
import { PixelEditor, exportEditorPng, importEditorPng } from "../components/PixelEditor";
import { SkinPreview3D } from "../components/SkinPreview3D";
import { getSession, jobRawUrl, requestExport, type Entitlement } from "../lib/api";
import {
  getWorkbenchState,
  patchWorkbench,
  resumeFromSession,
  startGenerate,
  useWorkbench,
  type Phase,
} from "../lib/workbench-store";
import { formatElapsed, generatingCopyForElapsed } from "../lib/generating-progress";
import { type PresetLook } from "../lib/presets";
import { ParamDesignPanel } from "../components/ParamDesignPanel";
import type { Job, SkinModel } from "@contracts/types";
import { HomeLower } from "./HomeLower";



function isStandardSkinPng(file: File): Promise<boolean> {
  const url = URL.createObjectURL(file);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const ok = img.naturalWidth === 64 && img.naturalHeight === 64;
      URL.revokeObjectURL(url);
      resolve(ok);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(false);
    };
    img.src = url;
  });
}

export default function Home() {
  const {
    session,
    prompt,
    model,
    phase,
    errorText,
    job,
    skinUrl,
    skinName,
    spinning,
    dirty,
    startedAt,
    selectedFile,
  } = useWorkbench();
  const fileRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const editorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  /** Default generate mode is image-to-skin; text is a secondary switch. */
  const [genMode, setGenMode] = useState<"image" | "text">("image");
  /** Edit skin shares the left workbench; optional after a skin exists. */
  const [leftStep, setLeftStep] = useState<"generate" | "edit">("generate");
  const [elapsedSec, setElapsedSec] = useState(() => {
    const current = getWorkbenchState();
    if (current.phase === "generating" && current.startedAt != null) {
      return Math.floor((Date.now() - current.startedAt) / 1000);
    }
    return 0;
  });
  const setPrompt = (value: string) => patchWorkbench({ prompt: value });
  const setModel = (value: SkinModel) => patchWorkbench({ model: value });
  const setPhase = (value: Phase) => patchWorkbench({ phase: value });
  const setDirty = (value: boolean) => patchWorkbench({ dirty: value });
  const setSpinning = (value: boolean) => patchWorkbench({ spinning: value });
  const setSkinUrl = (value: string | null) => patchWorkbench({ skinUrl: value });
  const setSkinName = (value: string | null) => patchWorkbench({ skinName: value });
  const setJob = (value: Job | null) => patchWorkbench({ job: value });
  const setErrorText = (value: string) => patchWorkbench({ errorText: value });

  useEffect(() => {
    if (phase !== "generating" || startedAt == null) {
      setElapsedSec(0);
      return;
    }
    const tick = () => setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [phase, startedAt]);

  useEffect(() => {
    getSession()
      .then((session) => resumeFromSession(session))
      .catch(() => {
        /* session is best-effort on first paint */
      });
  }, []);

  const entitlement: Entitlement | undefined = session?.entitlement;
  const quotaExhausted = phase === "quota" || (entitlement !== undefined && !entitlement.gen_unlimited && entitlement.gen_remaining <= 0);
  const hasSkin = Boolean(skinUrl);
  const showViewer = hasSkin && phase !== "generating";
  const busy = phase === "generating";

  useEffect(() => {
    if (!hasSkin && leftStep === "edit") setLeftStep("generate");
  }, [hasSkin, leftStep]);

  const bindEditorCanvas = () => {
    const canvas = document.querySelector(".editor-canvas-wrap canvas") as HTMLCanvasElement | null;
    editorCanvasRef.current = canvas;
  };

  const runGenerate = (opts: { source: "text" | "image" | "remix"; lookId?: string; file?: File | null }) => {
    void startGenerate(opts);
  };

  const onGenerate = () => {
    // Image mode must stay image even if leftover prompt text is present.
    if (genMode === "image") {
      const file = getWorkbenchState().selectedFile;
      if (!file) {
        setErrorText("Choose a supported image before you generate. If the file is too large or is not a PNG, JPEG, or WebP, try another image. The exact format list and size cap are 【PENDING CONFIRMATION】.");
        setPhase("invalid");
        return;
      }
      void runGenerate({ source: "image", file });
      return;
    }
    if (prompt.trim()) {
      void runGenerate({ source: "text" });
      return;
    }
    setErrorText("Describe a character you have the right to request, or choose a file.");
    setPhase("invalid");
  };

  const onChooseFile = (file: File | null) => {
    patchWorkbench({ selectedFile: file });
    if (!file) return;
    const type = file.type;
    const ok = type === "image/png" || type === "image/jpeg" || type === "image/webp" || type === "image/jpg";
    const cap = entitlement?.max_upload_bytes ?? 8388608;
    if (!ok) {
      patchWorkbench({ selectedFile: null });
      setErrorText("Choose a supported image before you generate. If the file is too large or is not a PNG, JPEG, or WebP, try another image. The exact format list and size cap are 【PENDING CONFIRMATION】.");
      setPhase("invalid");
      return;
    }
    if (file.size > cap) {
      patchWorkbench({ selectedFile: null });
      setErrorText("This file is larger than the current upload cap. The exact size cap is 【PENDING CONFIRMATION】.");
      setPhase("invalid");
      return;
    }
    setGenMode("image");
    if (phase === "invalid" || phase === "failure") setPhase(hasSkin ? "result" : "empty");
  };

  const onRemix = (look: PresetLook) => {
    setSkinName(look.name);
    void runGenerate({ source: "remix", lookId: look.id });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const currentPngBase64 = (): string | undefined => {
    bindEditorCanvas();
    const url = exportEditorPng(editorCanvasRef.current);
    if (!url) return undefined;
    return url.includes(",") ? url.slice(url.indexOf(",") + 1) : url;
  };

  const download = async (format: "png" | "mcpack") => {
    try {
      const pngBase64 = dirty || !job ? currentPngBase64() : currentPngBase64();
      const res = await requestExport({
        format,
        jobId: job?.job_id,
        model,
        pngBase64,
      });
      const file = await fetch(res.export.download_url, { credentials: "same-origin" });
      if (!file.ok) throw new Error("The download is not available.");
      const blob = await file.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = format === "mcpack" ? "skingen-skin.mcpack" : "skingen-skin.png";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(a.href);
      setPhase("download-success");
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : "Download failed.");
    }
  };

  const canDownloadRaw = Boolean(job?.raw_asset_url && job.job_id);
  const downloadRaw = async () => {
    if (!job?.job_id || !job.raw_asset_url) return;
    try {
      const file = await fetch(jobRawUrl(job.job_id), { credentials: "same-origin" });
      if (!file.ok) throw new Error("The model output is not available.");
      const blob = await file.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      const ct = file.headers.get("content-type") || "";
      a.download = ct.includes("json") ? "skingen-params.json" : "skingen-model-output.png";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(a.href);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : "The model output is not available.");
    }
  };

  const onImport = async (file: File) => {
    const looksLikeSkin = await isStandardSkinPng(file);
    if (!looksLikeSkin) {
      setErrorText("This file does not look like a standard 64×64 skin PNG. Choose a skin file, or generate a new starting skin from a photo.");
      setPhase("invalid");
      return;
    }
    bindEditorCanvas();
    if (editorCanvasRef.current) {
      try {
        await importEditorPng(editorCanvasRef.current, file);
      } catch {
        setErrorText("This file does not look like a standard 64×64 skin PNG. Choose a skin file, or generate a new starting skin from a photo.");
        setPhase("invalid");
        return;
      }
    }
    const url = URL.createObjectURL(file);
    setSkinUrl(url);
    setDirty(true);
    setJob(null);
    setSkinName("Imported skin");
    setSpinning(true);
    setPhase("result");
  };

  const bodyClass = ["is-home", phase === "quota" ? "is-quota" : ""].filter(Boolean).join(" ");
  const stageClass = [
    "stage-frame",
    showViewer ? (phase === "quota" ? "is-quota" : phase === "download-success" ? "is-success" : "is-result") : phase === "generating" ? "is-generating" : "is-empty",
  ].join(" ");
  const stageLabel = phase === "generating"
    ? `Generating · 64×64 · ${formatElapsed(elapsedSec)}`
    : hasSkin
      ? `${skinName ?? "Starting skin"} · 64×64`
      : "No skin yet · 64×64";
  const showBanner = phase === "failure" || phase === "invalid" || phase === "quota" || phase === "download-success";
  const showStubBanner = (phase === "result" || phase === "download-success" || phase === "quota") && job?.backend === "stub" && Boolean(job.stub_label);

  return (
    <div className={bodyClass}>
      <Skip />
      <div className="first-screen">
        <Nav />
        <main id="main" className="first-tool">
          {showBanner && (
            <div className="wrap first-screen-banner">
              {renderBanner(phase, errorText, hasSkin, {
                onGenerate,
                setPhase,
                onImport: () => importRef.current?.click(),
                onDownloadRaw: canDownloadRaw ? () => void downloadRaw() : undefined,
              })}
            </div>
          )}
          {showStubBanner && (
            <div className="wrap first-screen-banner">
              <div className="callout callout-warn">
                <p className="title">Preview wiring only</p>
                <p>{job?.stub_label}</p>
              </div>
            </div>
          )}
          <div className="wrap workbench">
            <div className="bench-left">
              <div className="bench-intro">
                <div className="sticker-row">
                  <span className="sticker sticker-peach">No account required</span>
                  <span className="sticker sticker-sage">64×64 PNG</span>
                </div>
                <h1>
                  <span className="h1-brand">SkinGen</span> — Minecraft AI <span className="h1-accent">skin generator</span> from
                  image
                </h1>
                <p className="subhead">
                  Upload a photo or drawing you have the right to use, or switch to describe a character.
                </p>
              </div>
              <div className="workbench-steps" role="tablist" aria-label="Generate or edit">
                <button
                  type="button"
                  role="tab"
                  className={`workbench-step${leftStep === "generate" ? " is-on" : ""}`}
                  aria-selected={leftStep === "generate"}
                  onClick={() => setLeftStep("generate")}
                >
                  Generate
                </button>
                <button
                  type="button"
                  role="tab"
                  className={`workbench-step${leftStep === "edit" ? " is-on" : ""}`}
                  aria-selected={leftStep === "edit"}
                  disabled={!hasSkin}
                  aria-disabled={!hasSkin}
                  title={hasSkin ? "Edit this skin" : "Generate or import a skin first"}
                  onClick={() => {
                    if (hasSkin) setLeftStep("edit");
                  }}
                >
                  Edit skin
                </button>
              </div>
              {leftStep === "generate" ? (
                <>
                  <form
                    className="gen-card"
                    aria-label="Image to skin and text to skin"
                    onSubmit={(e) => e.preventDefault()}
                  >
                    <div className="gen-mode-tabs" role="tablist" aria-label="Generate mode">
                      <button
                        type="button"
                        role="tab"
                        className={`gen-mode-tab${genMode === "image" ? " is-on" : ""}`}
                        aria-selected={genMode === "image"}
                        disabled={busy}
                        onClick={() => setGenMode("image")}
                      >
                        From image
                      </button>
                      <button
                        type="button"
                        role="tab"
                        className={`gen-mode-tab${genMode === "text" ? " is-on" : ""}`}
                        aria-selected={genMode === "text"}
                        disabled={busy}
                        onClick={() => setGenMode("text")}
                      >
                        From text
                      </button>
                    </div>
                    {genMode === "image" ? (
                      <>
                        <label htmlFor="skin-image-pick">Upload a photo or drawing</label>
                        <div className="gen-actions">
                          <button
                            type="button"
                            id="skin-image-pick"
                            className="btn btn-primary"
                            disabled={busy}
                            aria-disabled={busy}
                            onClick={() => fileRef.current?.click()}
                          >
                            Choose a file
                          </button>
                          <button
                            type="button"
                            className="btn btn-upload"
                            disabled={busy || quotaExhausted || !selectedFile}
                            aria-disabled={busy || quotaExhausted || !selectedFile}
                            onClick={onGenerate}
                          >
                            Generate skin
                          </button>
                        </div>
                        <p className="upload-hint" aria-live="polite">
                          {selectedFile
                            ? `Selected: ${selectedFile.name}`
                            : "PNG, JPEG, or WebP. Upload a photo or drawing you have the right to use."}
                        </p>
                      </>
                    ) : (
                      <>
                        <label htmlFor="skin-prompt">Describe a character</label>
                        <textarea
                          id="skin-prompt"
                          className="prompt-input"
                          name="prompt"
                          rows={3}
                          value={prompt}
                          disabled={busy}
                          aria-disabled={busy}
                          placeholder="Describe a character you have the right to request"
                          onChange={(e) => setPrompt(e.target.value)}
                        />
                        <div className="gen-actions">
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={busy || quotaExhausted}
                            aria-disabled={busy || quotaExhausted}
                            onClick={onGenerate}
                          >
                            Generate skin
                          </button>
                        </div>
                        <p className="upload-hint">Text mode sends source text only. Switch to From image to use a photo.</p>
                      </>
                    )}
                  </form>
                  <ParamDesignPanel
                    busy={busy}
                    onApply={({ worn, name, spec }) => {
                      const url = URL.createObjectURL(worn);
                      setSkinUrl(url);
                      setSkinName(name);
                      setModel(spec.slim ? "slim" : "classic");
                      setDirty(false);
                      setJob(null);
                      setSpinning(true);
                      setErrorText("");
                      setPhase("result");
                      setLeftStep("generate");
                    }}
                  />
                </>
              ) : (
                <div className="bench-edit" id="studio-edit">
                  <div className="edit-toolbar">
                    <ModelToggle model={model} setModel={setModel} />
                    <div className="btn-row edit-extras">
                      <button type="button" className="btn" onClick={() => importRef.current?.click()}>
                        Import a skin PNG
                      </button>
                      <Link className="btn" to="/how-to-apply">
                        How to apply
                      </Link>
                      <button type="button" className="btn" id="download" onClick={() => void download("mcpack")}>
                        Download .mcpack
                      </button>
                    </div>
                  </div>
                  <div className="edit-panes edit-panes-stack">
                    <div className="editor-card">
                      <div className="panel-head">
                        <span>Pixel editor</span>
                        <span>Base / Overlay</span>
                      </div>
                      {hasSkin ? (
                        <PixelEditor
                          skinUrl={skinUrl}
                          onPixelsChange={() => {
                            setDirty(true);
                            bindEditorCanvas();
                          }}
                        />
                      ) : (
                        <div className="editor-pane">
                          <div className="preview-empty">Pixel grid waits for a skin</div>
                        </div>
                      )}
                    </div>
                    <div className="sheet-card">
                      <div className="panel-head">
                        <span>Unwrapped 64×64 sheet</span>
                        <span>{model === "slim" ? "Slim UV" : "Classic UV"}</span>
                      </div>
                      <div className="sheet-pane">
                        {hasSkin && skinUrl ? (
                          <img
                            className="sheet-skin"
                            src={skinUrl}
                            width={512}
                            height={512}
                            alt={`Unwrapped 64 by 64 skin sheet for ${skinName ?? "this skin"}`}
                          />
                        ) : (
                          <div className="preview-empty">The 64×64 sheet appears here after you generate or import a skin.</div>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="btn-row bench-edit-back">
                    <button type="button" className="btn" onClick={() => setLeftStep("generate")}>
                      Back to Generate
                    </button>
                  </div>
                </div>
              )}
            </div>
            <div className="bench-right">
              <div className={stageClass}>
                <div className="stage-floor" aria-hidden="true">
                  <div className="stage-shadow" />
                </div>
                <div className="stage-space">
                  {showViewer && skinUrl ? (
                    <SkinPreview3D
                      skinUrl={skinUrl}
                      model={model}
                      variant="stage"
                      autoRotate={spinning}
                      onUserPause={() => setSpinning(false)}
                    />
                  ) : (
                    phase === "generating" ? (
                      <div className="stage-hint is-generating-hint" role="status" aria-live="polite">
                        <span className="stage-elapsed">{formatElapsed(elapsedSec)}</span>
                        <span className="stage-progress-copy">{generatingCopyForElapsed(elapsedSec)}</span>
                      </div>
                    ) : (
                      <p className="stage-hint">
                        Your skin will appear on this stage after you generate or import one.
                      </p>
                    )
                  )}
                </div>
                <div className="stage-bar">
                  <span className="stage-name">{stageLabel}</span>
                  <span className="stage-actions">
                    {showViewer && (
                      <>
                        <button
                          type="button"
                          className="btn btn-spin"
                          onClick={() => setSpinning(!spinning)}
                        >
                          {spinning ? "Pause spin" : "Spin"}
                        </button>
                        <button type="button" className="btn btn-primary" onClick={() => void download("png")}>
                          Download PNG
                        </button>
                      </>
                    )}
                    {canDownloadRaw && (
                      <button type="button" className="btn" onClick={() => void downloadRaw()}>
                        Download raw output
                      </button>
                    )}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(e) => onChooseFile(e.target.files?.[0] ?? null)}
      />
      <input
        ref={importRef}
        type="file"
        accept="image/png"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void onImport(f);
        }}
      />
      <HomeLower onRemix={onRemix} />
      <Footer />
    </div>
  );
}

function ModelToggle({ model, setModel }: { model: SkinModel; setModel: (m: SkinModel) => void }) {
  return (
    <div className="toggle">
      <div className="toggle-label">Slim or Classic</div>
      <div className="chips" role="group" aria-label="Slim or Classic">
        <button type="button" className={`chip${model === "slim" ? " is-on" : ""}`} aria-pressed={model === "slim"} onClick={() => setModel("slim")}>
          Slim
        </button>
        <button
          type="button"
          className={`chip${model === "classic" ? " is-on" : ""}`}
          aria-pressed={model === "classic"}
          onClick={() => setModel("classic")}
        >
          Classic
        </button>
      </div>
    </div>
  );
}

function renderBanner(
  phase: Phase,
  errorText: string,
  hasSkin: boolean,
  actions: {
    onGenerate: () => void;
    setPhase: (p: Phase) => void;
    onImport: () => void;
    onDownloadRaw?: () => void;
  },
) {
  if (phase === "failure") {
    return (
      <div className="callout callout-error">
        <p>
          {errorText ||
            "We could not finish this generation. A failed attempt does not use a successful generation. You can try again, or import a skin PNG and edit it by hand."}
        </p>
        <div className="btn-row">
          <button type="button" className="btn btn-primary" onClick={actions.onGenerate}>
            Try again
          </button>
          <button type="button" className="btn" onClick={actions.onImport}>
            Import a skin PNG
          </button>
          {actions.onDownloadRaw && (
            <button type="button" className="btn" onClick={actions.onDownloadRaw}>
              Download raw output
            </button>
          )}
          <Link className="btn" to="/contact">
            Contact
          </Link>
        </div>
      </div>
    );
  }
  if (phase === "invalid") {
    return (
      <div className="callout callout-error">
        <p>
          {errorText ||
            "Choose a supported image before you generate. If the file is too large or is not a PNG, JPEG, or WebP, try another image. The exact format list and size cap are 【PENDING CONFIRMATION】."}
        </p>
        <div className="btn-row">
          <button type="button" className="btn btn-primary" onClick={() => actions.setPhase("empty")}>
            Choose a different file
          </button>
        </div>
      </div>
    );
  }
  if (phase === "quota") {
    return (
      <div className="callout callout-warn">
        <p className="title">You’ve used this month’s free generations</p>
        <p>
          Paid plans are not available yet. You can still edit and re-download skins you already made, or leave your email
          on the contact / waitlist page.
        </p>
        <div className="btn-row">
          <Link className="btn btn-primary" to="/contact">
            Contact / waitlist
          </Link>
          <button type="button" className="btn" onClick={() => actions.setPhase(hasSkin ? "result" : "empty")}>
            Keep editing
          </button>
          <Link className="btn" to="/how-to-apply">
            How to apply
          </Link>
        </div>
      </div>
    );
  }
  if (phase === "download-success") {
    return (
      <div className="callout callout-ok">
        <p>Next, see how to apply the file. Xbox, PlayStation, and Switch cannot import custom skins.</p>
        <div className="btn-row">
          <Link className="btn btn-primary" to="/how-to-apply">
            How to apply
          </Link>
        </div>
      </div>
    );
  }
  return null;
}
