import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Footer, Nav, Skip } from "../components/Layout";
import { PixelEditor, exportEditorPng, importEditorPng } from "../components/PixelEditor";
import { SkinPreview3D, type PreviewAngle } from "../components/SkinPreview3D";
import { ApiError, generateSkin, getSession, isQuota, requestExport, type Entitlement } from "../lib/api";
import type { PresetLook } from "../lib/presets";
import type { Job, SessionResponse, SkinModel } from "@contracts/types";
import { HomeLower } from "./HomeLower";

type Phase = "empty" | "invalid" | "generating" | "failure" | "result" | "quota" | "download-success";

export default function Home() {
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [prompt, setPrompt] = useState("");
  const [model, setModel] = useState<SkinModel>("classic");
  const [phase, setPhase] = useState<Phase>("empty");
  const [errorText, setErrorText] = useState("");
  const [job, setJob] = useState<Job | null>(null);
  const [skinUrl, setSkinUrl] = useState<string | null>(null);
  const [angle, setAngle] = useState<PreviewAngle>("front");
  const [dirty, setDirty] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const editorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const selectedFile = useRef<File | null>(null);

  useEffect(() => {
    getSession()
      .then((s) => {
        setSession(s);
        if (s.entitlement.gen_remaining <= 0) {
          setPhase("quota");
        }
      })
      .catch(() => {
        /* session is best-effort on first paint */
      });
  }, []);

  const entitlement: Entitlement | undefined = session?.entitlement;
  const quotaExhausted = phase === "quota" || (entitlement !== undefined && entitlement.gen_remaining <= 0);

  const bindEditorCanvas = () => {
    const canvas = document.querySelector(".editor-canvas-wrap canvas") as HTMLCanvasElement | null;
    editorCanvasRef.current = canvas;
  };

  const runGenerate = async (opts: { source: "text" | "image" | "remix"; lookId?: string; file?: File | null }) => {
    setErrorText("");
    setPhase("generating");
    try {
      const res = await generateSkin({
        prompt: prompt.trim(),
        file: opts.file ?? selectedFile.current,
        model,
        source: opts.source,
        lookId: opts.lookId,
      });
      setSession((prev) =>
        prev ? { ...prev, entitlement: res.entitlement, backend: res.backend } : prev,
      );
      setJob(res.job);
      if (res.job.job_status === "failed") {
        setErrorText(res.job.error_message || "We could not finish this generation.");
        setPhase("failure");
        return;
      }
      if (res.job.asset_url) {
        setSkinUrl(`${res.job.asset_url}?t=${Date.now()}`);
        setDirty(false);
        setAngle("front");
        setPhase("result");
      } else {
        setPhase("failure");
        setErrorText("The job did not return a skin file.");
      }
    } catch (err) {
      if (isQuota(err)) {
        setPhase("quota");
        return;
      }
      if (err instanceof ApiError && (err.code === "unsupported_media" || err.code === "payload_too_large" || err.code === "invalid_input")) {
        setErrorText(err.message);
        setPhase("invalid");
        return;
      }
      setErrorText(err instanceof Error ? err.message : "We could not finish this generation.");
      setPhase("failure");
    }
  };

  const onGenerate = () => {
    if (selectedFile.current && !prompt.trim()) {
      void runGenerate({ source: "image", file: selectedFile.current });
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
    selectedFile.current = file;
    if (!file) return;
    const type = file.type;
    const ok = type === "image/png" || type === "image/jpeg" || type === "image/webp" || type === "image/jpg";
    const cap = entitlement?.max_upload_bytes ?? 8388608;
    if (!ok) {
      setErrorText("Choose a supported image before you generate. If the file is too large or is not a PNG, JPEG, or WebP, try another image. The exact format list and size cap are 【PENDING CONFIRMATION】.");
      setPhase("invalid");
      return;
    }
    if (file.size > cap) {
      setErrorText("This file is larger than the current upload cap. The exact size cap is 【PENDING CONFIRMATION】.");
      setPhase("invalid");
      return;
    }
    void runGenerate({ source: "image", file });
  };

  const onRemix = (look: PresetLook) => {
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

  const onImport = async (file: File) => {
    bindEditorCanvas();
    try {
      await importEditorPng(editorCanvasRef.current, file);
      const url = URL.createObjectURL(file);
      setSkinUrl(url);
      setDirty(true);
      setJob(null);
      setPhase("result");
    } catch {
      setErrorText("This file does not look like a standard 64×64 skin PNG. Choose a skin file, or generate a new starting skin from a photo.");
      setPhase("invalid");
    }
  };

  const showStudio = phase === "result" || phase === "download-success" || (phase === "quota" && Boolean(job || skinUrl));
  const compactBar = showStudio && phase !== "quota";
  const bodyClass = ["is-home", phase === "quota" ? "is-quota" : ""].filter(Boolean).join(" ");

  return (
    <div className={bodyClass}>
      <Skip />
      <div className="first-screen">
        <Nav />
        <main id="main" className="first-tool">
          {phase !== "empty" && phase !== "result" && (
            <div className="wrap first-screen-banner">{renderBanner(phase, errorText, job, { onGenerate, download, setPhase })}</div>
          )}
          {phase === "result" && job?.backend === "stub" && job.stub_label && (
            <div className="wrap first-screen-banner">
              <div className="callout callout-warn">
                <p className="title">Preview wiring only</p>
                <p>{job.stub_label}</p>
              </div>
            </div>
          )}
          <div className="wrap">
            <div className="tool-col">
              <Hero />
              {!showStudio && (
                <>
                  <div className="compose compose-play">
                    <div className="prompt-bar" aria-label="Text to skin">
                      <label className="visually-hidden" htmlFor="skin-prompt">
                        Character description
                      </label>
                      <input
                        id="skin-prompt"
                        className="prompt-input"
                        name="prompt"
                        type="text"
                        value={prompt}
                        disabled={phase === "generating"}
                        placeholder="Describe a character you have the right to request"
                        onChange={(e) => setPrompt(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") onGenerate();
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={phase === "generating" || quotaExhausted}
                        aria-disabled={phase === "generating" || quotaExhausted}
                        onClick={onGenerate}
                      >
                        Generate skin
                      </button>
                    </div>
                    <div className="upload-row" aria-label="Image to skin">
                      <button
                        type="button"
                        className="btn btn-upload"
                        disabled={phase === "generating"}
                        onClick={() => fileRef.current?.click()}
                      >
                        Choose a file
                      </button>
                      <p className="upload-hint">Or upload a photo or drawing you have the right to use.</p>
                    </div>
                  </div>
                  <ModelToggle model={model} setModel={setModel} />
                  <p className="helper model-helper">Change the model and check the 3D preview before you download.</p>
                </>
              )}
              {showStudio && (
                <>
                  {compactBar && (
                    <div className="compose compose-compact" aria-label="Generate again">
                      <label className="visually-hidden" htmlFor="skin-prompt">
                        Character description
                      </label>
                      <input
                        id="skin-prompt"
                        className="prompt-input"
                        name="prompt"
                        type="text"
                        value={prompt}
                        placeholder="Describe a character you have the right to request"
                        onChange={(e) => setPrompt(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") onGenerate();
                        }}
                      />
                      <button type="button" className="btn btn-primary" disabled={quotaExhausted} aria-disabled={quotaExhausted} onClick={onGenerate}>
                        Generate skin
                      </button>
                      <button type="button" className="btn btn-upload" onClick={() => fileRef.current?.click()}>
                        Choose a file
                      </button>
                    </div>
                  )}
                  <div className="studio-result">
                    <div>
                      <ModelToggle model={model} setModel={setModel} />
                      <p className="helper model-helper">Change the model and check the 3D preview before you download.</p>
                      <div className="btn-row result-download">
                        <button type="button" className="btn btn-primary" onClick={() => void download("png")}>
                          Download PNG
                        </button>
                        <button type="button" className="btn" onClick={() => void download("mcpack")}>
                          Download .mcpack
                        </button>
                      </div>
                      <p className="helper result-meta">
                        The PNG is a standard 64×64 skin file with no watermark. The optional .mcpack is a skin pack, not
                        an installer or executable.
                      </p>
                      <p className="helper result-meta">
                        Import an existing 64×64 skin PNG if you want to keep editing. Importing does not use a generation.
                      </p>
                      <div className="btn-row result-meta">
                        <Link className="btn btn-ghost" to="/how-to-apply">
                          How to apply
                        </Link>
                        <button type="button" className="btn" onClick={() => importRef.current?.click()}>
                          Import a skin PNG
                        </button>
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
                          {skinUrl ? (
                            <SkinPreview3D skinUrl={skinUrl} model={model} angle={angle} />
                          ) : (
                            <div className="preview-figure" />
                          )}
                          <div className="chips" role="group" aria-label="Preview angle">
                            {(["front", "back", "arms"] as PreviewAngle[]).map((a) => (
                              <button
                                key={a}
                                type="button"
                                className={`chip${angle === a ? " is-on" : ""}`}
                                aria-pressed={angle === a}
                                onClick={() => setAngle(a)}
                              >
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
                        <PixelEditor
                          skinUrl={skinUrl}
                          onPixelsChange={() => {
                            setDirty(true);
                            bindEditorCanvas();
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </main>
        <div className="first-screen-decor" aria-hidden="true">
          <img
            className="decor-ground decor-ground-desktop"
            src="/assets/decor/first-screen-ground.png"
            width={1280}
            height={260}
            alt=""
          />
          <img
            className="decor-ground decor-ground-mobile"
            src="/assets/decor/first-screen-ground-mobile.png"
            width={390}
            height={190}
            alt=""
          />
        </div>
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

function Hero() {
  return (
    <div className="hero">
      <div className="hero-stage">
        <img
          className="mascot mascot-left"
          src="/assets/illustrations/atmosphere-clay-pal.png"
          width={155}
          height={167}
          alt="Original player-skin figure: a pit miner with a charcoal suit and an amber headlamp."
        />
        <div className="hero-copy">
          <div className="sticker-row">
            <span className="sticker sticker-peach">No account required</span>
            <span className="sticker sticker-sage">64×64 PNG</span>
          </div>
          <h1>
            <span className="h1-brand">SkinGen</span> — Minecraft AI <span className="h1-accent">skin generator</span> from
            image
          </h1>
          <p className="subhead">Describe a character, or upload a photo or drawing you have the right to use.</p>
        </div>
        <img
          className="mascot mascot-right"
          src="/assets/illustrations/atmosphere-sage-pal.png"
          width={155}
          height={167}
          alt="Original player-skin figure: a snowfield scout in a cream parka with a sky-blue scarf."
        />
      </div>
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
  job: Job | null,
  actions: {
    onGenerate: () => void;
    download: (format: "png" | "mcpack") => Promise<void>;
    setPhase: (p: Phase) => void;
  },
) {
  if (phase === "generating") {
    return (
      <div className="callout">
        <p>Generating a starting 64×64 skin. Stay on this page.</p>
      </div>
    );
  }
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
          You’ve used this month’s free generations. Paid plans are not available yet. You can still edit and re-download
          skins you already made, or leave your email on the contact / waitlist page.
        </p>
        <div className="btn-row">
          <Link className="btn btn-primary" to="/contact">
            Contact / waitlist
          </Link>
          <button type="button" className="btn" onClick={() => actions.setPhase(job ? "result" : "empty")}>
            Keep editing
          </button>
          {job && (
            <>
              <button type="button" className="btn" onClick={() => void actions.download("png")}>
                Download PNG
              </button>
              <button type="button" className="btn" onClick={() => void actions.download("mcpack")}>
                Download .mcpack
              </button>
            </>
          )}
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
