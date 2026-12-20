import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Footer, GemToast, Nav, Skip } from "../components/Layout";
import ErrorBanner from "../components/ErrorBanner";
import { PixelEditor, exportEditorPng, importEditorPng, type EditorPixelsSnapshot } from "../components/PixelEditor";
import { getEditorPixelCache } from "../lib/editor-pixel-cache";
import { SkinPreview3D, type PreviewAngle } from "../components/SkinPreview3D";
import { getSession, requestExport, safeVisitorErrorMessage, type Entitlement } from "../lib/api";
import {
  clearGlobalError,
  getWorkbenchState,
  isRemainingEmpty,
  patchWorkbench,
  remainingLabel,
  reportGlobalError,
  resumeFromSession,
  startGenerate,
  useWorkbench,
  type Phase,
} from "../lib/workbench-store";
import { formatElapsed, generatingCopyForElapsed } from "../lib/generating-progress";
import { PRESETS, type PresetLook } from "../lib/presets";
import { SkinCardPreview2D } from "../components/SkinCardPreview2D";
import { EmeraldIcon } from "../components/EmeraldIcon";
import type { Job } from "@contracts/types";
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
    remaining,
    globalError,
  } = useWorkbench();
  const fileRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const editorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  /** Default generate mode is image-to-skin; text is a secondary switch. */
  const [genMode, setGenMode] = useState<"image" | "text">("image");
  /** Edit skin shares the left workbench; optional after a skin exists. */
  const [leftStep, setLeftStep] = useState<"generate" | "edit">("generate");
  const [previewAngle, setPreviewAngle] = useState<PreviewAngle>("front");
  const [dragOver, setDragOver] = useState(false);
  /**
   * Live 3D texture fed from the pixel editor. While editing it mirrors the
   * visible sheet (Base / Overlay checkboxes included); outside Edit it is the
   * full base + overlay composite, identical to Download PNG.
   */
  const liveTextureRef = useRef<HTMLCanvasElement | null>(null);
  const latestSnapshotRef = useRef<EditorPixelsSnapshot | null>(null);
  const [liveTextureVersion, setLiveTextureVersion] = useState(0);
  const [liveTextureActive, setLiveTextureActive] = useState(false);
  const leftStepRef = useRef(leftStep);
  leftStepRef.current = leftStep;
  const [elapsedSec, setElapsedSec] = useState(() => {
    const current = getWorkbenchState();
    if (current.phase === "generating" && current.startedAt != null) {
      return Math.floor((Date.now() - current.startedAt) / 1000);
    }
    return 0;
  });
  const setPrompt = (value: string) => patchWorkbench({ prompt: value });
  const setModel = (value: "classic" | "slim") => patchWorkbench({ model: value });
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
  const quotaExhausted =
    phase === "quota" ||
    phase === "gems-required" ||
    (remaining !== null
      ? isRemainingEmpty(remaining)
      : entitlement !== undefined && !entitlement.gen_unlimited && entitlement.gen_remaining <= 0);
  const hasSkin = Boolean(skinUrl);
  const showViewer = hasSkin && phase !== "generating";
  const busy = phase === "generating";

  useEffect(() => {
    if (!hasSkin && leftStep === "edit") setLeftStep("generate");
  }, [hasSkin, leftStep]);

  const copyToLiveTexture = (source: HTMLCanvasElement) => {
    const target = liveTextureRef.current ?? (liveTextureRef.current = document.createElement("canvas"));
    if (target.width !== source.width || target.height !== source.height) {
      target.width = source.width;
      target.height = source.height;
    }
    const ctx = target.getContext("2d");
    if (!ctx) return;
    ctx.save();
    ctx.globalCompositeOperation = "copy";
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source, 0, 0);
    ctx.restore();
    setLiveTextureActive(true);
    setLiveTextureVersion((v) => v + 1);
  };

  /** Draw a PNG data URL (cached edited composite) into the live texture. */
  const copyDataUrlToLiveTexture = (dataUrl: string, sourceSkinUrl: string) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = img.naturalWidth || 64;
      c.height = img.naturalHeight || 64;
      c.getContext("2d")?.drawImage(img, 0, 0);
      if (leftStepRef.current !== "edit" && getWorkbenchState().skinUrl === sourceSkinUrl) copyToLiveTexture(c);
    };
    img.src = dataUrl;
  };

  const onEditorSnapshot = (snapshot: EditorPixelsSnapshot) => {
    latestSnapshotRef.current = snapshot;
    copyToLiveTexture(leftStepRef.current === "edit" ? snapshot.visible : snapshot.full);
  };

  // Switching Edit <-> Generate, or a new skinUrl: in Edit show the visible sheet;
  // after leaving Edit show the full edited composite so no stale / hidden-layer
  // texture remains. A new generated/imported skin has no cache entry, so the
  // stage goes back to skinUrl.
  const prevSkinUrlRef = useRef(skinUrl);
  useEffect(() => {
    if (prevSkinUrlRef.current !== skinUrl) {
      prevSkinUrlRef.current = skinUrl;
      latestSnapshotRef.current = null;
    }
    const cached = getEditorPixelCache(skinUrl);
    if (!skinUrl || (!latestSnapshotRef.current && !cached)) {
      if (liveTextureActive) setLiveTextureActive(false);
      return;
    }
    const snapshot = latestSnapshotRef.current;
    if (leftStep === "edit") {
      // In Edit the mounted editor drives the live texture through onSnapshot.
      if (snapshot) copyToLiveTexture(snapshot.visible);
      return;
    }
    // Outside Edit the editor is unmounted: prefer its cache, which is written
    // synchronously on every stroke (a pending animation-frame snapshot can be
    // dropped when the editor unmounts right after the last stroke).
    if (cached) {
      copyDataUrlToLiveTexture(cached.fullDataUrl, skinUrl);
      return;
    }
    if (snapshot) copyToLiveTexture(snapshot.full);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leftStep, skinUrl]);

  const bindEditorCanvas = () => {
    const canvas = document.querySelector(".editor-canvas-wrap canvas") as HTMLCanvasElement | null;
    editorCanvasRef.current = canvas;
  };

  const runGenerate = (opts: { source: "text" | "image" | "remix"; lookId?: string; file?: File | null }) => {
    void startGenerate(opts);
  };

  const onGenerate = () => {
    // Quota exhausted: never a silent disabled button — show the sticky red
    // banner explaining why and where to go (sign in / buy Emeralds).
    if (quotaExhausted) {
      const signedIn = session?.subject.subject_type === "user";
      reportGlobalError(
        signedIn
          ? "You have no Emeralds left, so this generation can't start. Buy Emeralds on the pricing page to keep generating — failed generations return theirs."
          : "You've used all your free guest generations this month, so this generation can't start. Sign in to get 1 free Emerald, or buy Emeralds on the pricing page to keep generating.",
      );
      return;
    }
    // Image mode must stay image even if leftover prompt text is present.
    if (genMode === "image") {
      const file = getWorkbenchState().selectedFile;
      if (!file) {
        reportGlobalError("Choose a supported image before you generate: PNG, JPEG, or WebP, up to 8 MB.", () =>
          fileRef.current?.click(),
        );
        return;
      }
      void runGenerate({ source: "image", file });
      return;
    }
    if (prompt.trim()) {
      void runGenerate({ source: "text" });
      return;
    }
    reportGlobalError("Describe a character to generate, or switch to From image.");
  };

  const onChooseFile = (file: File | null) => {
    patchWorkbench({ selectedFile: file });
    if (!file) return;
    const type = file.type;
    const ok = type === "image/png" || type === "image/jpeg" || type === "image/webp" || type === "image/jpg";
    const cap = entitlement?.max_upload_bytes ?? 8388608;
    const rejectFile = (message: string) => {
      patchWorkbench({ selectedFile: null });
      reportGlobalError(message, () => fileRef.current?.click());
    };
    if (!ok) {
      rejectFile("Choose a supported image: PNG, JPEG, or WebP, up to 8 MB.");
      return;
    }
    if (file.size > cap) {
      rejectFile("This file is larger than the 8 MB upload cap. Choose a smaller PNG, JPEG, or WebP.");
      return;
    }
    setGenMode("image");
    clearGlobalError();
    if (phase === "invalid" || phase === "failure") setPhase(hasSkin ? "result" : "empty");
  };

  // Remix a look loads the bundled preset skin straight into the workbench,
  // the same path as importing a skin PNG. It does not POST /api/generate, so
  // a card click cannot fail on the backend and consumes no generation quota.
  const onRemix = (look: PresetLook) => {
    patchWorkbench({
      skinUrl: look.skin,
      skinName: look.name,
      job: null,
      dirty: true,
      spinning: true,
      errorText: "",
      phase: "result",
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /** Last resort for export: read the current skin file itself (preset or imported skin with no editor cache yet). */
  const skinUrlPngBase64 = (url: string): Promise<string | undefined> =>
    new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement("canvas");
        c.width = img.naturalWidth || 64;
        c.height = img.naturalHeight || 64;
        const ctx = c.getContext("2d");
        if (!ctx) {
          resolve(undefined);
          return;
        }
        ctx.drawImage(img, 0, 0);
        const dataUrl = c.toDataURL("image/png");
        resolve(dataUrl.includes(",") ? dataUrl.slice(dataUrl.indexOf(",") + 1) : dataUrl);
      };
      img.onerror = () => resolve(undefined);
      img.src = url;
    });

  const currentPngBase64 = async (): Promise<string | undefined> => {
    bindEditorCanvas();
    let url = exportEditorPng(editorCanvasRef.current);
    if (!url) {
      // Editor unmounted (user switched back to Generate): use the edited composite cached by the editor.
      url = getEditorPixelCache(skinUrl)?.fullDataUrl ?? null;
    }
    if (!url && skinUrl) {
      return skinUrlPngBase64(skinUrl);
    }
    if (!url) return undefined;
    return url.includes(",") ? url.slice(url.indexOf(",") + 1) : url;
  };

  const download = async (format: "png" | "mcpack") => {
    try {
      const pngBase64 = await currentPngBase64();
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
      reportGlobalError(safeVisitorErrorMessage(err, "The download could not be prepared. Please try again."), () =>
        void download(format),
      );
    }
  };

  const onImport = async (file: File) => {
    const looksLikeSkin = await isStandardSkinPng(file);
    if (!looksLikeSkin) {
      reportGlobalError(
        "This file does not look like a standard 64×64 skin PNG. Choose a skin file, or generate a new starting skin from a photo.",
        () => importRef.current?.click(),
      );
      return;
    }
    bindEditorCanvas();
    if (editorCanvasRef.current) {
      try {
        await importEditorPng(editorCanvasRef.current, file);
      } catch {
        reportGlobalError(
          "This file does not look like a standard 64×64 skin PNG. Choose a skin file, or generate a new starting skin from a photo.",
          () => importRef.current?.click(),
        );
        return;
      }
    }
    clearGlobalError();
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
  const showBanner =
    phase === "failure" ||
    phase === "invalid" ||
    phase === "quota" ||
    phase === "budget-paused" ||
    phase === "signin-required" ||
    phase === "gems-required" ||
    phase === "download-success";
  const showStubBanner = (phase === "result" || phase === "download-success" || phase === "quota") && job?.backend === "stub" && Boolean(job.stub_label);

  return (
    <div className={bodyClass}>
      <ErrorBanner />
      <GemToast />
      <Skip />
      <div className="first-screen">
        <Nav />
        <main id="main" className="first-tool">
          {showBanner && !(phase === "quota" && globalError != null) && (
            <div className="wrap first-screen-banner">
              {renderBanner(phase, errorText, hasSkin, {
                onGenerate,
                setPhase,
                onImport: () => importRef.current?.click(),
                signedIn: session?.subject.subject_type === "user",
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
          <div className={`wrap workbench${leftStep === "edit" ? " is-edit" : " is-generate"}`}>
            <div className="bench-header">
              <div className="bench-header-main">
                <h1>
                  <span className="h1-brand">SkinGen</span> — Minecraft AI <span className="h1-accent">skin generator</span> from
                  image
                </h1>
                <p className="subhead">
                  Upload a photo or drawing, or switch to describe a character.
                </p>
              </div>
            </div>
            <nav className="workbench-steps workbench-steps-pills" role="tablist" aria-label="Generate or edit">
              <button
                type="button"
                role="tab"
                className={`workbench-step${leftStep === "generate" ? " is-on" : ""}`}
                aria-selected={leftStep === "generate"}
                onClick={() => setLeftStep("generate")}
              >
                <span className="workbench-step-num" aria-hidden="true">1</span>
                Generate
              </button>
              <span className="workbench-step-rule" aria-hidden="true" />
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
                <span className="workbench-step-num" aria-hidden="true">2</span>
                Edit skin
              </button>
            </nav>
            <div className="bench-columns">
            <div className="bench-left">
              {leftStep === "generate" ? (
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
                    <div className="gen-field">
                      <div className="gen-field-label">Photo or drawing</div>
                      {selectedFile ? (
                        <div className="drop-zone is-selected" aria-live="polite">
                          <svg className="drop-zone-icon" width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <circle cx="12" cy="12" r="9" />
                            <path d="M8 12.5l2.7 2.7L16 9.8" />
                          </svg>
                          <div className="drop-zone-title">{selectedFile.name}</div>
                          <div className="drop-zone-meta">Ready to generate</div>
                          <button
                            type="button"
                            className="btn btn-upload"
                            disabled={busy}
                            onClick={() => {
                              patchWorkbench({ selectedFile: null });
                              if (fileRef.current) fileRef.current.value = "";
                            }}
                          >
                            Remove
                          </button>
                        </div>
                      ) : (
                        <div
                          className={`drop-zone${dragOver ? " is-dragover" : ""}`}
                          onDragEnter={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (!busy) setDragOver(true);
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (!busy) setDragOver(true);
                          }}
                          onDragLeave={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setDragOver(false);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setDragOver(false);
                            if (busy) return;
                            const file = e.dataTransfer.files?.[0] ?? null;
                            onChooseFile(file);
                          }}
                        >
                          <svg className="drop-zone-icon" width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M12 16V4" />
                            <path d="M7 9l5-5 5 5" />
                            <path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
                          </svg>
                          <div className="drop-zone-title">Drop an image here</div>
                          <button
                            type="button"
                            className="btn btn-upload"
                            disabled={busy}
                            aria-disabled={busy}
                            onClick={() => fileRef.current?.click()}
                          >
                            Choose a file
                          </button>
                          <div className="drop-zone-meta">PNG, JPEG or WebP, up to 8 MB</div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="gen-field">
                      <label className="gen-field-label" htmlFor="skin-prompt">
                        Describe your character
                      </label>
                      <textarea
                        id="skin-prompt"
                        className="prompt-input"
                        name="prompt"
                        rows={5}
                        value={prompt}
                        disabled={busy}
                        aria-disabled={busy}
                        placeholder="A pink-haired girl in a sailor uniform with striped socks"
                        onChange={(e) => setPrompt(e.target.value)}
                      />
                    </div>
                  )}
                  <div className="model-type" role="group" aria-label="Arm width">
                    <div className="gen-field-label">Model type</div>
                    <div className="model-type-tabs">
                      <button
                        type="button"
                        className={`model-type-tab${model === "classic" ? " is-on" : ""}`}
                        aria-pressed={model === "classic"}
                        disabled={busy}
                        onClick={() => setModel("classic")}
                      >
                        Classic · 4px arms
                      </button>
                      <button
                        type="button"
                        className={`model-type-tab${model === "slim" ? " is-on" : ""}`}
                        aria-pressed={model === "slim"}
                        disabled={busy}
                        onClick={() => setModel("slim")}
                      >
                        Slim · 3px arms
                      </button>
                    </div>
                  </div>
                  <div className="gen-card-spacer" aria-hidden="true" />
                  <div className="gen-card-footer">
                    {(() => {
                      const inputReady =
                        genMode === "image" ? Boolean(selectedFile) : Boolean(prompt.trim());
                      // Only an in-flight generate disables the button; input and
                      // quota blockers stay clickable and explain via the banner.
                      const canGenerate = !busy;
                      const helper = quotaExhausted
                        ? "You're out of free generations — click Generate skin for sign-in and top-up options."
                        : !inputReady
                          ? genMode === "image"
                            ? "Choose an image to continue. PNG, JPEG or WebP, up to 8 MB."
                            : "Write a short description to continue."
                          : genMode === "image"
                            ? "PNG, JPEG or WebP, up to 8 MB."
                            : "Text mode sends source text only. Switch to From image to use a photo.";
                      return (
                        <>
                          <button
                            type="button"
                            className={`btn btn-generate${inputReady && canGenerate ? " is-ready" : ""}${
                              quotaExhausted ? " is-empty" : ""
                            }`}
                            disabled={busy}
                            aria-disabled={busy}
                            onClick={onGenerate}
                          >
                            {remaining?.unlimited ? (
                              "Generate skin · unlimited"
                            ) : remaining ? (
                              <>
                                Generate skin · 1 <EmeraldIcon size={16} /> · {remainingLabel(remaining)}
                              </>
                            ) : (
                              "Generate skin"
                            )}
                          </button>
                          {quotaExhausted && (
                            <Link className="quota-inline-topup" to={remaining?.pricingHref ?? "/pricing"}>
                              Top up Emeralds
                            </Link>
                          )}
                          <p className="upload-hint">{helper}</p>
                        </>
                      );
                    })()}
                  </div>
                </form>
              ) : (
                <div className="bench-edit" id="studio-edit">
                  <div className="sheet-card sheet-card-solo">
                    <div className="panel-head">
                      <span>Unwrapped 64×64 sheet</span>
                    </div>
                    {hasSkin ? (
                      <PixelEditor
                        compact
                        skinUrl={skinUrl}
                        restoreFromCache
                        onSnapshot={onEditorSnapshot}
                        onPixelsChange={() => {
                          setDirty(true);
                          bindEditorCanvas();
                        }}
                      />
                    ) : (
                      <div className="sheet-pane">
                        <div className="preview-empty">The 64×64 sheet appears here after you generate a skin.</div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
            <div className="bench-right">
              <div className={stageClass}>
                <div className="stage-space">
                  {showViewer && skinUrl ? (
                    <SkinPreview3D
                      skinUrl={skinUrl}
                      textureOverride={liveTextureActive ? liveTextureRef.current : null}
                      textureOverrideVersion={liveTextureVersion}
                      model={model}
                      variant="stage"
                      angle={previewAngle}
                      autoRotate={spinning}
                      walking
                      onUserPause={() => setSpinning(false)}
                    />
                  ) : phase === "generating" ? (
                    <div className="stage-hint is-generating-hint" role="status" aria-live="polite">
                      <span className="stage-elapsed">{formatElapsed(elapsedSec)}</span>
                      <span className="stage-progress-copy">{generatingCopyForElapsed(elapsedSec)}</span>
                    </div>
                  ) : (
                    <div className="stage-empty" aria-hidden={false}>
                      <svg className="stage-empty-figure" width="190" height="380" viewBox="0 0 160 320" role="img" aria-label="Empty character outline">
                        <g fill="#F5F8F1" fillOpacity="0.75" stroke="#7F9275" strokeWidth="3" strokeDasharray="8 6" strokeLinejoin="round">
                          <rect x="40" y="2" width="80" height="78" />
                          <rect x="40" y="80" width="80" height="120" />
                          <rect x="2" y="80" width="38" height="120" />
                          <rect x="120" y="80" width="38" height="120" />
                          <rect x="40" y="200" width="40" height="118" />
                          <rect x="80" y="200" width="40" height="118" />
                        </g>
                      </svg>
                      <div className="stage-empty-shadow" aria-hidden="true" />
                      <div className="stage-empty-title">Your skin appears here</div>
                      <div className="stage-empty-copy">Generate or import one to preview it in 3D.</div>
                    </div>
                  )}
                </div>
                <div className="stage-bar">
                  <span className="stage-name">{stageLabel}</span>
                  <span className="stage-actions">
                    <button
                      type="button"
                      className="btn btn-stage"
                      disabled={!showViewer}
                      aria-disabled={!showViewer}
                      onClick={() => {
                        setPreviewAngle("front");
                        setSpinning(true);
                      }}
                    >
                      Front
                    </button>
                    <button
                      type="button"
                      className="btn btn-stage"
                      disabled={!showViewer}
                      aria-disabled={!showViewer}
                      onClick={() => {
                        setPreviewAngle("back");
                        setSpinning(true);
                      }}
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      className={`btn btn-stage btn-spin${spinning && showViewer ? " is-on" : ""}`}
                      disabled={!showViewer}
                      aria-disabled={!showViewer}
                      onClick={() => setSpinning(!spinning)}
                    >
                      {spinning && showViewer ? "Pause spin" : "Spin"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-stage-download"
                      disabled={!showViewer}
                      aria-disabled={!showViewer}
                      onClick={() => void download("png")}
                    >
                      Download PNG
                    </button>
                  </span>
                </div>
              </div>
            </div>
            </div>
            <section className="home-looks" aria-label="Example skins you can load straight into the workbench">
              <div className="looks-group" id="remix">
                <h2 className="looks-title">Remix a look</h2>
                <p className="looks-lead">
                  Click a look to load it straight into the workbench — one click puts the skin into the editor
                  above, never uses a generation, and never needs an account.
                </p>
                <div className="remix-grid looks-compact">
                  {PRESETS.map((look) => (
                    <LookCard key={look.id} look={look} cta="Remix this look" onRemix={onRemix} />
                  ))}
                </div>
              </div>
            </section>
          </div>
        </main>
        <p className="wrap home-faq-line">
          Questions about accounts, free generations, or Emeralds? See the <Link to="/faq#faq">FAQ</Link> for short, verified answers.
        </p>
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
      <HomeLower />
      <Footer />
    </div>
  );
}

function LookCard({ look, cta, onRemix }: { look: PresetLook; cta: string; onRemix: (look: PresetLook) => void }) {
  return (
    <article className={`remix-card ${look.tint}`}>
      <div className="remix-art">
        <div className="remix-preview-figure">
          <SkinCardPreview2D skinUrl={look.skin} ariaLabel={look.alt} />
        </div>
      </div>
      <div className="remix-body">
        <h3>{look.name}</h3>
        <button type="button" className="btn" onClick={() => onRemix(look)}>
          {cta}
        </button>
      </div>
    </article>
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
    signedIn: boolean;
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
            "Choose a supported image before you generate. Supported formats are PNG, JPEG, and WebP, up to 8 MB."}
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
    // Single concise quota notice: one line + exactly two clear actions.
    // Shown only when no global quota banner is mounted (the page suppresses
    // this callout whenever globalError is set, so it never stacks).
    return (
      <div className="callout callout-warn" role="alert">
        <p className="title">Free generations used up — 0 left this month</p>
        <div className="btn-row">
          {actions.signedIn ? null : (
            <Link className="btn btn-primary" to="/login?reason=quota">
              Sign in — get 1 free Emerald
            </Link>
          )}
          <Link className="btn btn-primary" to="/pricing">
            Buy Emeralds
          </Link>
        </div>
      </div>
    );
  }
  if (phase === "budget-paused") {
    return (
      <div className="callout callout-warn">
        <p className="title">Guest AI generation is paused for today</p>
        <p>
          {errorText ||
            "The daily guest generation budget has been reached, so new AI generations are paused right now. Editing, previewing, and downloading are not affected."}
        </p>
        <div className="btn-row">
          <a className="btn btn-primary" href={`/api/auth/google?next=${encodeURIComponent("/")}`}>
            Sign in with Google
          </a>
          <Link className="btn btn-primary" to="/pricing">
            Buy Emeralds
          </Link>
          <button type="button" className="btn" onClick={() => actions.setPhase(hasSkin ? "result" : "empty")}>
            Keep editing
          </button>
        </div>
      </div>
    );
  }
  if (phase === "signin-required") {
    return (
      <div className="callout callout-error">
        <p className="title">Sign in required</p>
        <p>{errorText || "Your session could not be verified. Retry the generation, or sign in with Google and try again."}</p>
        <div className="btn-row">
          <button type="button" className="btn btn-primary" onClick={actions.onGenerate}>
            Try again
          </button>
          <Link className="btn" to="/login?reason=auth">
            Sign in with Google
          </Link>
        </div>
      </div>
    );
  }
  if (phase === "gems-required") {
    return (
      <div className="callout callout-warn">
        <p className="title">Not enough Emerald gems</p>
        <p>
          {errorText ||
            "Each custom generation uses one Emerald gem and your balance is empty. Buy a one-time Emerald pack on the pricing page to keep generating."}
        </p>
        <div className="btn-row">
          <Link className="btn btn-primary" to="/pricing">
            Buy Emeralds
          </Link>
          <button type="button" className="btn" onClick={() => actions.setPhase(hasSkin ? "result" : "empty")}>
            Keep editing
          </button>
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
