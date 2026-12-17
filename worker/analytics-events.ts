/**
 * Shipsite measurement events (Worker side).
 *
 * One shared insert path writes every shipsite_events row into the D1 the
 * Worker already binds as DB (migrations/0009_shipsite_events.sql, applied
 * to preview and production). The browser measurement kit POSTs
 * {name, path, props, sid} to /api/_site/events; handleSiteEventPost
 * validates the body, rate-limits per visitor, stores the row with an
 * "evt_" + 16-hex id and prunes rows older than 90 days. The four
 * Worker-owned funnel events (checkout_started, purchase, refund,
 * checkout_completed) are refused on the public route with 400 and stored
 * only by the Worker's own handlers through recordWorkerEvent, with an
 * "evs_" + 16-hex id. Nothing is stored for a refused body, and no event is
 * reported unless it actually happens.
 */

import type { Env } from "./types";

const EVENT_NAME_RE = /^[a-z][a-z0-9_]{1,39}$/;
const SID_RE = /^[0-9a-f]{16}$/;
/** Written only by the Worker's own payment code; the page route refuses them. */
const WORKER_ONLY_EVENTS: ReadonlySet<string> = new Set([
  "purchase",
  "refund",
  "checkout_started",
  "checkout_completed",
  "guest_ai_cost_warn",
]);
const RETENTION_DAYS = 90;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_PER_WINDOW = 60;
const MAX_PATH_LENGTH = 512;
const MAX_PROPS_BYTES = 2048;

export type WorkerEventContext = { waitUntil(promise: Promise<unknown>): void };

export type WorkerOwnedEventName =
  | "checkout_started"
  | "purchase"
  | "refund"
  | "checkout_completed"
  | "guest_ai_cost_warn";

function hexId(prefix: "evt_" | "evs_"): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return prefix + hex;
}

/**
 * Keep only a few short scalar props (a format, a plan id, a duration, probe
 * and funnel tags). Drop nested values and anything long: never what the
 * visitor typed or uploaded, never an email.
 */
function sanitizeProps(raw: unknown): string | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (Object.keys(out).length >= 16) break;
    if (!/^[A-Za-z0-9_.:-]{1,40}$/.test(key)) continue;
    if (typeof value === "string") {
      if (value.length > 120) continue;
      out[key] = value;
    } else if (typeof value === "number" && Number.isFinite(value)) {
      out[key] = value;
    } else if (typeof value === "boolean") {
      out[key] = value;
    }
  }
  const serialized = JSON.stringify(out);
  if (!serialized || serialized === "{}" || serialized.length > MAX_PROPS_BYTES) return null;
  return serialized;
}

/** The one shared insert path for every shipsite_events row. */
async function insertEvent(
  env: Env,
  workerOwned: boolean,
  row: { name: string; path: string; props: string | null; sid: string; occurredAt: string },
): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(hexId(workerOwned ? "evs_" : "evt_"), row.name, row.path, row.props, row.occurredAt, row.sid)
    .run();
}

/** Per-visitor rate limit, keyed by x-shipsite-qa-visit when present, else sid, else IP. */
const recentVisits = new Map<string, number[]>();

function rateLimited(visitorKey: string, now: number): boolean {
  const key = visitorKey || "anonymous";
  const windowStart = now - RATE_WINDOW_MS;
  const hits = (recentVisits.get(key) ?? []).filter((t) => t > windowStart);
  if (hits.length >= RATE_MAX_PER_WINDOW) {
    recentVisits.set(key, hits);
    return true;
  }
  hits.push(now);
  recentVisits.set(key, hits);
  if (recentVisits.size > 5000) {
    for (const stale of recentVisits.keys()) {
      if (recentVisits.size <= 2500) break;
      recentVisits.delete(stale);
    }
  }
  return false;
}

async function pruneExpiredEvents(env: Env): Promise<void> {
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 3600 * 1000).toISOString();
  await env.DB.prepare("DELETE FROM shipsite_events WHERE occurred_at < ?").bind(cutoff).run();
}

function eventJson(data: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function eventError(status: number, code: string, message: string): Response {
  return eventJson({ ok: false, error: { code, message } }, status);
}

/** POST /api/_site/events — the measurement kit's endpoint. Answers, never 404. */
export async function handleSiteEventPost(
  request: Request,
  env: Env,
  ctx?: WorkerEventContext,
): Promise<Response> {
  let raw = "";
  try {
    raw = await request.text();
  } catch {
    return eventError(400, "invalid_input", "The event body could not be read.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return eventError(400, "invalid_input", "The event body must be a JSON object.");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return eventError(400, "invalid_input", "The event body must be a JSON object.");
  }
  const body = parsed as Record<string, unknown>;
  const name = typeof body.name === "string" ? body.name : "";
  if (!EVENT_NAME_RE.test(name)) {
    return eventError(400, "invalid_input", "The event name is not valid.");
  }
  if (WORKER_ONLY_EVENTS.has(name)) {
    // A payment the page reported is no payment: only the Worker's own
    // payment handlers write these four, with "evs_" ids.
    return eventError(400, "invalid_input", "This event is written by the site only.");
  }
  const path = typeof body.path === "string" ? body.path.slice(0, MAX_PATH_LENGTH) : "";
  if (
    body.props !== undefined &&
    (typeof body.props !== "object" || body.props === null || Array.isArray(body.props))
  ) {
    return eventError(400, "invalid_input", "The event props must be a JSON object.");
  }
  // sid stays empty in aggregate mode; only a real session-mode visit id is kept.
  const sid = typeof body.sid === "string" && SID_RE.test(body.sid) ? body.sid : "";

  const qaVisit = (request.headers.get("x-shipsite-qa-visit") || "").trim();
  const visitorKey = qaVisit || sid || request.headers.get("cf-connecting-ip") || "";
  if (rateLimited(visitorKey, Date.now())) {
    return eventError(429, "rate_limited", "Too many events in a short time. Try again later.");
  }

  try {
    await insertEvent(env, false, {
      name,
      path,
      props: sanitizeProps(body.props),
      sid,
      occurredAt: new Date().toISOString(),
    });
  } catch (err) {
    const detail = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    console.error("site event store failed", detail);
    return eventError(500, "internal_error", "The event could not be stored.");
  }

  // Opportunistic retention: delete rows older than 90 days.
  if (ctx && typeof ctx.waitUntil === "function" && Math.random() < 0.05) {
    ctx.waitUntil(pruneExpiredEvents(env).catch(() => undefined));
  }
  return eventJson({ ok: true, received: true });
}

/**
 * The one shared helper for the plan's key events the Worker writes itself
 * (the checkout route and the payment webhook): checkout_started, purchase,
 * refund, checkout_completed. Each call reports one actual occurrence with
 * an "evs_" + 16-hex id — never on page load, never speculatively.
 */
export async function recordWorkerEvent(
  env: Env,
  event: {
    name: WorkerOwnedEventName;
    path?: string;
    props?: Record<string, unknown> | null;
    sid?: string;
  },
): Promise<void> {
  await insertEvent(env, true, {
    name: event.name,
    path: typeof event.path === "string" ? event.path.slice(0, MAX_PATH_LENGTH) : "",
    props: sanitizeProps(event.props ?? null),
    sid: typeof event.sid === "string" && SID_RE.test(event.sid) ? event.sid : "",
    occurredAt: new Date().toISOString(),
  });
}

/**
 * page_view from a Worker handler, only when one actually happens there (the
 * browser kit reports page_view for every page view on its own).
 */
export async function recordPageView(
  env: Env,
  path: string,
  props?: Record<string, unknown> | null,
): Promise<void> {
  await insertEvent(env, false, {
    name: "page_view",
    path: typeof path === "string" ? path.slice(0, MAX_PATH_LENGTH) : "",
    props: sanitizeProps(props ?? null),
    sid: "",
    occurredAt: new Date().toISOString(),
  });
}

/**
 * Wraps the checkout route's 200 response: once the provider checkout was
 * actually created, write checkout_started {plan} with an "evs_" id. A probe
 * request (x-shipsite-probe: 1) adds probe: 1 to the props. Measurement
 * never breaks checkout.
 */
export async function reportCheckoutStartedFromResponse(
  request: Request,
  env: Env,
  ctx: WorkerEventContext | undefined,
  res: Response,
  path: string,
): Promise<Response> {
  try {
    const data = (await res.clone().json()) as { sku?: unknown };
    const sku = typeof data.sku === "string" ? data.sku.slice(0, 40) : "";
    if (sku) {
      const props: Record<string, string | number> = { plan: sku };
      if ((request.headers.get("x-shipsite-probe") || "").trim() === "1") props.probe = 1;
      const write = recordWorkerEvent(env, { name: "checkout_started", path, props });
      if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(write.catch(() => undefined));
      else await write.catch(() => undefined);
    }
  } catch {
    /* measurement must never break checkout */
  }
  return res;
}
