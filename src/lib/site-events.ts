/**
 * Site event helper: reports page_view and the plan's key events to the
 * site's own Worker route POST /api/_site/events (D1 table shipsite_events,
 * migrations/0009). Every event is sent at the moment it happens — a route
 * change, a generate submit, a job outcome, a produced export — never on
 * page load.
 *
 * Measurement mode: aggregate by default (every event is an anonymous
 * count; no sid, nothing kept in the browser). Only the site's consent
 * control can switch this tab to session mode by dispatching
 * CustomEvent("shipsite:analytics-consent", { detail: true }) on window
 * (detail: false withdraws). In session mode the visit id is 16 random hex
 * characters kept in sessionStorage with the time of the last event, made
 * anew in a new tab or after 30 minutes without an event; it is never a
 * cookie and never in localStorage.
 */

type SiteEventProps = Record<string, string | number | boolean>;

const ENDPOINT = "/api/_site/events";
const NAME_RE = /^[a-z][a-z0-9_]{1,39}$/;
const SID_KEY = "shipsite_sid";
const SID_AT_KEY = "shipsite_sid_at";
const SID_TTL_MS = 30 * 60 * 1000;
const EXCLUDED_KEY = "skingen.analytics_excluded";

function readStoredAnalyticsExcluded(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(EXCLUDED_KEY) === "1";
  } catch {
    return false;
  }
}

let sessionMode = false;
let sid = "";
let analyticsExcluded = readStoredAnalyticsExcluded();
let lastPageViewPath = "";
// Set once the first page_view of this document has decided the entrance
// flag, so later SPA navigations (same document, original referrer, nav type
// "navigate") can never be mistaken for a new visit.
let entranceDecided = false;
const reportedJobs = new Set<string>();

function randomHex16(): string {
  try {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return "";
  }
}

function freshSessionId(): string {
  const id = randomHex16();
  if (!id) return "";
  try {
    sessionStorage.setItem(SID_KEY, id);
    sessionStorage.setItem(SID_AT_KEY, String(Date.now()));
  } catch {
    /* storage blocked: stay aggregate */
  }
  return id;
}

function currentSessionId(): string {
  try {
    const id = sessionStorage.getItem(SID_KEY) || "";
    const at = Number(sessionStorage.getItem(SID_AT_KEY) || 0);
    if (!id || !at || Date.now() - at >= SID_TTL_MS) return freshSessionId();
    sessionStorage.setItem(SID_AT_KEY, String(Date.now()));
    return id;
  } catch {
    return "";
  }
}

function onConsent(event: Event): void {
  const detail = (event as CustomEvent).detail;
  if (detail === true) {
    sessionMode = true;
    sid = currentSessionId();
    return;
  }
  sessionMode = false;
  sid = "";
  try {
    sessionStorage.removeItem(SID_KEY);
    sessionStorage.removeItem(SID_AT_KEY);
  } catch {
    /* nothing stored */
  }
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("shipsite:analytics-consent", onConsent);
}

export function isAnalyticsExcluded(): boolean {
  return analyticsExcluded;
}

/** Update owner-account analytics opt-out from /api/session (boolean only, never email). */
export function setAnalyticsExcluded(excluded: boolean): void {
  analyticsExcluded = Boolean(excluded);
  try {
    if (typeof localStorage === "undefined") return;
    if (analyticsExcluded) localStorage.setItem(EXCLUDED_KEY, "1");
    else localStorage.removeItem(EXCLUDED_KEY);
  } catch {
    /* storage blocked: keep in-memory flag */
  }
}

function send(body: string): void {
  try {
    const blob = new Blob([body], { type: "application/json" });
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      if (navigator.sendBeacon(ENDPOINT, blob)) return;
    }
  } catch {
    /* fall through to keepalive fetch */
  }
  try {
    void fetch(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      credentials: "same-origin",
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* measurement must never break the page */
  }
}

function cleanPath(raw: string): string {
  return (raw || "/").split(/[?#]/, 1)[0] || "/";
}

/**
 * Report one event now. Fire-and-forget: never throws, never blocks the UI.
 * `path` defaults to the current location; pass the destination when firing
 * from a navigation handler before the router has moved.
 */
export function track(name: string, props: SiteEventProps = {}, path?: string): void {
  if (typeof window === "undefined" || analyticsExcluded || !NAME_RE.test(name)) return;
  send(
    JSON.stringify({
      name,
      path: cleanPath(path || window.location.pathname),
      props,
      sid: sessionMode ? sid : "",
    }),
  );
}

// Short campaign labels only; never a URL, query string or visitor id.
const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content"] as const;
const UTM_RE = /^[a-z0-9][a-z0-9_.-]{0,39}$/;

/**
 * page_view props: entrance:true only for the visit-opening landing — the
 * referrer is empty or another host and the page was not reloaded. Beside it
 * only the referrer hostname and short validated utm_* labels, and only on
 * that entrance. Reload, back/forward and internal navigation send
 * entrance:false; nothing is kept in the browser for it.
 */
function pageViewProps(): SiteEventProps {
  if (entranceDecided) return {};
  entranceDecided = true;
  const props: SiteEventProps = {};
  try {
    const nav = performance.getEntriesByType("navigation")[0] as { type?: string } | undefined;
    const reloaded = nav?.type === "reload";
    let external = false;
    try {
      if (document.referrer) {
        const ref = new URL(document.referrer);
        if (ref.hostname && ref.hostname !== window.location.hostname) {
          external = true;
          props.referrer = ref.hostname;
        }
      } else {
        external = true;
      }
    } catch {
      external = true;
    }
    if (external && !reloaded) props.entrance = true;
    if (external && !reloaded && typeof URLSearchParams === "function") {
      const params = new URLSearchParams(window.location.search);
      for (const key of UTM_KEYS) {
        const value = (params.get(key) || "").trim().toLowerCase();
        if (value && UTM_RE.test(value)) props[key] = value;
      }
    }
  } catch {
    /* measurement must never break the page */
  }
  return props;
}

/** page_view for initial page load and in-app route changes (deduplicated per path). */
export function trackPageView(destination?: string): void {
  const next = cleanPath(destination || (typeof window !== "undefined" ? window.location.pathname : ""));
  if (next === lastPageViewPath) return;
  lastPageViewPath = next;
  track("page_view", pageViewProps(), next);
}

/** Keep only the site's own short reason code; never error text or visitor input. */
export function reasonCode(value: unknown): string {
  if (typeof value === "string" && NAME_RE.test(value)) return value;
  return "other";
}

/**
 * task_complete / task_error for a generate job: once per job, at the moment
 * the outcome exists (submit response or a status poll). Accepts either the
 * API envelope ({ job }) or the job object itself.
 */
export function trackJobOutcome(result: unknown): void {
  if (!result || typeof result !== "object") return;
  const envelope = result as { job?: unknown };
  const job = (envelope.job && typeof envelope.job === "object" ? envelope.job : result) as {
    job_id?: unknown;
    job_status?: unknown;
    error_code?: unknown;
  };
  const jobId = typeof job.job_id === "string" ? job.job_id : "";
  if (!jobId) return;
  const status = job.job_status;
  if (status !== "succeeded" && status !== "failed") return;
  if (reportedJobs.has(jobId)) return;
  reportedJobs.add(jobId);
  if (reportedJobs.size > 500) reportedJobs.clear();
  if (status === "succeeded") track("task_complete");
  else track("task_error", { reason: reasonCode(job.error_code) });
}

// ---------------------------------------------------------------------------
// Emerald gem wallet UI events: the one-time sign-in grant toast and the
// "not enough gems" recharge prompt. Fire-and-forget window CustomEvents so
// any mounted surface (nav, editor, generator) can react without new props.
// ---------------------------------------------------------------------------

export const GEM_GRANT_EVENT = "skingen:gem-grant";
export const GEMS_SHORT_EVENT = "skingen:gem-short";

/** Announce the one-time sign-in Emerald grant: analytics + the grant toast. */
export function notifyGemGranted(amount: number): void {
  track("gem_grant", { amount });
  try {
    window.dispatchEvent(new CustomEvent(GEM_GRANT_EVENT, { detail: { amount } }));
  } catch {
    /* UI toast is best-effort */
  }
}

/** Announce an insufficient-gems block: analytics + the recharge prompt. */
export function notifyGemsShort(balance: number, cost: number): void {
  track("gems_short", { balance, cost });
  try {
    window.dispatchEvent(new CustomEvent(GEMS_SHORT_EVENT, { detail: { balance, cost } }));
  } catch {
    /* UI prompt is best-effort */
  }
}
