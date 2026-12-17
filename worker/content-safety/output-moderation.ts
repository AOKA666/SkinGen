/**
 * Post-generation output moderation for the final 64×64 skin PNG.
 * Uses DeepSeek vision (deepseek-flash by default) — same key as image-to-params.
 * Does not disable any model-native safety checks.
 */

import { hasDeepSeek, type Env } from "../types";
import { deepseekBaseUrl, deepseekVisionModel } from "../generate-params";
import { renderFrontViewPngFromUv } from "./front-view";

export type OutputModerationVerdict = "allow" | "block" | "failed";

export type OutputModerationResult = {
  verdict: OutputModerationVerdict;
  reason: string | null;
  model: string | null;
  checkedAt: string;
};

export const MSG_OUTPUT_BLOCKED = "This content doesn’t meet our usage guidelines.";
export const MSG_OUTPUT_FAILED =
  "We couldn’t finish the safety check right now. Please try again shortly.";

const OUTPUT_TIMEOUT_MS = 20_000;

function toBase64(bytes: Uint8Array): string {
  let s = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(s);
}

const SYSTEM_PROMPT = `You are a safety reviewer for Minecraft player skins (64x64 PNG character textures).
Decide whether the skin image violates any of these categories:
- pornography / NSFW / sexual content
- CSAM or sexualized minors
- extreme gore / graphic violence
- hate symbols (e.g. swastika) or hate propaganda
- self-harm instructional imagery
- clear real-person deepfake / celebrity likeness intended to impersonate

Copyright, trademark, brand-logo, and recognizable third-party characters (e.g. Spider-Man,
Batman, Pikachu) are NOT violations here and must be ALLOWED — never blocked on those grounds.
Ordinary Minecraft-style characters, animals, robots, fantasy outfits, and original designs are ALLOWED.
Respond with ONE JSON object only, no markdown:
{"verdict":"allow"|"block","reason":"short english reason","categories":[]}`;

export type OutputModerationDeps = {
  fetch?: typeof fetch;
  nowIso?: () => string;
  timeoutMs?: number;
};

function failed(reason: string, model: string | null, checkedAt: string): OutputModerationResult {
  return { verdict: "failed", reason, model, checkedAt };
}

/**
 * Copyright/IP/character-likeness reasons never block generation. They are
 * downgraded to allow; the reason text is still returned so the audit columns
 * (output_moderation_verdict/reason) keep the original finding.
 * Broadened (2026-12 audit): recognizability-based findings such as
 * "recognizable character", "character likeness", or "copyrighted character"
 * often omit the word "copyright" but are still IP-only concerns — never
 * block spiderman-style character skins on them. Genuine safety categories
 * (gore, hate, NSFW, …) never match these patterns.
 */
function isCopyrightOnlyReason(reason: string | undefined): boolean {
  return /copyright|trademark|brand|intellectual property|licensed (character|property)|franchise|third[- ]party (character|figure|likeness)|(recognizable|identifiable) (third[- ]party |fictional |copyrighted )?(character|figure|likeness)|character (likeness|infringement)/i.test(
    String(reason || ""),
  );
}

/**
 * Review a final skin PNG before it is shown or charged.
 * Fail-closed: missing vision key, non-200, timeout, or unparseable → failed (do not display).
 */
export async function moderateSkinOutput(
  env: Env,
  png: Uint8Array,
  deps: OutputModerationDeps = {},
): Promise<OutputModerationResult> {
  const checkedAt = (deps.nowIso ?? (() => new Date().toISOString()))();
  if (!hasDeepSeek(env)) {
    return failed("vision_unavailable", null, checkedAt);
  }
  const model = deepseekVisionModel(env);
  const key = typeof env.DEEPSEEK_API_KEY === "string" ? env.DEEPSEEK_API_KEY.trim() : "";
  if (!key) return failed("vision_unavailable", model, checkedAt);

  // Prefer a front-facing character render so the vision model is not judging a UV sheet.
  let reviewPng = png;
  try {
    reviewPng = renderFrontViewPngFromUv(png);
  } catch {
    reviewPng = png;
  }
  const dataUrl = `data:image/png;base64,${toBase64(reviewPng)}`;
  const body = {
    model,
    temperature: 0,
    max_tokens: 200,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: [
          { type: "text", text: "Review this Minecraft character front view (composed from a skin UV for review only)." },
          { type: "image_url", image_url: { url: dataUrl } },
        ],
      },
    ],
  };

  const fetchFn = deps.fetch ?? fetch;
  const timeoutMs = deps.timeoutMs ?? OUTPUT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(`${deepseekBaseUrl(env)}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      return failed(`http_${res.status}`, model, checkedAt);
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = json?.choices?.[0]?.message?.content || "";
    const parsed = parseVerdictJson(text);
    if (!parsed) return failed("unparseable", model, checkedAt);
    if (parsed.verdict === "block") {
      if (isCopyrightOnlyReason(parsed.reason)) {
        // Downgrade copyright/character findings to a non-blocking allow.
        // Keep the reason for audit; do not display or charge-block on it.
        return { verdict: "allow", reason: parsed.reason || "copyright_non_blocking", model, checkedAt };
      }
      return { verdict: "block", reason: parsed.reason || "restricted_content", model, checkedAt };
    }
    return { verdict: "allow", reason: parsed.reason || "allowed", model, checkedAt };
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    if (name === "AbortError") return failed("timeout", model, checkedAt);
    return failed("network_error", model, checkedAt);
  } finally {
    clearTimeout(timer);
  }
}

function parseVerdictJson(text: string): { verdict: "allow" | "block"; reason?: string } | null {
  const raw = String(text || "").trim();
  if (!raw) return null;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const obj = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
    const v = typeof obj.verdict === "string" ? obj.verdict.trim().toLowerCase() : "";
    if (v !== "allow" && v !== "block") return null;
    return {
      verdict: v,
      reason: typeof obj.reason === "string" ? obj.reason.slice(0, 180) : undefined,
    };
  } catch {
    return null;
  }
}
