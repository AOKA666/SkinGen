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
  } = useWorkbench();
  const fileRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const editorCanvasRef = useRef<HTMLCanvasElement | null>(null);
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

  const bindEditorCanvas = () => {
    const canvas = document.querySelector(".editor-canvas-wrap canvas") as HTMLCanvasElement | null;
    editorCanvasRef.current = canvas;
  };

  const runGenerate = (opts: { source: "text" | "image" | "remix"; lookId?: string; file?: File | null }) => {
    void startGenerate(opts);
  };

  const onGenerate = () => {
    if (getWorkbenchState().selectedFile && !prompt.trim()) {
      void runGenerate({ source: "image", file: getWorkbenchState().selectedFile });
      return;
    }
    if (prompt.trim()) {
      void runGenerate({ source: "text" });
      return;
    }
    setErrorText("请先描述一个你有权使用的角色，或选择一张图片。");
    setPhase("invalid");
  };

  const onChooseFile = (file: File | null) => {
    patchWorkbench({ selectedFile: file });
    if (!file) return;
    const type = file.type;
    const ok = type === "image/png" || type === "image/jpeg" || type === "image/webp" || type === "image/jpg";
    const cap = entitlement?.max_upload_bytes ?? 8388608;
    if (!ok) {
      setErrorText("请在生成前选择支持的图片。如果文件太大，或不是 PNG、JPEG、WebP，请换一张。确切的格式和大小上限尚待确认【PENDING CONFIRMATION】。");
      setPhase("invalid");
      return;
    }
    if (file.size > cap) {
      setErrorText("这个文件超过了当前上传上限。确切大小上限尚待确认【PENDING CONFIRMATION】。");
      setPhase("invalid");
      return;
    }
    void runGenerate({ source: "image", file });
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
      setErrorText(err instanceof Error ? err.message : "下载失败。");
    }
  };

  const canDownloadRaw = Boolean(job?.raw_asset_url && job.job_id);
  const downloadRaw = async () => {
    if (!job?.job_id || !job.raw_asset_url) return;
    try {
      const file = await fetch(jobRawUrl(job.job_id), { credentials: "same-origin" });
      if (!file.ok) throw new Error("模型输出暂不可用。");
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
      setErrorText(err instanceof Error ? err.message : "模型输出暂不可用。");
    }
  };

  const onImport = async (file: File) => {
    const looksLikeSkin = await isStandardSkinPng(file);
    if (!looksLikeSkin) {
      setErrorText("这个文件看起来不是标准的 64×64 皮肤 PNG。请选择一张皮肤文件，或用照片重新生成起始皮肤。");
      setPhase("invalid");
      return;
    }
    bindEditorCanvas();
    if (editorCanvasRef.current) {
      try {
        await importEditorPng(editorCanvasRef.current, file);
      } catch {
        setErrorText("这个文件看起来不是标准的 64×64 皮肤 PNG。请选择一张皮肤文件，或用照片重新生成起始皮肤。");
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
    ? `正在生成 · 64×64 · ${formatElapsed(elapsedSec)}`
    : hasSkin
      ? `${skinName ?? "Starting skin"} · 64×64`
      : "还没有皮肤 · 64×64";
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
                <p className="title">仅预览接线</p>
                <p>{job?.stub_label}</p>
              </div>
            </div>
          )}
          <div className="wrap workbench">
            <div className="bench-left">
              <div className="bench-intro">
                <div className="sticker-row">
                  <span className="sticker sticker-peach">无需账号</span>
                  <span className="sticker sticker-sage">64×64 PNG</span>
                </div>
                <h1>
                  <span className="h1-brand">SkinGen</span> — Minecraft AI <span className="h1-accent">skin generator</span> from
                  image
                </h1>
                <p className="subhead">描述一个角色，或上传你有权使用的照片或绘画。</p>
              </div>
              <form className="gen-card" aria-label="文字生成皮肤和图片生成皮肤" onSubmit={(e) => e.preventDefault()}>
                <label htmlFor="skin-prompt">描述一个角色</label>
                <textarea
                  id="skin-prompt"
                  className="prompt-input"
                  name="prompt"
                  rows={3}
                  value={prompt}
                  disabled={busy}
                  aria-disabled={busy}
                  placeholder="请描述一个你有权使用的角色"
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
                    生成皮肤
                  </button>
                  <button
                    type="button"
                    className="btn btn-upload"
                    disabled={busy}
                    aria-disabled={busy}
                    onClick={() => fileRef.current?.click()}
                  >
                    选择文件
                  </button>
                </div>
                <p className="upload-hint">上传你有权使用的照片或绘画。</p>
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
                }}
              />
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
                        生成或导入后，皮肤会出现在这个舞台上。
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
                          {spinning ? "暂停旋转" : "旋转"}
                        </button>
                        <button type="button" className="btn btn-primary" onClick={() => void download("png")}>
                          下载 PNG
                        </button>
                      </>
                    )}
                    {canDownloadRaw && (
                      <button type="button" className="btn" onClick={() => void downloadRaw()}>
                        下载原始输出
                      </button>
                    )}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>
      <section id="studio-edit" className="studio-secondary">
        <div className="wrap">
          <h2>编辑这张皮肤</h2>
          <p className="edit-lead">
            像素工具、展开的 64×64 贴图、纤细或经典模型、导入和可选的 .mcpack 都在这里——在舞台下方，而不是旁边。
          </p>
          <div className="edit-toolbar">
            <ModelToggle model={model} setModel={setModel} />
            <div className="btn-row edit-extras">
              <button type="button" className="btn" onClick={() => importRef.current?.click()}>
                导入皮肤 PNG
              </button>
              <Link className="btn" to="/how-to-apply">
                如何使用
              </Link>
              <button type="button" className="btn" id="download" onClick={() => void download("mcpack")}>
                下载 .mcpack
              </button>
            </div>
          </div>
          <div className="edit-panes">
            <div className="editor-card">
              <div className="panel-head">
                <span>像素编辑器</span>
                <span>底层 / 叠加层</span>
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
                  <div className="preview-empty">生成或导入皮肤后，这里会显示像素格子</div>
                </div>
              )}
            </div>
            <div className="sheet-card">
              <div className="panel-head">
                <span>展开的 64×64 贴图</span>
                <span>{model === "slim" ? "纤细 UV" : "经典 UV"}</span>
              </div>
              <div className="sheet-pane">
                {hasSkin && skinUrl ? (
                  <img className="sheet-skin" src={skinUrl} width={512} height={512} alt={`为「${skinName ?? "这张皮肤"}」展开的 64×64 贴图`} />
                ) : (
                  <div className="preview-empty">生成或导入皮肤后，这里会显示 64×64 贴图。</div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>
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
      <div className="toggle-label">纤细或经典</div>
      <div className="chips" role="group" aria-label="纤细或经典">
        <button type="button" className={`chip${model === "slim" ? " is-on" : ""}`} aria-pressed={model === "slim"} onClick={() => setModel("slim")}>
          纤细
        </button>
        <button
          type="button"
          className={`chip${model === "classic" ? " is-on" : ""}`}
          aria-pressed={model === "classic"}
          onClick={() => setModel("classic")}
        >
          经典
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
            "这次生成没有完成。失败的尝试不会消耗一次成功额度。你可以再试一次，或导入一张皮肤 PNG 后自己修改。"}
        </p>
        <div className="btn-row">
          <button type="button" className="btn btn-primary" onClick={actions.onGenerate}>
            再试一次
          </button>
          <button type="button" className="btn" onClick={actions.onImport}>
            导入皮肤 PNG
          </button>
          {actions.onDownloadRaw && (
            <button type="button" className="btn" onClick={actions.onDownloadRaw}>
              下载原始输出
            </button>
          )}
          <Link className="btn" to="/contact">
            联系我们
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
            "请在生成前选择支持的图片。如果文件太大，或不是 PNG、JPEG、WebP，请换一张。确切的格式和大小上限尚待确认【PENDING CONFIRMATION】。"}
        </p>
        <div className="btn-row">
          <button type="button" className="btn btn-primary" onClick={() => actions.setPhase("empty")}>
            换一张文件
          </button>
        </div>
      </div>
    );
  }
  if (phase === "quota") {
    return (
      <div className="callout callout-warn">
        <p className="title">本月的免费生成次数已用完</p>
        <p>
          付费方案尚未开放。你仍可以编辑和重新下载已经做好的皮肤，或在联系/等候名单页留下邮箱。
        </p>
        <div className="btn-row">
          <Link className="btn btn-primary" to="/contact">
            联系 / 等候名单
          </Link>
          <button type="button" className="btn" onClick={() => actions.setPhase(hasSkin ? "result" : "empty")}>
            继续编辑
          </button>
          <Link className="btn" to="/how-to-apply">
            如何使用
          </Link>
        </div>
      </div>
    );
  }
  if (phase === "download-success") {
    return (
      <div className="callout callout-ok">
        <p>接下来可以查看如何使用这个文件。Xbox、PlayStation 和 Switch 无法导入自定义皮肤。</p>
        <div className="btn-row">
          <Link className="btn btn-primary" to="/how-to-apply">
            如何使用
          </Link>
        </div>
      </div>
    );
  }
  return null;
}
