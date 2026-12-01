import type {
  ApiErrorBody,
  ContactSuccess,
  Entitlement,
  ExportSuccess,
  GenerateSuccess,
  JobStatusSuccess,
  LogoutSuccess,
  SessionResponse,
  SkinModel,
} from "@contracts/types";

export class ApiError extends Error {
  code: string;
  status: number;
  details?: Record<string, unknown>;
  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const SERVICE_INTERRUPTED_MESSAGE = "The service was interrupted. Please try again in a moment.";

export async function parse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown;
  try {
    data = JSON.parse(text) as unknown;
  } catch {
    throw new ApiError(res.status || 502, "service_interrupted", SERVICE_INTERRUPTED_MESSAGE);
  }
  const failed = !res.ok || (typeof data === "object" && data !== null && "ok" in data && (data as { ok: boolean }).ok === false);
  if (failed) {
    const err = data as ApiErrorBody;
    throw new ApiError(res.status, err.error?.code || "internal_error", err.error?.message || res.statusText, err.error?.details);
  }
  return data as T;
}

export async function getSession(): Promise<SessionResponse> {
  return parse<SessionResponse>(await fetch("/api/session", { credentials: "same-origin" }));
}

export async function logoutSession(): Promise<LogoutSuccess> {
  return parse<LogoutSuccess>(
    await fetch("/api/logout", { method: "POST", credentials: "same-origin" }),
  );
}

export async function generateSkin(opts: {
  prompt?: string;
  file?: File | null;
  model: SkinModel;
  source: "text" | "image" | "remix";
  lookId?: string;
}): Promise<GenerateSuccess> {
  const form = new FormData();
  if (opts.prompt) form.set("prompt", opts.prompt);
  form.set("model", opts.model);
  form.set("source", opts.source);
  if (opts.lookId) form.set("look_id", opts.lookId);
  if (opts.file) form.set("image", opts.file);
  return parse<GenerateSuccess>(
    await fetch("/api/generate", { method: "POST", body: form, credentials: "same-origin" }),
  );
}

export async function getJob(jobId: string): Promise<JobStatusSuccess> {
  return parse<JobStatusSuccess>(await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, { credentials: "same-origin" }));
}

export function jobRawUrl(jobId: string): string {
  return `/api/jobs/${encodeURIComponent(jobId)}/raw`;
}

export async function requestExport(opts: {
  format: "png" | "mcpack";
  jobId?: string;
  model?: SkinModel;
  pngBase64?: string;
}): Promise<ExportSuccess> {
  return parse<ExportSuccess>(
    await fetch("/api/export", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        format: opts.format,
        job_id: opts.jobId,
        model: opts.model,
        png_base64: opts.pngBase64,
      }),
    }),
  );
}

export async function sendContact(opts: {
  email: string;
  message: string;
  topic?: "support" | "complaint" | "waitlist";
}): Promise<ContactSuccess> {
  return parse<ContactSuccess>(
    await fetch("/api/contact", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(opts),
    }),
  );
}

export function isQuota(err: unknown): boolean {
  return err instanceof ApiError && err.code === "quota_exceeded";
}

export type { Entitlement };
