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
import { parseEmeraldSku } from "./payments/catalog";

const EVENT_NAME_RE = /^[a-z][a-z0-9_]{1,39}$/;
const SID_RE = /^[0-9a-f]{16}$/;
const ERROR_CODE_RE = /^[A-Za-z0-9_.:-]{1,40}$/;
const ORDER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const CHECKOUT_PROVIDER = "waffo_pancake";
/** Written only by the Worker's own payment/auth code; the page route refuses them. */
const WORKER_ONLY_EVENTS: ReadonlySet<string> = new Set([
  "purchase",
  "refund",
  "checkout_started",
  "checkout_failed",
  "checkout_completed",
  "login_success",
  "guest_budget_warn",
  "guest_budget_paused",
  "safety_check_failed", "safety_check_blocked", "safety_check_review", "safety_check_passed",
]);
const RETENTION_DAYS = 90;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_PER_WINDOW = 60;
const MAX_PATH_LENGTH = 512;
const MAX_PROPS_BYTES = 2048;

export type WorkerEventContext = { waitUntil(promise: Promise<unknown>): void };

export type WorkerOwnedEventName =
  | "checkout_started"
  | "checkout_failed"
  | "purchase"
  | "refund"
  | "checkout_completed"
  | "login_success"
  | "guest_budget_warn"
  | "guest_budget_paused"
  | "safety_check_failed" | "safety_check_blocked" | "safety_check_review" | "safety_check_passed";

function hexId(prefix: "evt_" | "evs_"): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return prefix + hex;
}

/**
 * Never stored: a raw URL, a query string, an email, or a visitor identifier
 * key. Short campaign labels (utm_source, utm_medium, utm_campaign,
 * utm_content), site_version_id and the site's own short reason codes pass.
 */
const DROP_PROPS_KEYS: ReadonlySet<string> = new Set(["sid", "attempt_id", "url", "referrer", "email"]);

function unsafeValue(value: string): boolean {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return true; // any scheme:// URL
  if (value.includes("?") || value.includes("&") || value.includes("=")) return true; // query string
  if (value.includes("@")) return true; // email or user@host
  return false;
}

/**
 * Keep only a few short scalar props (a format, a plan id, a duration, probe
 * and funnel tags). Drop nested values, anything long, URLs/query strings,
 * emails and identifier keys: never what the visitor typed or uploaded.
 */
function sanitizeProps(raw: unknown): string | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (Object.keys(out).length >= 16) break;
    if (DROP_PROPS_KEYS.has(key)) continue;
    if (!/^[A-Za-z0-9_.:-]{1,40}$/.test(key)) continue;
    if (typeof value === "string") {
      if (value.length > 120 || unsafeValue(value)) continue;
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
    // Only trusted Worker handlers may report authentication and payment events.
    return eventError(400, "invalid_input", "This event is written by the site only.");
  }
  // The stored path is the page only: never a raw URL or query string.
  const path = typeof body.path === "string" ? body.path.split(/[?#]/, 1)[0].slice(0, MAX_PATH_LENGTH) : "";
  if (
    body.props !== undefined &&
    (typeof body.props !== "object" || body.props === null || Array.isArray(body.props))
  ) {
    return eventError(400, "invalid_input", "The event props must be a JSON object.");
  }
  // sid stays empty in aggregate mode; only a real session-mode visit id is kept.
  const sid = typeof body.sid === "string" && SID_RE.test(body.sid) ? body.sid : "";

  const probeHeader = (request.headers.get("x-shipsite-probe") || "").trim() === "1";
  const qaVisit = (request.headers.get("x-shipsite-qa-visit") || "").trim();
  const visitorKey = qaVisit || sid || request.headers.get("cf-connecting-ip") || "";
  if (rateLimited(visitorKey, Date.now())) {
    return eventError(429, "rate_limited", "Too many events in a short time. Try again later.");
  }

  // A probe (x-shipsite-probe: 1 header or props.probe=1) is stored with
  // probe: 1 in its props so the reader never counts it as a visit.
  let propsRaw = body.props;
  if (typeof propsRaw === "object" && propsRaw !== null && !Array.isArray(propsRaw)) {
    const merged: Record<string, unknown> = { ...(propsRaw as Record<string, unknown>) };
    const claimed = merged.probe === 1 || merged.probe === true || merged.probe === "1";
    if (probeHeader || claimed) merged.probe = 1;
    else delete merged.probe;
    propsRaw = merged;
  }

  try {
    await insertEvent(env, false, {
      name,
      path,
      props: sanitizeProps(propsRaw),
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

function parseCheckoutErrorCode(data: unknown): string {
  if (!data || typeof data !== "object" || Array.isArray(data)) return "http_error";
  const obj = data as { error?: unknown; code?: unknown };
  const errObj =
    obj.error && typeof obj.error === "object" && !Array.isArray(obj.error)
      ? (obj.error as { code?: unknown })
      : null;
  const raw =
    typeof errObj?.code === "string"
      ? errObj.code
      : typeof obj.code === "string"
        ? obj.code
        : "";
  const trimmed = raw.trim().slice(0, 40);
  if (trimmed && ERROR_CODE_RE.test(trimmed)) return trimmed;
  return "http_error";
}

/**
 * Wraps the checkout route's 200 response: once the provider checkout was
 * actually created, write checkout_started {plan, plan_id, offer_id, order_id,
 * provider} with an "evs_" id. A probe request (x-shipsite-probe: 1) adds
 * probe: 1 to the props. Measurement never breaks checkout.
 */
export async function reportCheckoutStartedFromResponse(
  request: Request,
  env: Env,
  ctx: WorkerEventContext | undefined,
  res: Response,
  path: string,
): Promise<Response> {
  try {
    const data = (await res.clone().json()) as { sku?: unknown; order_id?: unknown; orderId?: unknown };
    const sku = typeof data.sku === "string" ? data.sku.slice(0, 40) : "";
    if (sku) {
      const props: Record<string, string | number> = {
        plan: sku,
        plan_id: sku,
        offer_id: sku,
        provider: CHECKOUT_PROVIDER,
      };
      const rawOrderId =
        typeof data.order_id === "string"
          ? data.order_id
          : typeof data.orderId === "string"
            ? data.orderId
            : "";
      const orderId = rawOrderId.trim();
      if (orderId && ORDER_ID_RE.test(orderId)) props.order_id = orderId;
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

/**
 * Wraps any non-200 response from POST /api/payments/checkout: writes a
 * worker-owned checkout_failed event with only safe short scalar props
 * (status, code, provider, optional known plan/plan_id, optional probe: 1).
 * Measurement never breaks or alters the checkout response.
 */
export async function reportCheckoutFailedFromResponse(
  request: Request,
  env: Env,
  ctx: WorkerEventContext | undefined,
  res: Response,
  path: string,
  requestClone?: Request,
): Promise<Response> {
  try {
    let resBody: unknown = null;
    try {
      resBody = await res.clone().json();
    } catch {
      resBody = null;
    }

    const props: Record<string, string | number> = {
      status: res.status,
      code: parseCheckoutErrorCode(resBody),
      provider: CHECKOUT_PROVIDER,
    };

    let sku: string | null = null;
    if (resBody && typeof resBody === "object" && !Array.isArray(resBody)) {
      const obj = resBody as { sku?: unknown; sku_code?: unknown };
      sku = parseEmeraldSku(obj.sku ?? obj.sku_code);
    }
    if (!sku) {
      let sourceReq: Request | undefined = requestClone;
      if (!sourceReq && !request.bodyUsed) {
        try {
          sourceReq = request.clone();
        } catch {
          sourceReq = undefined;
        }
      }
      if (sourceReq) {
        try {
          const reqBody = (await sourceReq.json()) as unknown;
          if (reqBody && typeof reqBody === "object" && !Array.isArray(reqBody)) {
            const obj = reqBody as { sku_code?: unknown; sku?: unknown };
            sku = parseEmeraldSku(obj.sku_code ?? obj.sku);
          }
        } catch {
          /* ignore unreadable or non-JSON request body */
        }
      }
    }
    if (sku) {
      props.plan = sku;
      props.plan_id = sku;
    }
    if ((request.headers.get("x-shipsite-probe") || "").trim() === "1") props.probe = 1;

    const write = recordWorkerEvent(env, { name: "checkout_failed", path, props });
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(write.catch(() => undefined));
    else await write.catch(() => undefined);
  } catch {
    /* measurement must never break checkout */
  } finally {
    if (requestClone && !requestClone.bodyUsed) {
      void requestClone.body?.cancel().catch(() => undefined);
    }
  }
  return res;
}
