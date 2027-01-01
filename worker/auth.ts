import { recordWorkerEvent } from "./analytics-events";
import { isAnalyticsExcludedEmail } from "./preview-unlimited";
import { type AuthGrantResponse, type SubjectType } from "../contracts/types";
import {
  apiError,
  cookieValue,
  ensureSubject,
  ipHash,
  json,
  readGuest,
  withCookies,
  type SubjectCtx,
} from "./session";
import {
  cookieName,
  googleClientId,
  googleRedirectUri,
  GOOGLE_AUTH_SCOPES,
  type Env,
} from "./types";

import { DEFAULT_RETURN_TO, safeReturnTo } from "../shared/safe-return.ts";

export { DEFAULT_RETURN_TO, safeReturnTo };

const OAUTH_STATE_TTL_SECONDS = 10 * 60;
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

export function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function randomBase64Url(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

async function sha256Bytes(input: string): Promise<Uint8Array> {
  const data = new TextEncoder().encode(input);
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data));
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

export function emailHint(email: string | null | undefined): string | null {
  if (!email || !email.includes("@")) return null;
  const [local, domain] = email.split("@");
  if (!local || !domain) return null;
  const head = local.slice(0, 1);
  return `${head}***@${domain}`;
}


function nowIso(): string {
  return new Date().toISOString();
}

function isoFromSecondsAhead(seconds: number): string {
  return new Date(Date.now() + seconds * 1000).toISOString();
}

export function sessionCookie(env: Env, token: string, maxAge = SESSION_TTL_SECONDS): string {
  const name = cookieName(env, "session");
  return `${name}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

export function expireSessionCookie(env: Env): string {
  const name = cookieName(env, "session");
  return `${name}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

async function signSessionToken(secret: string, sessionId: string, exp: number): Promise<string> {
  const payload = `${sessionId}.${exp}`;
  const mac = await hmacSha256Hex(secret, payload);
  return `v1.${sessionId}.${exp}.${mac}`;
}

async function parseSessionToken(
  secret: string,
  token: string,
): Promise<{ sessionId: string; exp: number } | null> {
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return null;
  const sessionId = parts[1];
  const exp = Number(parts[2]);
  const mac = parts[3];
  if (!sessionId || !/^[a-zA-Z0-9_-]{8,80}$/.test(sessionId) || !Number.isFinite(exp) || !mac) {
    return null;
  }
  if (exp * 1000 <= Date.now()) return null;
  const expected = await hmacSha256Hex(secret, `${sessionId}.${exp}`);
  if (!timingSafeEqual(expected, mac)) return null;
  return { sessionId, exp };
}

export function authConfigured(env: Env): boolean {
  return Boolean(
    googleClientId(env) &&
      (env.GOOGLE_CLIENT_SECRET || "").trim() &&
      (env.SESSION_SECRET || "").trim(),
  );
}

export interface AuthUser {
  userId: string;
  displayName: string | null;
  emailHint: string | null;
  /** Full email from D1 users.email. Server-only; never put in session payloads. */
  email: string | null;
}

export async function readSignedInUser(env: Env, request: Request): Promise<AuthUser | null> {
  const secret = (env.SESSION_SECRET || "").trim();
  if (!secret) return null;
  const raw = cookieValue(request, cookieName(env, "session"));
  if (!raw) return null;
  const parsed = await parseSessionToken(secret, raw);
  if (!parsed) return null;

  const sessionRow = await env.DB.prepare(
    `SELECT s.user_id, s.expires_at, u.display_name, u.email
     FROM auth_sessions s
     JOIN users u ON u.user_id = s.user_id
     WHERE s.session_id = ?`,
  )
    .bind(parsed.sessionId)
    .first<{ user_id: string; expires_at: string; display_name: string | null; email: string | null }>();

  if (!sessionRow) return null;
  if (new Date(sessionRow.expires_at).getTime() <= Date.now()) {
    await env.DB.prepare(`DELETE FROM auth_sessions WHERE session_id = ?`).bind(parsed.sessionId).run();
    return null;
  }

  return {
    userId: sessionRow.user_id,
    displayName: sessionRow.display_name,
    emailHint: emailHint(sessionRow.email),
    email: sessionRow.email,
  };
}

export async function resolveSubject(env: Env, request: Request): Promise<SubjectCtx> {
  const user = await readSignedInUser(env, request);
  if (user) {
    return {
      subjectId: user.userId,
      subjectType: "user" as SubjectType,
      isNew: false,
      setCookie: null,
      displayName: user.displayName,
      emailHint: user.emailHint,
      email: user.email,
      authProvider: "google",
    };
  }
  return readGuest(env, request);
}

/** Credit once per account, including previously unclaimed wallets. */
export async function grantSignInGemOnce(
  env: Env,
  userId: string,
): Promise<{ granted: boolean; balance: number }> {
  const grant = await env.DB.prepare(
    `INSERT INTO emerald_wallets (user_id, balance, sign_in_grant_claimed, updated_at)
     VALUES (?, 1, 1, ?)
     ON CONFLICT(user_id) DO UPDATE SET balance = emerald_wallets.balance + 1,
       sign_in_grant_claimed = 1, updated_at = excluded.updated_at
     WHERE emerald_wallets.sign_in_grant_claimed = 0
     RETURNING balance`,
  ).bind(userId, nowIso()).first<{ balance: number }>();
  if (grant) return { granted: true, balance: grant.balance };
  const wallet = await env.DB.prepare("SELECT balance FROM emerald_wallets WHERE user_id = ?")
    .bind(userId).first<{ balance: number }>();
  return { granted: false, balance: wallet?.balance ?? 0 };
}

function loginRedirect(url: URL, error: string): Response {
  const loc = new URL("/login", url.origin);
  loc.searchParams.set("error", error);
  return new Response(null, { status: 303, headers: { location: loc.pathname + loc.search } });
}

export async function startGoogleAuth(request: Request, env: Env, url: URL): Promise<Response> {
  if (!authConfigured(env)) {
    return apiError(
      503,
      "auth_not_configured",
      "Optional Google sign-in is temporarily unavailable. You can generate, preview, edit, and download as a guest.",
    );
  }

  const state = randomBase64Url(32);
  const verifier = randomBase64Url(32);
  const challenge = bytesToBase64Url(await sha256Bytes(verifier));
  const returnTo = safeReturnTo(url.searchParams.get("next"));
  const now = nowIso();
  const expires = isoFromSecondsAhead(OAUTH_STATE_TTL_SECONDS);

  await env.DB.prepare(`DELETE FROM oauth_states WHERE expires_at <= ?`).bind(now).run();
  await env.DB.prepare(
    `INSERT INTO oauth_states (state, code_verifier, return_to, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(state, verifier, returnTo, now, expires)
    .run();

  const dest = new URL(GOOGLE_AUTH_URL);
  dest.searchParams.set("client_id", googleClientId(env));
  dest.searchParams.set("redirect_uri", googleRedirectUri(env));
  dest.searchParams.set("response_type", "code");
  dest.searchParams.set("scope", GOOGLE_AUTH_SCOPES);
  dest.searchParams.set("state", state);
  dest.searchParams.set("code_challenge", challenge);
  dest.searchParams.set("code_challenge_method", "S256");
  dest.searchParams.set("access_type", "online");

  return new Response(null, { status: 302, headers: { location: dest.toString() } });
}

export async function googleAuthCallback(request: Request, env: Env, url: URL): Promise<Response> {
  if (!authConfigured(env)) {
    return loginRedirect(url, "auth_not_configured");
  }

  const oauthError = url.searchParams.get("error");
  if (oauthError === "access_denied") return loginRedirect(url, "access_denied");
  if (oauthError) return loginRedirect(url, "auth_failed");

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) return loginRedirect(url, "invalid_state");

  const now = nowIso();
  const row = await env.DB.prepare(
    `SELECT code_verifier, return_to, expires_at FROM oauth_states WHERE state = ?`,
  )
    .bind(state)
    .first<{ code_verifier: string; return_to: string | null; expires_at: string }>();

  // One-time use: delete before exchange so a replay cannot reuse the state.
  await env.DB.prepare(`DELETE FROM oauth_states WHERE state = ?`).bind(state).run();

  if (!row || new Date(row.expires_at).getTime() <= Date.now()) {
    return loginRedirect(url, "invalid_state");
  }

  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: googleClientId(env),
      client_secret: (env.GOOGLE_CLIENT_SECRET || "").trim(),
      redirect_uri: googleRedirectUri(env),
      grant_type: "authorization_code",
      code_verifier: row.code_verifier,
    }),
  });

  if (!tokenRes.ok) {
    return loginRedirect(url, "auth_failed");
  }

  let accessToken = "";
  try {
    const payload = (await tokenRes.json()) as { access_token?: unknown };
    if (typeof payload.access_token === "string") accessToken = payload.access_token;
  } catch {
    return loginRedirect(url, "auth_failed");
  }
  if (!accessToken) return loginRedirect(url, "auth_failed");

  const infoRes = await fetch(GOOGLE_USERINFO_URL, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  // Drop the access token from memory after the userinfo call; do not log it.
  accessToken = "";
  if (!infoRes.ok) return loginRedirect(url, "auth_failed");

  let sub = "";
  let email: string | null = null;
  let name: string | null = null;
  try {
    const info = (await infoRes.json()) as Record<string, unknown>;
    if (typeof info.sub === "string" && info.sub.trim()) sub = info.sub.trim();
    if (typeof info.email === "string" && info.email.trim()) email = info.email.trim();
    if (typeof info.name === "string" && info.name.trim()) name = info.name.trim();
    else if (typeof info.given_name === "string" && info.given_name.trim()) name = info.given_name.trim();
  } catch {
    return loginRedirect(url, "auth_failed");
  }
  if (!sub) return loginRedirect(url, "auth_failed");

  let userId: string;
  const existing = await env.DB.prepare(`SELECT user_id FROM users WHERE google_sub = ?`)
    .bind(sub)
    .first<{ user_id: string }>();
  if (existing) {
    userId = existing.user_id;
    await env.DB.prepare(
      `UPDATE users SET email = ?, display_name = ?, updated_at = ? WHERE user_id = ?`,
    )
      .bind(email, name, now, userId)
      .run();
  } else {
    userId = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO users (user_id, google_sub, email, display_name, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
      .bind(userId, sub, email, name, now, now)
      .run();
  }

  const subject: SubjectCtx = {
    subjectId: userId,
    subjectType: "user",
    isNew: !existing,
    setCookie: null,
    displayName: name,
    emailHint: emailHint(email),
    email,
    authProvider: "google",
  };
  const ip = await ipHash(env, request);
  await ensureSubject(env, subject, ip, now);

  const sessionId = randomBase64Url(18);
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  await env.DB.prepare(
    `INSERT INTO auth_sessions (session_id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`,
  )
    .bind(sessionId, userId, now, isoFromSecondsAhead(SESSION_TTL_SECONDS))
    .run();

  const token = await signSessionToken((env.SESSION_SECRET || "").trim(), sessionId, exp);

  // One-time welcome gem (exactly once per user id). A failed grant must not
  // block sign-in; the next login retries the still-unclaimed grant.
  let gemGrant: { granted: boolean; balance: number } = { granted: false, balance: 0 };
  try {
    gemGrant = await grantSignInGemOnce(env, userId);
  } catch (err) {
    const detail = err instanceof Error ? `${err.name}: ${err.message}` : "error";
    console.error("sign-in gem grant failed", detail);
  }

  // JSON sign-in outcome for API clients (contract: grantedGem + gem_balance).
  // Browser callbacks keep the 303 redirect below.
  const wantsJson = (request.headers.get("accept") || "").includes("application/json");
  if (wantsJson) {
    const body: AuthGrantResponse = {
      ok: true,
      signed_in: true,
      grantedGem: gemGrant.granted,
      gem_balance: gemGrant.balance,
    };
    return withCookies(json(body), sessionCookie(env, token));
  }

  if (!isAnalyticsExcludedEmail(env, email)) {
    await recordWorkerEvent(env, { name: "login_success", path: "/api/auth/google/callback" }).catch(() => undefined);
  }
  const target = new URL(safeReturnTo(row.return_to), url.origin);
  // If the guest clicked AI Refine before signing in, transfer that just-generated
  // skin from their HttpOnly guest cookie to the signed-in account so the page can
  // immediately restore the skin and start refining with zero extra clicks.
  const refineJob = target.searchParams.get("refineJob")?.trim() || "";
  const guestId = cookieValue(request, cookieName(env, "guest"));
  if (refineJob && guestId && guestId !== userId && /^[a-zA-Z0-9_-]{8,80}$/.test(guestId)) {
    try {
      await env.DB.prepare(
        `UPDATE jobs
            SET subject_id = ?, updated_at = ?
          WHERE job_id = ? AND subject_id = ? AND job_type = 'generate'
            AND job_status = 'succeeded' AND (expires_at IS NULL OR expires_at > ?)`,
      )
        .bind(userId, now, refineJob, guestId, now)
        .run();
    } catch (err) {
      const detail = err instanceof Error ? `${err.name}: ${err.message}` : "error";
      console.error("refine job transfer failed", detail);
    }
  }
  if (gemGrant.granted) target.searchParams.set("welcomeGem", "1");
  const dest = target.pathname + target.search + target.hash;
  const res = new Response(null, { status: 303, headers: { location: dest } });
  return withCookies(res, sessionCookie(env, token));
}

export async function logout(request: Request, env: Env): Promise<Response> {
  const secret = (env.SESSION_SECRET || "").trim();
  const raw = cookieValue(request, cookieName(env, "session"));
  if (secret && raw) {
    const parsed = await parseSessionToken(secret, raw);
    if (parsed) {
      await env.DB.prepare(`DELETE FROM auth_sessions WHERE session_id = ?`).bind(parsed.sessionId).run();
    }
  }
  const wantsJson = (request.headers.get("accept") || "").includes("application/json") || request.method === "POST";
  if (request.method === "GET" && !wantsJson) {
    const res = new Response(null, { status: 303, headers: { location: "/" } });
    return withCookies(res, expireSessionCookie(env));
  }
  const res = new Response(JSON.stringify({ ok: true, signed_out: true }), {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
  return withCookies(res, expireSessionCookie(env));
}
