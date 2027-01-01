import { resultFlow, resetLabel } from "../lib/result-flow";
import { Tips } from "./Tools";
import tools from "../../shared/tools.json";
import robloxExamples from "../../shared/roblox-examples.json";
import { track } from "../lib/site-events";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Footer, GemToast, Nav, Skip } from "../components/Layout";
import ErrorBanner from "../components/ErrorBanner";
import { exportEditorPng, importEditorPng, type EditorPixelsSnapshot } from "../components/PixelEditor";
import { SkinEditor3D } from "../components/SkinEditor3D";
import { FreeSkinBuilder, FREE_BUILDER_PRESETS } from "../components/FreeSkinBuilder";
import { clearEditorPixelCache, getEditorPixelCache } from "../lib/editor-pixel-cache";
import { SkinPreview3D, type PreviewAngle } from "../components/SkinPreview3D";
import {
  ApiError,
  getJob,
  getRefineProgress,
  getSession,
  jobRawUrl,
  refineGeneratedSkin,
  requestExport,
  safeVisitorErrorMessage,
  type Entitlement,
  type RefineProgressStage,
} from "../lib/api";
import { ensureSkinArmModelRgba, sanitize, render as renderParamSkin, type SkinSpec } from "@shared/param-skin/index.ts";
import { pixelsToPngBlob } from "../lib/param-skin-client";
import {
  clearGlobalError,
  dismissErrorBanner,
  getWorkbenchState,
  isRemainingEmpty,
  openPaymentPrompt,
  patchWorkbench,
  remainingLabel,
  resumeGenerateJob,
  reportGlobalError,
  resumeFromSession,
  startGenerate,
  useWorkbench,
  type Phase,
} from "../lib/workbench-store";
import { formatElapsed } from "../lib/generating-progress";
import { GeneratingStage } from "../components/GeneratingStage";
import { GallerySkin } from "../components/GallerySkin";
import { EmeraldIcon } from "../components/EmeraldIcon";
import { ResultFeedback } from "../components/ResultFeedback";
import { ShareSkinModal } from "../components/ShareSkinModal";
import { SKIN_STYLES, getSkinStyle, type SkinStyleId } from "@shared/skin-styles";
import {
  MAX_CLIENT_UPLOAD_BYTES,
  describeUnsupportedFile,
  isSupportedUploadFile,
  prepareImageForUpload,
} from "../lib/image-upload";
import type { Job } from "@contracts/types";
import { HomeLower, type RemixInspirationItem } from "./HomeLower";



const REFINE_FOCUS_CHIPS = [
  { id: "hat-hair", label: "Hat / Hair", prompt: "Fix hat, headwear, and hair silhouette to match the reference" },
  { id: "outfit-coat", label: "Outfit / Coat", prompt: "Fix coat, top cut, and outfit shape to match the reference" },
  { id: "colors", label: "Colors", prompt: "Fix inaccurate colors to match the reference closely" },
  { id: "legs-shoes", label: "Legs / Shoes", prompt: "Fix shorts/skirt cut, socks, and shoes to match the reference" },
  { id: "details", label: "Details", prompt: "Add missing collar, bow, cuff, or accessory details from the reference" },
] as const;

type RefineFocusChipId = (typeof REFINE_FOCUS_CHIPS)[number]["id"];

function composeRefineInstruction(chips: readonly RefineFocusChipId[], typed: string): string {
  const parts: string[] = [];
  for (const id of chips) {
    const chip = REFINE_FOCUS_CHIPS.find((c) => c.id === id);
    if (chip) parts.push(chip.prompt);
  }
  const cleanTyped = typed.trim();
  if (cleanTyped) parts.push(cleanTyped);
  return parts.join(". ").slice(0, 240);
}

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

export default function Home({ initial = "image" }: { initial?: "image" | "free" | "text" }) {
  const tool = tools.find(t => t.path === window.location.pathname.replace(/\/+$/, ""));
  const roblox = tool?.path === "/roblox-to-minecraft-skin";
  const {
    session,
    checkingInput,
    prompt,
    model,
    style,
    phase,
    errorText,
    job,
    skinUrl,
    skinName,
    spinning,
    dirty,
    startedAt,
    selectedFile,
    resultPhoto,
    remaining,
    progressStage,
    globalError,
    softNotice,
  } = useWorkbench();
  const [photoPreview, setPhotoPreview] = useState<string>();
  useEffect(() => {
    if (!selectedFile) {
      setPhotoPreview(undefined);
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setPhotoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);
  const fileRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const editorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workbenchRef = useRef<HTMLElement>(null);
  const [stageInView, setStageInView] = useState(true);
  const [readyBannerPending, setReadyBannerPending] = useState(false);
  /** Default generate mode is image-to-skin; text and Free builder are mode tabs. */
  const [genMode, setGenMode] = useState<"image" | "text" | "free">(initial);
  /** Active parametric spec for Free builder. */
  const [activeSpec, setActiveSpec] = useState<SkinSpec>(() => sanitize(FREE_BUILDER_PRESETS[0]!.spec));
  /** Edit skin opens direct 3D painting; optional after a skin exists. */
  const [leftStep, setLeftStep] = useState<"generate" | "edit">("generate");
  const [preparingFile, setPreparingFile] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [refineInstruction, setRefineInstruction] = useState("");
  const [refineFocusChips, setRefineFocusChips] = useState<RefineFocusChipId[]>([]);
  const [refineBusy, setRefineBusy] = useState(false);
  const [refineStage, setRefineStage] = useState<RefineProgressStage | null>(null);
  const [refineElapsedSec, setRefineElapsedSec] = useState(0);
  const [refineError, setRefineError] = useState<string | null>(null);
  const [refineNotice, setRefineNotice] = useState<string | null>(null);
  const [refineSummary, setRefineSummary] = useState<string | null>(null);
  const [originalSkinUrl, setOriginalSkinUrl] = useState<string | null>(null);
  const [refinedSkinUrl, setRefinedSkinUrl] = useState<string | null>(null);
  const [viewingRefined, setViewingRefined] = useState(false);
  const [refineCount, setRefineCount] = useState(0);
  const [pendingAutoRefine, setPendingAutoRefine] = useState<{ jobId: string; instruction: string } | null>(null);
  const pendingRefineAfterAuthRef = useRef<{ jobId: string; instruction: string } | null>(null);
  const [examplePose, setExamplePose] = useState<{ back: boolean }>();
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );
  const [exampleSpin, setExampleSpin] = useState(() => !reducedMotion);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const exampleWalk = !reducedMotion;
  const [stylesOpen, setStylesOpen] = useState(false);
  const styleToggle = useRef<HTMLButtonElement>(null);
  const activeStyle = getSkinStyle(style);
  const avatarExample = roblox && genMode === "image" && activeStyle.id === "classic" ? robloxExamples[0] : null;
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
  const setStyle = (value: SkinStyleId) => patchWorkbench({ style: value });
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

  // Tab title notification: when a generation finishes while the user is in
  // another tab, update the title so they notice and come back to download.
  const prevPhaseRef = useRef<Phase>(phase);
  const baseTitleRef = useRef(tool?.title ?? "AI Minecraft Skin Generator from Image and Text | SkinGen");
  const pendingTitleAlertRef = useRef(false);
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (!baseTitleRef.current) baseTitleRef.current = document.title;
    const restoreTitle = () => {
      pendingTitleAlertRef.current = false;
      if (baseTitleRef.current && document.title !== baseTitleRef.current) {
        document.title = baseTitleRef.current;
      }
    };
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = phase;
    if (phase === "generating") {
      pendingTitleAlertRef.current = false;
      setReadyBannerPending(false);
      document.title = `Generating… · SkinGen`;
    } else if (prev === "generating") {
      const succeeded = Boolean(skinUrl) && (phase === "result" || phase === "quota");
      const failed = phase === "failure";
      if (succeeded) {
        setReadyBannerPending(true);
      }
      if (document.hidden && (succeeded || failed)) {
        pendingTitleAlertRef.current = true;
        document.title = succeeded ? "✓ Skin ready! — SkinGen" : "Generation stopped — SkinGen";
      } else {
        restoreTitle();
      }
    } else if (!pendingTitleAlertRef.current) {
      restoreTitle();
    }
    const onVisible = () => {
      if (!document.hidden && pendingTitleAlertRef.current) restoreTitle();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [phase, skinUrl]);

  useEffect(() => {
    const el = workbenchRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      ([entry]) => {
        const visible = Boolean(entry?.isIntersecting);
        setStageInView(visible);
      },
      { threshold: 0.12 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (stageInView && readyBannerPending) {
      setReadyBannerPending(false);
    }
  }, [stageInView, readyBannerPending]);

  const ownedLocalSkinUrlRef = useRef<string | null>(null);
  const scrollToWorkbench = (dismissReady = false) => {
    if (dismissReady) setReadyBannerPending(false);
    const el = workbenchRef.current ?? document.getElementById("main");
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleRemixSkin = (item: RemixInspirationItem) => {
    if (phase === "generating") return;
    if (ownedLocalSkinUrlRef.current) {
      URL.revokeObjectURL(ownedLocalSkinUrlRef.current);
      ownedLocalSkinUrlRef.current = null;
    }
    clearEditorPixelCache();
    setLiveTextureActive(false);
    latestSnapshotRef.current = null;
    patchWorkbench({
      skinUrl: item.skin,
      skinName: item.title,
      model: item.slim ? "slim" : "classic",
      job: null,
      phase: "result",
      dirty: false,
    });
    clearGlobalError();
    setLeftStep("edit");
    scrollToWorkbench(false);
  };

  useEffect(() => {
    return () => {
      if (ownedLocalSkinUrlRef.current) URL.revokeObjectURL(ownedLocalSkinUrlRef.current);
      if (typeof document !== "undefined" && baseTitleRef.current) {
        document.title = baseTitleRef.current;
      }
    };
  }, []);

  const PENDING_REFINE_KEY = "skingen.pending_refine";

  const redirectToGoogleForRefine = (jobId: string, instruction: string) => {
    try {
      window.sessionStorage.setItem(
        PENDING_REFINE_KEY,
        JSON.stringify({ jobId, instruction: instruction.trim(), savedAt: Date.now() }),
      );
    } catch {
      /* sessionStorage unavailable */
    }
    const basePath = typeof window !== "undefined" ? window.location.pathname : "/";
    const candidate = `${basePath}?refineJob=${encodeURIComponent(jobId)}`;
    const nextPath = candidate.length <= 190 ? candidate : `/?refineJob=${encodeURIComponent(jobId)}`;
    window.location.assign(`/api/auth/google?next=${encodeURIComponent(nextPath)}`);
  };

  // Capture ?refineJob=<id> right after returning from Google sign-in and strip it from the URL.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    const refineJob = url.searchParams.get("refineJob")?.trim();
    if (!refineJob) return;
    let savedInstruction = "";
    try {
      const raw = window.sessionStorage.getItem(PENDING_REFINE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { jobId?: string; instruction?: string };
        if (parsed.jobId === refineJob && typeof parsed.instruction === "string") {
          savedInstruction = parsed.instruction;
        }
      }
      window.sessionStorage.removeItem(PENDING_REFINE_KEY);
    } catch {
      /* ignore storage errors */
    }
    pendingRefineAfterAuthRef.current = { jobId: refineJob, instruction: savedInstruction };
    url.searchParams.delete("refineJob");
    const clean = url.pathname + (url.searchParams.toString() ? `?${url.searchParams.toString()}` : "") + url.hash;
    window.history.replaceState(null, "", clean);
  }, []);

  // Once signed-in session loads, restore the pre-login generated skin and auto-start AI Refine.
  useEffect(() => {
    if (session?.subject.subject_type !== "user") return;
    const pending = pendingRefineAfterAuthRef.current;
    if (!pending) return;
    pendingRefineAfterAuthRef.current = null;
    let cancelled = false;
    void getJob(pending.jobId)
      .then((res) => {
        if (cancelled) return;
        const restored = res.job;
        if (restored.job_status !== "succeeded" || !restored.asset_url) return;
        clearEditorPixelCache();
        setLiveTextureActive(false);
        latestSnapshotRef.current = null;
        patchWorkbench({
          job: restored,
          model: restored.model,
          skinUrl: `${restored.asset_url}?t=${Date.now()}`,
          skinName: "Starting skin",
          phase: "result",
          dirty: false,
          spinning: true,
          errorText: "",
          globalError: null,
        });
        setPendingAutoRefine({ jobId: restored.job_id, instruction: pending.instruction });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [session?.subject.subject_type]);

  // Reset AI Refine before/after state whenever a new generated job becomes active.
  useEffect(() => {
    setRefineInstruction("");
    setRefineFocusChips([]);
    setRefineBusy(false);
    setRefineStage(null);
    setRefineElapsedSec(0);
    setRefineError(null);
    setRefineNotice(null);
    setRefineSummary(null);
    setOriginalSkinUrl(null);
    setRefinedSkinUrl(null);
    setViewingRefined(false);
    setRefineCount(0);
  }, [job?.job_id]);

  // Live elapsed timer + real server stage polling while AI Refine is running.
  useEffect(() => {
    if (!refineBusy || !job?.job_id) return;
    const jobId = job.job_id;
    const started = Date.now();
    setRefineElapsedSec(0);
    const tick = window.setInterval(() => {
      setRefineElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 1000);
    let stopped = false;
    let pollTimer: number | undefined;
    const poll = () => {
      if (stopped) return;
      void getRefineProgress(jobId)
        .then((res) => {
          if (!stopped && res.stage) setRefineStage(res.stage);
        })
        .catch(() => undefined)
        .finally(() => {
          if (!stopped) pollTimer = window.setTimeout(poll, 1200);
        });
    };
    pollTimer = window.setTimeout(poll, 500);
    return () => {
      stopped = true;
      window.clearInterval(tick);
      if (pollTimer !== undefined) window.clearTimeout(pollTimer);
    };
  }, [refineBusy, job?.job_id]);

  const executeRefine = async (targetJobId: string, instructionText: string, savedOriginalUrl: string | null) => {
    setRefineBusy(true);
    setRefineStage("preparing");
    setRefineError(null);
    setRefineNotice(null);
    try {
      const res = await refineGeneratedSkin({
        jobId: targetJobId,
        instruction: instructionText,
      });
      if (!res.changed) {
        setRefineNotice(
          `${res.summary || "Your skin already matches cleanly."} No Emerald or free try was used — pick a focus chip or describe a specific tweak if you want changes.`,
        );
        return;
      }
      if (savedOriginalUrl && !originalSkinUrl) setOriginalSkinUrl(savedOriginalUrl);
      setRefinedSkinUrl(res.skin_data_url);
      setViewingRefined(true);
      setRefineCount((n) => n + 1);
      setRefineSummary(res.summary);
      setRefineInstruction("");
      setRefineFocusChips([]);
      clearEditorPixelCache();
      setLiveTextureActive(false);
      latestSnapshotRef.current = null;
      patchWorkbench({ skinUrl: res.skin_data_url, dirty: false });
      // Refresh header Emerald balance immediately after successful refine.
      void getSession()
        .then((fresh) => patchWorkbench({ session: fresh }))
        .catch(() => undefined);
    } catch (err) {
      if (err instanceof ApiError && err.code === "auth_required") {
        redirectToGoogleForRefine(targetJobId, instructionText);
        return;
      }
      setRefineError(safeVisitorErrorMessage(err, "Could not refine this skin right now. No Emerald was charged."));
    } finally {
      setRefineBusy(false);
      setRefineStage(null);
    }
  };

  // Auto-trigger AI Refine right after returning from Google sign-in once the job is restored.
  useEffect(() => {
    if (!pendingAutoRefine || job?.job_id !== pendingAutoRefine.jobId || !skinUrl) return;
    const req = pendingAutoRefine;
    setPendingAutoRefine(null);
    if (req.instruction) setRefineInstruction(req.instruction);
    void executeRefine(req.jobId, req.instruction, skinUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAutoRefine, job?.job_id, skinUrl]);

  const toggleRefineChip = (id: RefineFocusChipId) => {
    setRefineNotice(null);
    setRefineFocusChips((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const onRefineSkin = async () => {
    if (!job?.job_id || refineBusy || phase === "generating") return;
    const combinedInstruction = composeRefineInstruction(refineFocusChips, refineInstruction);
    const isSignedIn = session?.subject.subject_type === "user";
    if (!isSignedIn && !entitlement?.gen_unlimited) {
      redirectToGoogleForRefine(job.job_id, combinedInstruction);
      return;
    }
    const savedOriginal = originalSkinUrl ?? skinUrl;
    await executeRefine(job.job_id, combinedInstruction, savedOriginal);
  };

  const switchRefineView = (showRefined: boolean) => {
    const nextUrl = showRefined ? refinedSkinUrl : originalSkinUrl;
    if (!nextUrl || showRefined === viewingRefined) return;
    setViewingRefined(showRefined);
    clearEditorPixelCache();
    setLiveTextureActive(false);
    latestSnapshotRef.current = null;
    patchWorkbench({ skinUrl: nextUrl, dirty: false });
  };

  // Whenever a live parametric AI job finishes, load its stored SkinSpec so Free builder can refine it.
  useEffect(() => {
    if (!job?.job_id || job.job_status !== "succeeded" || job.conversion_method !== "param") return;
    let cancelled = false;
    fetch(jobRawUrl(job.job_id), { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: unknown) => {
        if (cancelled || !data || typeof data !== "object") return;
        const rec = data as Record<string, unknown>;
        const rawSpec = rec.spec ?? rec;
        if (rawSpec && typeof rawSpec === "object") {
          setActiveSpec(sanitize(rawSpec));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [job?.job_id, job?.job_status, job?.conversion_method]);

  const applyLocalSkinBlob = (blob: Blob, nextSpec: SkinSpec, label: string) => {
    const nextUrl = URL.createObjectURL(blob);
    if (ownedLocalSkinUrlRef.current) URL.revokeObjectURL(ownedLocalSkinUrlRef.current);
    ownedLocalSkinUrlRef.current = nextUrl;
    clearEditorPixelCache();
    setLiveTextureActive(false);
    latestSnapshotRef.current = null;
    setActiveSpec(nextSpec);
    patchWorkbench({
      skinUrl: nextUrl,
      skinName: label,
      model: nextSpec.slim ? "slim" : "classic",
      job: null,
      phase: "result",
      dirty: true,
    });
    clearGlobalError();
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    const param = new URLSearchParams(window.location.search).get("style");
    if (param && SKIN_STYLES.some((s) => s.id === param)) {
      setStyle(param as SkinStyleId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
  const showResultFeedback = Boolean(showViewer && job?.job_id && job.job_status === "succeeded");
  const generatedId = showResultFeedback && job?.source !== "remix" ? job?.job_id : undefined;
  const [skinOnlyId, setSkinOnlyId] = useState<string>();
  const [original, setOriginal] = useState<{ file: File; url: string }>();
  const sourceFile = resultPhoto && resultPhoto.jobId === generatedId ? resultPhoto.file : null;
  useEffect(() => {
    if (!sourceFile) {
      setOriginal(undefined);
      return;
    }
    const url = URL.createObjectURL(sourceFile);
    setOriginal({ file: sourceFile, url });
    return () => URL.revokeObjectURL(url);
  }, [sourceFile]);
  const compareUrl = original && original.file === sourceFile && leftStep === "generate" ? original.url : null;
  const comparing = !!compareUrl && skinOnlyId !== generatedId;
  const guestResult = Boolean(generatedId && remaining?.kind === "guest" && quotaExhausted);
  const reset = guestResult ? resetLabel(entitlement?.period_end) : null;
  const flow = useRef<{ id: string; events: ReturnType<typeof resultFlow> } | null>(null);
  const [firstDownload, setFirstDownload] = useState(false);
  useLayoutEffect(() => {
    if (!generatedId || !remaining) return;
    if (flow.current?.id !== generatedId) {
      flow.current = {
        id: generatedId,
        events: resultFlow(remaining.kind === "guest", job?.source ?? "unknown", quotaExhausted),
      };
    }
    if (leftStep === "edit") flow.current.events.open();
  }, [generatedId, remaining, job?.source, quotaExhausted, leftStep]);
  const currentEvents = () => generatedId && flow.current?.id === generatedId ? flow.current?.events : undefined;
  const showingExample = !hasSkin && phase !== "generating";
  const rotating = showingExample ? exampleSpin : spinning && showViewer;
  const busy = phase === "generating";
  useEffect(() => {
    if (initial !== "free" || hasSkin || busy) return;
    let cancelled = false;
    const { pixels } = renderParamSkin(activeSpec, false);
    void pixelsToPngBlob(pixels, 64, 64).then(blob => {
      if (!cancelled) applyLocalSkinBlob(blob, activeSpec, FREE_BUILDER_PRESETS[0]!.name);
    });
    return () => { cancelled = true; };
  }, [initial]);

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
    currentEvents()?.snapshot(snapshot.full);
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
    if (job && (job.job_status === "running" || job.job_status === "queued")) {
      void resumeGenerateJob(job);
      return;
    }
    if (quotaExhausted) {
      currentEvents()?.retry();
      openPaymentPrompt();
      return;
    }
    // Image mode must stay image even if leftover prompt text is present.
    if (genMode === "image") {
      if (preparingFile) return;
      const file = getWorkbenchState().selectedFile;
      if (!file) {
        setUploadError("Choose an image first: PNG, JPEG, WebP, HEIC, AVIF, or GIF (up to 20 MB).");
        return;
      }
      setUploadError(null);
      currentEvents()?.retry();
      void runGenerate({ source: "image", file });
      return;
    }
    if (prompt.trim()) {
      currentEvents()?.retry();
      void runGenerate({ source: "text" });
      return;
    }
    reportGlobalError("Describe a character to generate, or switch to From image.");
  };

  const onChooseFile = async (file: File | null) => {
    if (!file) {
      patchWorkbench({ selectedFile: null });
      return;
    }
    const rejectFile = (message: string) => {
      setPreparingFile(false);
      patchWorkbench({ selectedFile: null });
      if (fileRef.current) fileRef.current.value = "";
      setUploadError(message);
    };
    if (!isSupportedUploadFile(file)) {
      rejectFile(
        `${describeUnsupportedFile(file)} aren’t supported. Choose a PNG, JPEG, WebP, HEIC, AVIF, or GIF image (up to 20 MB).`,
      );
      return;
    }
    if (file.size > MAX_CLIENT_UPLOAD_BYTES) {
      rejectFile("This file is larger than 20 MB. Choose a smaller PNG, JPEG, WebP, HEIC, AVIF, or GIF image.");
      return;
    }
    setGenMode("image");
    setUploadError(null);
    clearGlobalError();
    setPreparingFile(true);
    try {
      const prepared = await prepareImageForUpload(file, entitlement?.max_upload_bytes ?? 8388608);
      patchWorkbench({ selectedFile: prepared });
      if (phase === "invalid" || phase === "failure") setPhase(hasSkin ? "result" : "empty");
    } catch (err) {
      rejectFile(
        err instanceof Error
          ? err.message
          : "Could not read this photo. Try a PNG, JPEG, WebP, HEIC, AVIF, or GIF image up to 20 MB.",
      );
    } finally {
      setPreparingFile(false);
    }
  };

  /** Convert any 64x64 skin image URL (data/blob/http) to PNG base64 matching the currently selected Classic/Slim arm UV layout. */
  const skinUrlPngBase64 = (url: string): Promise<string | undefined> =>
    new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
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
        if (c.width === 64 && c.height === 64) {
          try {
            const imgData = ctx.getImageData(0, 0, 64, 64);
            const normalized = ensureSkinArmModelRgba(imgData.data, model);
            if (normalized.converted) {
              imgData.data.set(normalized.data);
              ctx.putImageData(imgData, 0, 0);
            }
          } catch {
            // Keep original canvas if cross-origin pixel read is unavailable.
          }
        }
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
    if (url) {
      return skinUrlPngBase64(url);
    }
    if (skinUrl) {
      return skinUrlPngBase64(skinUrl);
    }
    return undefined;
  };

  const download = async (format: "png" | "mcpack") => {
    try {
      const recordDownload = currentEvents()?.capture();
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
      track("download", { format, generated: Boolean(job?.job_id) });
      a.remove();
      URL.revokeObjectURL(a.href);
      const first = recordDownload?.(format) ?? false;
      if (getWorkbenchState().skinUrl !== skinUrl || getWorkbenchState().phase === "generating") return;
      setFirstDownload(first);
      setPhase("download-success");
      if (first) requestAnimationFrame(() => document.getElementById("download-next")?.scrollIntoView({ block: "nearest" }));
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
    ? checkingInput ? `Checking input - ${formatElapsed(elapsedSec)}` : `Generating · 64×64 · ${formatElapsed(elapsedSec)}`
    : hasSkin
      ? `${skinName ?? "Starting skin"} · 64×64`
      : "Example skin · 64×64";
  const hasTopErrorBanner = Boolean(globalError || softNotice);
  const showBanner =
    !hasTopErrorBanner &&
    (phase === "failure" ||
      phase === "invalid" ||
      phase === "signin-required" ||
      phase === "download-success");
  const showStubBanner = !hasTopErrorBanner && (phase === "result" || phase === "download-success" || phase === "quota") && job?.backend === "stub" && Boolean(job.stub_label);

  const inputReady = genMode === "image" ? Boolean(selectedFile) : Boolean(prompt.trim());
  // Only an in-flight generate disables the button; input and
  // quota blockers stay clickable and open the payment dialog.
  const canGenerate = !busy && !preparingFile;
  const isGuestRemaining = remaining?.kind === "guest";
  const generateHelper = quotaExhausted
    ? isGuestRemaining
      ? "Your first Google sign-in includes 1 free Emerald."
      : "Top up your Emeralds to generate another skin."
    : preparingFile
      ? "Preparing your photo for upload…"
      : !inputReady
        ? genMode === "image"
          ? "Choose an image to continue. PNG, JPEG, WebP, HEIC, AVIF or GIF, up to 20 MB."
          : "Write a short description to continue."
        : genMode === "image"
          ? "PNG, JPEG, WebP, HEIC, AVIF or GIF, up to 20 MB."
          : "Text mode sends source text only. Switch to From image to use a photo.";

  const renderGenerateActions = (compact = false) => (
    <>
      <button
        type={leftStep === "generate" ? "submit" : "button"}
        form={leftStep === "generate" ? "skin-generate-form" : undefined}
        className={`btn btn-generate${inputReady && canGenerate ? " is-ready" : ""}${
          quotaExhausted ? " is-empty" : ""
        }`}
        disabled={busy}
        aria-disabled={busy}
        onClick={leftStep === "generate" ? undefined : onGenerate}
      >
        {remaining?.unlimited ? (
          "Generate skin · unlimited"
        ) : isGuestRemaining ? (
          remaining.value ? "Generate skin - 1 free this month" : "Free generation used"
        ) : remaining ? (
          <>
            Generate skin · 1 <EmeraldIcon size={16} /> · {remainingLabel(remaining)}
          </>
        ) : (
          "Generate skin"
        )}
      </button>
      {quotaExhausted && !guestResult &&
        (isGuestRemaining ? (
          <a
            className="quota-inline-topup"
            href={`/api/auth/google?next=${encodeURIComponent(location.pathname || "/")}`}
          >
            Sign in with Google (+1 free Emerald)
          </a>
        ) : (
          <Link className="quota-inline-topup" to={remaining?.pricingHref ?? "/pricing"}>
            Top up Emeralds
          </Link>
        ))}
      <p className="upload-hint">{guestResult ? "You can still edit and download this skin for free." : generateHelper}</p>
      {!compact && !guestResult && (
        <p className="value-strip">
          No subscription · <strong>$0.15–$0.25/skin</strong> · Free 1st try
        </p>
      )}
    </>
  );

  return (
    <div className={bodyClass}>
      <ErrorBanner />
      <GemToast />
      <Skip />
      {!hasTopErrorBanner && !stageInView && busy && (
        <div className="gen-float-bar is-working" role="status" aria-live="polite">
          <span className="gen-float-dot" aria-hidden="true" />
          <span className="gen-float-text">
            Generating your skin… <strong>{formatElapsed(elapsedSec)}</strong>
          </span>
          <button
            type="button"
            className="btn gen-float-btn"
            onClick={() => scrollToWorkbench(false)}
          >
            View progress ↑
          </button>
        </div>
      )}
      {!hasTopErrorBanner && !stageInView && !busy && readyBannerPending && showViewer && (
        <div className="gen-float-bar is-ready" role="status" aria-live="polite">
          <span className="gen-float-check" aria-hidden="true">✓</span>
          <span className="gen-float-text">
            <strong>Your skin is ready!</strong> Preview, edit on 3D or download.
          </span>
          <div className="gen-float-actions">
            <button
              type="button"
              className="btn btn-primary gen-float-btn"
              onClick={() => scrollToWorkbench(true)}
            >
              View &amp; download ↑
            </button>
            <button
              type="button"
              className="gen-float-close"
              aria-label="Dismiss ready notice"
              onClick={() => setReadyBannerPending(false)}
            >
              ×
            </button>
          </div>
        </div>
      )}
      <div className="first-screen">
        <Nav />
        <main id="main" ref={workbenchRef} className="first-tool">
          {showBanner && (
            <div className="wrap first-screen-banner">
              {renderBanner(phase, errorText, {
                onGenerate,
                setPhase,
                onImport: () => importRef.current?.click(),
                onDismiss: dismissErrorBanner,
                firstResult: firstDownload && Boolean(generatedId),
                guestResult,
                reset,
                onEdit: () => {
                  dismissErrorBanner();
                  setLeftStep("edit");
                  requestAnimationFrame(() => document.getElementById("studio-edit")?.focus());
                },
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
                {tool ? <><h1>{tool.h}</h1><p className="subhead">{tool.description}</p></> : <><h1>
                  <span className="h1-brand">SkinGen</span> — Minecraft AI <span className="h1-accent">skin generator</span> from image and text
                </h1>
                <p className="subhead">
                  Upload a photo or drawing, or switch to describe a character.
                </p></>}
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
                title={hasSkin ? "Paint directly on the 3D skin" : "Generate, build, or import a skin first"}
                onClick={() => {
                  if (hasSkin) setLeftStep("edit");
                }}
              >
                <span className="workbench-step-num" aria-hidden="true">2</span>
                Edit on 3D
              </button>
            </nav>
            {leftStep === "edit" && hasSkin ? (
              <div className="bench-edit-3d-wrap" id="studio-edit" tabIndex={-1}>
                <div className="editor3d-page-card">
                  <div className="panel-head">
                    <span>3D Direct Editor · {skinName ?? "Current skin"}</span>
                    <div className="stage-actions-row">
                      <button
                        type="button"
                        className="btn btn-mini"
                        onClick={() => setLeftStep("generate")}
                      >
                        ← Back to Generate / Builder
                      </button>
                      <button
                        type="button"
                        className="btn btn-mini"
                        onClick={() => setShareOpen(true)}
                      >
                        Share
                      </button>
                      <button
                        type="button"
                        className="btn btn-mini"
                        onClick={() => void download("mcpack")}
                      >
                        .mcpack
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-mini"
                        onClick={() => void download("png")}
                      >
                        Download PNG
                      </button>
                    </div>
                  </div>
                  <SkinEditor3D
                    skinUrl={skinUrl}
                    model={model}
                    restoreFromCache
                    onSnapshot={onEditorSnapshot}
                    onPixelsChange={() => {
                      setDirty(true);
                      bindEditorCanvas();
                    }}
                  />
                </div>
              </div>
            ) : (
            <div className="bench-columns">
            <div className="bench-left">
                <form
                  id="skin-generate-form"
                  className="gen-card"
                  aria-label="Image to skin, text to skin, and free skin builder"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (genMode !== "free") onGenerate();
                  }}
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
                      onClick={() => {
                        setUploadError(null);
                        setGenMode("text");
                      }}
                    >
                      From text
                    </button>
                    <button
                      type="button"
                      role="tab"
                      className={`gen-mode-tab is-free${genMode === "free" ? " is-on" : ""}`}
                      aria-selected={genMode === "free"}
                      disabled={busy}
                      onClick={async () => {
                        setUploadError(null);
                        setGenMode("free");
                        if (!hasSkin) {
                          const { pixels } = renderParamSkin(activeSpec, false);
                          const blob = await pixelsToPngBlob(pixels, 64, 64);
                          applyLocalSkinBlob(blob, activeSpec, FREE_BUILDER_PRESETS[0]!.name);
                        }
                      }}
                    >
                      <span>Free builder</span>
                      <span className="gen-mode-free-badge">FREE</span>
                    </button>
                  </div>
                  {genMode === "free" ? (
                    <FreeSkinBuilder
                      spec={activeSpec}
                      busy={busy}
                      onChangeSpec={(nextSpec, blob, label) => applyLocalSkinBlob(blob, nextSpec, label)}
                      onOpenEdit3D={() => {
                        if (hasSkin) setLeftStep("edit");
                      }}
                    />
                  ) : (
                  <>
                  {genMode === "image" ? (
                    <div className="gen-field">
                      <div className="gen-field-label">{roblox ? "Roblox avatar screenshot" : "Photo or drawing"}</div>
                      {roblox && <small>Use a full-body front view. Crop out chat and menus. No username needed.</small>}
                      {preparingFile ? (
                        <div className="drop-zone is-selected" aria-live="polite">
                          <div className="drop-zone-title">Preparing photo…</div>
                          <div className="drop-zone-meta">Converting HEIC / optimizing size</div>
                        </div>
                      ) : selectedFile ? (
                        <div className="drop-zone is-selected" aria-live="polite">
                          {photoPreview && <img className="upload-preview" src={photoPreview} alt="Selected photo or drawing" />}
                          <div className="upload-preview-info">
                            <div className="drop-zone-title" title={selectedFile.name}>{selectedFile.name}</div>
                            <div className="drop-zone-meta">Ready to generate</div>
                            <div className="upload-preview-actions">
                              <button type="button" className="btn btn-upload" disabled={busy} onClick={() => fileRef.current?.click()}>
                                Replace
                              </button>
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
                          </div>
                        </div>
                      ) : (
                        <div
                          className={`drop-zone${dragOver ? " is-dragover" : ""}${uploadError ? " has-error" : ""}`}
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
                          <div className="drop-zone-title">{uploadError ? "Image not accepted" : roblox ? "Drop your avatar screenshot here" : "Drop an image here"}</div>
                          <button
                            type="button"
                            className="btn btn-upload"
                            disabled={busy}
                            aria-disabled={busy}
                            onClick={() => fileRef.current?.click()}
                          >
                            {uploadError ? "Choose another file" : "Choose a file"}
                          </button>
                          {uploadError ? (
                            <p className="drop-zone-error" role="alert">
                              {uploadError}
                            </p>
                          ) : (
                            <div className="drop-zone-meta">PNG, JPEG, WebP, HEIC, AVIF or GIF, up to 20 MB</div>
                          )}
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
                      {initial === "text" && <div className="tool-links">{[["Frog hoodie","Green frog hoodie with a cream pocket, dark jeans and white sneakers"],["Ice knight","Knight in ice blue armor with a silver crown and dark boots"],["Space pilot","Orange flight suit, navy gloves and a gold visor"]].map(([label,value]) => <button type="button" className="btn btn-mini" key={label} disabled={busy} onClick={() => setPrompt(value)}>{label}</button>)}</div>}
                    </div>
                  )}
                  <div className="style-picker" role="group" aria-label="Generation style">
                    <button
                      type="button"
                      className="style-picker-head"
                      ref={styleToggle}
                      aria-expanded={stylesOpen}
                      onClick={() => setStylesOpen((open) => !open)}
                    >
                      <span className="gen-field-label">Style</span>
                      <span className="style-current">{activeStyle.label}</span>
                      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                        <path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" />
                      </svg>
                    </button>
                    {stylesOpen && <div className="style-picker-grid">
                      {SKIN_STYLES.map((item) => {
                        const active = style === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            className={`style-chip${active ? " is-on" : ""}${item.id === "christmas" ? " is-festive" : ""}`}
                            aria-pressed={active}
                            disabled={busy}
                            title={item.tagline}
                            onClick={() => {
                              setStyle(item.id);
                              setStylesOpen(false);
                              styleToggle.current?.focus({ preventScroll: true });
                              if (!hasSkin && phase !== "generating") {
                                setExamplePose(undefined);
                                setExampleSpin(true);
                              }
                            }}
                          >
                            {item.badge && <span className="style-chip-badge">{item.badge}</span>}
                            <span className="style-chip-art" aria-hidden="true">
                              <GallerySkin url={item.skin} label={`${item.label} style`} />
                            </span>
                            <span className="style-chip-label">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>}
                  </div>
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
                  <div className="gen-card-footer">{renderGenerateActions(false)}</div>
                  </>
                  )}
                </form>
            </div>
            <div className="bench-right">
              <div className={stageClass}>
                <div className="stage-space">
                  {showViewer && skinUrl ? (
                    <>
                      {compareUrl && (
                        <div className="result-switch" role="group" aria-label="Preview mode">
                          <button type="button" aria-pressed={comparing} onClick={() => setSkinOnlyId(undefined)}>Compare</button>
                          <button type="button" aria-pressed={!comparing} onClick={() => setSkinOnlyId(generatedId)}>Skin only</button>
                        </div>
                      )}
                      <div className={comparing ? "stage-example-wrap result-pair" : compareUrl ? "result-solo" : undefined}>
                        <div className={comparing ? "stage-example" : undefined}>
                          {comparing && <figure><img src={compareUrl!} alt="Original upload" /><figcaption>Original</figcaption></figure>}
                          {comparing && <span className="stage-example-arrow" aria-hidden="true">&rarr;</span>}
                          <div className={comparing ? "result-model" : undefined}>
                            <div className={comparing ? "result-canvas" : undefined}>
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
                            </div>
                            {comparing && <div className="result-caption">Skin &middot; Drag to rotate</div>}
                          </div>
                        </div>
                      </div>
                    </>
                  ) : phase === "generating" ? (
                    checkingInput ? (
                      <div className="stage-hint is-generating-hint" role="status">Checking your request before generation...</div>
                    ) : (
                    <GeneratingStage
                      elapsedSec={elapsedSec}
                      source={job?.source ?? (genMode === "free" ? "text" : genMode)}
                      style={style}
                      isGuest={remaining?.kind === "guest"}
                      progressStage={progressStage ?? job?.progress_stage ?? null}
                    />
                    )
                  ) : (
                    <div className="stage-example-wrap" aria-label="Skin style preview">
                      <div className="stage-example">
                        <figure>
                          {genMode === "text" ? <button type="button" className="prompt-card" onClick={() => setPrompt("A student in a red plaid shirt, white tee, dark jeans and sneakers")}>“A student in a red plaid shirt, white tee, dark jeans and sneakers”<br/><strong>Use prompt →</strong></button> : avatarExample ? (
                            <img src={`/assets/roblox/${avatarExample.id}.jpg`} alt={avatarExample.alt} />
                          ) : <img src="/assets/illustrations/teen.png" alt="Student wearing a plaid shirt and carrying books" />}
                          <figcaption>{genMode === "text" ? "Example prompt" : avatarExample ? "Roblox avatar" : "Example photo"}</figcaption>
                        </figure>
                        <span className="stage-example-arrow" aria-hidden="true">→</span>
                        <figure>
                          <GallerySkin
                            url={avatarExample ? `/assets/roblox/${avatarExample.id}.png` : activeStyle.skin}
                            label={`${activeStyle.label} 3D skin example`}
                            spin={exampleSpin}
                            walking={exampleWalk}
                            pose={examplePose}
                            pause={() => setExampleSpin(false)}
                          />
                          <figcaption>{activeStyle.label} style &middot; Drag to rotate</figcaption>
                        </figure>
                      </div>
                    </div>
                  )}
                </div>
                <div className="stage-dock">
                  {showViewer && (
                    <button
                      type="button"
                      className="btn stage-edit-next"
                      onClick={() => {
                        setLeftStep("edit");
                        requestAnimationFrame(() => {
                          const editor = document.getElementById("studio-edit");
                          editor?.focus({ preventScroll: true });
                          editor?.scrollIntoView({ block: "start" });
                        });
                      }}
                    >
                      <span>Free detail fixes</span>
                      <strong>Edit in 3D &rarr;</strong>
                    </button>
                  )}
                  {showViewer && job?.job_status === "succeeded" && (
                    <div className="ai-refine-card" aria-label="AI Refine">
                      {refinedSkinUrl && originalSkinUrl && (
                        <div className="ai-refine-compare">
                          <div className="ai-refine-toggle" role="group" aria-label="Compare original and refined skin">
                            <button
                              type="button"
                              className={`chip${viewingRefined ? " is-on" : ""}`}
                              aria-pressed={viewingRefined}
                              disabled={refineBusy}
                              onClick={() => switchRefineView(true)}
                            >
                              {refineCount > 1 ? `✨ Refined #${refineCount}` : "✨ Refined"}
                            </button>
                            <button
                              type="button"
                              className={`chip${!viewingRefined ? " is-on" : ""}`}
                              aria-pressed={!viewingRefined}
                              disabled={refineBusy}
                              onClick={() => switchRefineView(false)}
                            >
                              Original
                            </button>
                          </div>
                          {refineSummary && <span className="ai-refine-summary">{refineSummary}</span>}
                        </div>
                      )}
                      <div className="ai-refine-row">
                        <div className="ai-refine-chips" role="group" aria-label="Choose what to fix">
                          {REFINE_FOCUS_CHIPS.map((chip) => {
                            const active = refineFocusChips.includes(chip.id);
                            return (
                              <button
                                key={chip.id}
                                type="button"
                                className={`ai-refine-chip${active ? " is-on" : ""}`}
                                aria-pressed={active}
                                disabled={refineBusy}
                                onClick={() => toggleRefineChip(chip.id)}
                              >
                                {chip.label}
                              </button>
                            );
                          })}
                        </div>
                        <input
                          type="text"
                          className="ai-refine-input"
                          value={refineInstruction}
                          maxLength={240}
                          disabled={refineBusy}
                          placeholder={
                            refineFocusChips.length
                              ? "Add extra detail (optional)"
                              : "What should AI fix? (e.g. black hat, white socks)"
                          }
                          onChange={(e) => {
                            setRefineNotice(null);
                            setRefineInstruction(e.target.value);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void onRefineSkin();
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="btn btn-mini ai-refine-btn"
                          disabled={refineBusy}
                          onClick={() => void onRefineSkin()}
                        >
                          {refineBusy ? (
                            <>Refining · {formatElapsed(refineElapsedSec)}</>
                          ) : entitlement?.gen_unlimited ? (
                            <span>
                              {refineFocusChips.length || refineInstruction.trim()
                                ? refinedSkinUrl
                                  ? "✨ Refine selected"
                                  : "✨ AI Refine"
                                : refinedSkinUrl
                                  ? "✨ Auto-check again"
                                  : "✨ Safe Auto-Refine"}
                            </span>
                          ) : session?.subject.subject_type === "user" && entitlement?.refine_free_available ? (
                            <>
                              <span>
                                {refineFocusChips.length || refineInstruction.trim()
                                  ? refinedSkinUrl
                                    ? "✨ Refine selected"
                                    : "✨ AI Refine"
                                  : "✨ Safe Auto-Refine"}
                              </span>
                              <span className="ai-refine-cost">Free 1st try</span>
                            </>
                          ) : session?.subject.subject_type === "user" ? (
                            <>
                              <span>
                                {refineFocusChips.length || refineInstruction.trim()
                                  ? refinedSkinUrl
                                    ? "✨ Refine selected"
                                    : "✨ AI Refine"
                                  : "✨ Safe Auto-Refine"}
                              </span>
                              <span className="ai-refine-cost">
                                <EmeraldIcon size={13} />1
                              </span>
                            </>
                          ) : (
                            <>
                              <span>
                                {refineFocusChips.length || refineInstruction.trim()
                                  ? "✨ AI Refine"
                                  : "✨ Safe Auto-Refine"}
                              </span>
                              <span className="ai-refine-cost">1 free try</span>
                            </>
                          )}
                        </button>
                      </div>
                      {refineBusy ? (
                        <div className="ai-refine-progress" role="status" aria-live="polite">
                          <div className="ai-refine-progress-head">
                            <span>
                              {refineStage === "reviewing"
                                ? "4/4 Final safety check"
                                : refineStage === "rendering"
                                  ? "3/4 Applying targeted fixes"
                                  : refineStage === "comparing"
                                    ? "2/4 Comparing Front, Side & Back"
                                    : "1/4 Checking request"}
                            </span>
                            <span className="ai-refine-timer">{formatElapsed(refineElapsedSec)}</span>
                          </div>
                          <div className="ai-refine-progress-track" aria-hidden="true">
                            <div
                              className="ai-refine-progress-bar"
                              style={{
                                width:
                                  refineStage === "reviewing"
                                    ? "92%"
                                    : refineStage === "rendering"
                                      ? "78%"
                                      : refineStage === "comparing"
                                        ? "52%"
                                        : "22%",
                              }}
                            />
                          </div>
                          <span className="ai-refine-note">
                            {entitlement?.gen_unlimited
                              ? "Unlimited preview account · Comparing against latest version."
                              : entitlement?.refine_free_available
                                ? "Using your 1 free try · No charge if no fix is needed."
                                : "1 Emerald only when changes apply · No charge if none needed."}
                          </span>
                        </div>
                      ) : (
                        <span className="ai-refine-note">
                          {refineFocusChips.length || refineInstruction.trim()
                            ? entitlement?.gen_unlimited
                              ? "Targeted refine · Untouched areas stay locked."
                              : session?.subject.subject_type === "user" && entitlement?.refine_free_available
                                ? "Targeted refine · 1 free try included, then 1 Emerald."
                                : session?.subject.subject_type === "user"
                                  ? "Targeted refine · 1 Emerald only on success."
                                  : "Continues with Google · 1 free try, then 1 Emerald."
                            : entitlement?.gen_unlimited
                              ? "Tip: pick a focus chip above for best results, or run safe auto-check."
                              : "Pick a focus chip for best results · Blank auto-check charges nothing if already clean."}
                        </span>
                      )}
                      {refineNotice && (
                        <p className="ai-refine-notice" role="status">
                          {refineNotice}
                        </p>
                      )}
                      {refineError && (
                        <div className="ai-refine-error-box" role="alert">
                          <p className="ai-refine-error">{refineError}</p>
                        </div>
                      )}
                    </div>
                  )}
                  <div className="stage-bar">
                    <span className="stage-name">{stageLabel}</span>
                    <div className="stage-actions">
                      <div className="stage-actions-row">
                        <button
                          type="button"
                          className="btn btn-stage"
                          disabled={!showViewer && !showingExample}
                          aria-disabled={!showViewer && !showingExample}
                          onClick={() => {
                            if (showingExample) {
                              setExampleSpin(false);
                              setExamplePose({ back: false });
                              return;
                            }
                            setPreviewAngle("front");
                            setSpinning(true);
                          }}
                        >
                          Front
                        </button>
                        <button
                          type="button"
                          className="btn btn-stage"
                          disabled={!showViewer && !showingExample}
                          aria-disabled={!showViewer && !showingExample}
                          onClick={() => {
                            if (showingExample) {
                              setExampleSpin(false);
                              setExamplePose({ back: true });
                              return;
                            }
                            setPreviewAngle("back");
                            setSpinning(true);
                          }}
                        >
                          Back
                        </button>
                      </div>
                      <button
                        type="button"
                        className={`btn btn-stage btn-spin${rotating ? " is-on" : ""}`}
                        disabled={!showViewer && !showingExample}
                        aria-disabled={!showViewer && !showingExample}
                        onClick={() => showingExample ? setExampleSpin(!exampleSpin) : setSpinning(!spinning)}
                      >
                        {rotating ? "Pause spin" : "Spin"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-stage"
                        disabled={!showViewer}
                        aria-disabled={!showViewer}
                        onClick={() => setShareOpen(true)}
                      >
                        Share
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
                    </div>
                  </div>
                  {reset && <p className="result-reset">Next free generation<br /><strong>{reset}</strong></p>}
                  {showResultFeedback && job ? (
                    <ResultFeedback key={job.job_id} jobId={job.job_id} />
                  ) : null}
                </div>
              </div>
            </div>
            </div>
            )}
          </div>
        </main>
        <p className="wrap home-faq-line">
          Questions about accounts, free generations, or Emeralds? See the <Link to="/faq#faq">Minecraft skin FAQ</Link> for short, verified answers.
        </p>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/heic,image/heif,image/avif,image/gif,image/bmp,.png,.jpg,.jpeg,.jfif,.webp,.heic,.heif,.avif,.gif,.bmp"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void onChooseFile(file);
        }}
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
      <ShareSkinModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        jobId={job?.job_status === "succeeded" ? job.job_id : null}
        model={model}
        defaultTitle={skinName || null}
        skinSource={liveTextureRef.current || editorCanvasRef.current || skinUrl}
        includePngBytes={dirty || !job || job.job_status !== "succeeded"}
        analyticsSource={leftStep === "edit" ? "home_edit" : "home"}
      />
      {tool ? <Tips tool={tool} /> : <HomeLower isGenerating={busy} onRemixSkin={handleRemixSkin} />}
      <Footer />
    </div>
  );
}

function renderBanner(
  phase: Phase,
  errorText: string,
  actions: {
    onGenerate: () => void;
    setPhase: (p: Phase) => void;
    onImport: () => void;
    onDismiss: () => void;
    firstResult: boolean;
    guestResult: boolean;
    reset: string | null;
    onEdit: () => void;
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
          <button type="button" className="btn" onClick={actions.onDismiss}>
            Dismiss
          </button>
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
          <button type="button" className="btn" onClick={actions.onDismiss}>
            Dismiss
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
          <button type="button" className="btn" onClick={actions.onDismiss}>
            Dismiss
          </button>
        </div>
      </div>
    );
  }
  if (phase === "download-success" && actions.firstResult) {
    return (
      <section className="download-next" id="download-next" aria-label="After download">
        <div>
          <strong role="status">Download started. Want to tweak a detail?</strong>
          <p>Adjust hair, colors or clothing for free. Download again when you're ready.</p>
          <div className="btn-row">
            <button type="button" className="btn btn-primary" onClick={actions.onEdit}>Edit in 3D</button>
            <Link className="btn" to="/how-to-apply">How to apply a Minecraft skin</Link>
          </div>
        </div>
        {actions.guestResult && <div className="download-guest">
          <strong>Want a different skin?</strong>
          <p>You've used this month's free generation. {actions.reset && <>Your next one is <b>{actions.reset}</b>.</>}</p>
          <a href="/api/auth/google?next=%2F%3Ffrom%3Ddownload" onClick={() => track("download_signin_click")}>
            First Google sign-in gives you 1 extra generation
          </a>
        </div>}
        <button type="button" className="download-close" aria-label="Dismiss" onClick={actions.onDismiss}>&times;</button>
      </section>
    );
  }
  if (phase === "download-success") {
    return (
      <div className="callout callout-ok">
        <p>Next, see how to apply the file. Xbox, PlayStation, and Switch cannot import custom skins.</p>
        <div className="btn-row">
          <Link className="btn btn-primary" to="/how-to-apply">
            How to apply a Minecraft skin
          </Link>
          <button type="button" className="btn" onClick={actions.onDismiss}>
            Dismiss
          </button>
        </div>
      </div>
    );
  }
  return null;
}
