// The cloud CAD worker (Cloud Run, CadQuery) — server-only. NEVER import this
// from a "use client" file: it handles Google credentials.
//
//   POST {GCP_CAD_URL}/build  {code, units:"mm", checks:{min_wall_mm, must_contain_box}}
//     → {ok, step_b64, stl_b64, preview_svg, bbox, volume_mm3, checks, log, error?}
//   GET  {GCP_CAD_URL}/health
//
// The service is IAM-protected: every request carries a Google ID token whose
// audience is the service URL. Two ways to mint it (cloudAuthMode):
//   keyless (preferred) — GCP_WIF_PROVIDER + GCP_CAD_SA_EMAIL: the Vercel OIDC
//     token is exchanged at Google STS (Workload Identity Federation) for a
//     federated access token, which asks IAM Credentials for an ID token of the
//     service account. No key file exists (the Google org blocks SA keys).
//   key (legacy) — GCP_CAD_SA_KEY (raw JSON or base64 of it) via
//     google-auth-library.
// The ID token is cached per server instance until 5 min before it expires.
// Keys and tokens are never logged; error messages carry the HTTP status and
// Google's error code only.
//
// Part B (docs/WORKER.md): with the worker switch on and the Mac healthy,
// /build goes to the Mac Mini first (POST {WORKER_URL}/cad/build, Bearer
// WORKER_SECRET; lib/worker/proxy.ts) and Cloud Run is used only when the Mac
// did not take the call. Once the Mac took it, a timeout is "down" with no
// Cloud Run call (no build runs on both).
//
// "Down" = the worker could not be reached, timed out (60 s), refused us
// (401/403/5xx), we could not get a token, or it answered something that is
// not the contract. A build that RAN and failed (ok:false, a check failed) is
// a result, not "down".

import { GoogleAuth } from "google-auth-library";
import { z } from "zod";

import type { Engine, RouteAttempt, WorkerRouter } from "@/lib/worker/proxy";

import type { Box3, CadCheck } from "./engine";

if (typeof window !== "undefined") throw new Error("lib/cad/cloud.ts is server-only");

export const CLOUD_BUILD_TIMEOUT_MS = 60_000;
export const GOOGLE_CALL_TIMEOUT_MS = 10_000;
/** The /health pre-flight budget: off Vercel an absent service must fall back in ≤ 5 s. */
export const CLOUD_REACHABILITY_TIMEOUT_MS = 5_000;
const TOKEN_EARLY_MS = 5 * 60_000;

export const STS_URL = "https://sts.googleapis.com/v1/token";
export const iamIdTokenUrl = (email: string) =>
  `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(email)}:generateIdToken`;

/** The service URL without a trailing slash (= the token audience), or null when not configured. */
export function cloudUrl(): string | null {
  const raw = process.env.GCP_CAD_URL?.trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return null;
    return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

export type CloudAuthMode = "keyless" | "key";

/** keyless (WIF provider + SA email) wins over a key; null = no credentials configured. */
export function cloudAuthMode(): CloudAuthMode | null {
  if (process.env.GCP_WIF_PROVIDER?.trim() && process.env.GCP_CAD_SA_EMAIL?.trim()) return "keyless";
  if (process.env.GCP_CAD_SA_KEY?.trim()) return "key";
  return null;
}

export function cloudConfigured(): boolean {
  return !!cloudUrl() && !!cloudAuthMode();
}

/** The key as an object: raw JSON, or base64 of it (easier to paste into Vercel). */
function credentials(): Record<string, unknown> {
  const raw = process.env.GCP_CAD_SA_KEY?.trim() ?? "";
  const text = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    // Never echo the value.
    throw new Error("GCP_CAD_SA_KEY is not valid service-account JSON");
  }
}

type TokenSource = { fetchIdToken: (audience: string) => Promise<string> };
const sources = new Map<string, Promise<TokenSource>>();
const cachedTokens = new Map<string, { token: string; expires: number }>();

/** Test hook: forget the cached client and token. */
export function resetCloudAuth() {
  sources.clear();
  cachedTokens.clear();
}

function tokenExpiry(token: string): number {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { exp?: number };
    if (typeof payload.exp === "number") return payload.exp * 1000;
  } catch {
    /* opaque token: fall through */
  }
  return Date.now() + 30 * 60_000;
}

type RequestContext = { get?: () => { headers?: Record<string, unknown> } | undefined };

/**
 * The Vercel OIDC token: the current request's header through Vercel's request
 * context (what @vercel/functions getVercelOidcToken reads), else the env var
 * (set at build time, and by `vercel env pull` for local runs). A value from the
 * caller is never accepted: it would become the STS subject token (AI-04).
 */
export function vercelOidcToken(): string | null {
  try {
    const ctx = (globalThis as unknown as Record<symbol, RequestContext | undefined>)[
      Symbol.for("@vercel/request-context")
    ]?.get?.();
    const header = ctx?.headers?.["x-vercel-oidc-token"];
    if (typeof header === "string" && header.trim()) return header.trim();
  } catch {
    /* no request context (local / tests) */
  }
  return process.env.VERCEL_OIDC_TOKEN?.trim() || null;
}

/** Google's error code from a failed answer, never the body itself. */
async function googleError(step: string, res: Response): Promise<Error> {
  const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
  const err = body?.error;
  const code =
    typeof err === "string"
      ? err
      : err && typeof err === "object" && "status" in err
        ? String((err as { status: unknown }).status)
        : "";
  return new Error(`google auth: ${step} HTTP ${res.status}${code ? ` ${code.slice(0, 60)}` : ""}`);
}

async function googlePost(
  doFetch: typeof fetch,
  step: string,
  url: string,
  body: unknown,
  headers: Record<string, string> = {}
): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await doFetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(GOOGLE_CALL_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new Error(`google auth: ${step} ${timedOut ? "timed out" : "unreachable"}`);
  }
  if (!res.ok) throw await googleError(step, res);
  return ((await res.json().catch(() => null)) ?? {}) as Record<string, unknown>;
}

type AuthOpts = { fetchImpl?: typeof fetch };

/** Keyless: Vercel OIDC → STS federated access token → IAM Credentials generateIdToken. */
async function keylessIdToken(audience: string, opts: AuthOpts): Promise<string> {
  const doFetch = opts.fetchImpl ?? fetch;
  const provider = (process.env.GCP_WIF_PROVIDER ?? "").trim().replace(/^\/\/iam\.googleapis\.com\//, "");
  const email = (process.env.GCP_CAD_SA_EMAIL ?? "").trim();
  const subject = vercelOidcToken();
  if (!subject) throw new Error("google auth: no Vercel OIDC token");
  const sts = await googlePost(doFetch, "sts", STS_URL, {
    grantType: "urn:ietf:params:oauth:grant-type:token-exchange",
    audience: `//iam.googleapis.com/${provider}`,
    scope: "https://www.googleapis.com/auth/cloud-platform",
    requestedTokenType: "urn:ietf:params:oauth:token-type:access_token",
    subjectToken: subject,
    subjectTokenType: "urn:ietf:params:oauth:token-type:jwt",
  });
  const access = typeof sts.access_token === "string" ? sts.access_token : "";
  if (!access) throw new Error("google auth: sts answered without an access token");
  const id = await googlePost(
    doFetch,
    "generateIdToken",
    iamIdTokenUrl(email),
    { audience, includeEmail: true },
    { authorization: `Bearer ${access}` }
  );
  const token = typeof id.token === "string" ? id.token : "";
  if (!token) throw new Error("google auth: generateIdToken answered without a token");
  return token;
}

/** Legacy: the service-account key via google-auth-library. */
async function keyIdToken(audience: string): Promise<string> {
  let client = sources.get(audience);
  if (!client) {
    const auth = new GoogleAuth({ credentials: credentials() });
    const created = auth.getIdTokenClient(audience).then((c) => c.idTokenProvider as TokenSource);
    client = created;
    sources.set(audience, created);
    created.catch(() => {
      if (sources.get(audience) === created) sources.delete(audience);
    });
  }
  return (await client).fetchIdToken(audience);
}

/** A Google ID token for the worker (audience = the service URL). Throws when none can be had. */
export async function idToken(audience: string, opts: AuthOpts = {}): Promise<string> {
  const mode = cloudAuthMode();
  if (!mode) throw new Error("google auth: not configured");
  const key = `${mode}|${audience}`;
  const hit = cachedTokens.get(key);
  if (hit && hit.expires - TOKEN_EARLY_MS > Date.now()) return hit.token;
  const token = mode === "keyless" ? await keylessIdToken(audience, opts) : await keyIdToken(audience);
  cachedTokens.set(key, { token, expires: tokenExpiry(token) });
  return token;
}

/** An ID token for any audience (e.g. the CAD Champions grader); null when no Google credentials are configured. Throws on a token failure. */
export async function googleIdTokenFor(audience: string): Promise<string | null> {
  if (!cloudAuthMode()) return null;
  return idToken(audience);
}

const Num = z.number().finite();
const BuildResponse = z.object({
  ok: z.boolean(),
  step_b64: z.string().nullish(),
  stl_b64: z.string().nullish(),
  preview_svg: z.string().nullish(),
  bbox: z.object({ x: Num, y: Num, z: Num }).nullish(),
  volume_mm3: Num.nullish(),
  checks: z
    .array(z.object({ name: z.string(), pass: z.boolean(), detail: z.string().nullish() }))
    .nullish(),
  log: z.string().nullish(),
  error: z.string().nullish(),
});

export type BuildRequest = { code: string; minWallMm: number; mustContainBox: Box3 | null };

export type BuildResult = {
  ok: boolean;
  stepB64: string | null;
  stlB64: string | null;
  previewSvg: string | null;
  bbox: Box3 | null;
  volumeMm3: number | null;
  checks: CadCheck[];
  log: string;
  error: string | null;
};

/** engine: which machine ran (or was asked to run) the build — "mac" (worker proxy) or "cloud-run". */
export type BuildOutcome =
  | { kind: "result"; result: BuildResult; engine?: Engine }
  | {
      kind: "down";
      reason: "not_configured" | "timeout" | "unreachable" | "refused" | "bad_response";
      detail: string;
      engine?: Engine;
    };

/** A delivered model needs every file and a size; anything else counts as a failed build. */
export function usable(r: BuildResult): boolean {
  // On a failed build the worker sends a zero bbox: that is no model either.
  const sized = !!r.bbox && r.bbox.x > 0 && r.bbox.y > 0 && r.bbox.z > 0;
  return r.ok && !!r.stepB64 && !!r.stlB64 && !!r.previewSvg && sized;
}

/** Built AND every check passed (min_wall, must_contain_box … can fail while ok stays true). */
export function passes(r: BuildResult): boolean {
  return usable(r) && r.checks.every((c) => c.pass);
}

/**
 * Authorization carries the Google ID token (Cloud Run IAM). The worker's own
 * optional shared secret (env CAD_WORKER_TOKEN on both sides) goes in
 * X-Cad-Worker-Token, never in Authorization.
 */
export function workerHeaders(idTokenValue: string): Record<string, string> {
  const headers: Record<string, string> = { "content-type": "application/json", authorization: `Bearer ${idTokenValue}` };
  const shared = process.env.CAD_WORKER_TOKEN?.trim();
  if (shared) headers["x-cad-worker-token"] = shared;
  return headers;
}

export type BuildOpts = {
  timeoutMs?: number;
  /** Used for the worker AND the keyless Google calls (tests route by URL). */
  fetchImpl?: typeof fetch;
  /** Part B: the Mac Mini worker router (default: lib/worker/proxy-server.ts). */
  worker?: WorkerRouter;
};

/** The default router, loaded only when a build runs (it reads the worker switch). */
const defaultWorker: WorkerRouter = async (target, body, timeoutMs) =>
  (await import("@/lib/worker/proxy-server")).routeViaWorker(target, body, timeoutMs);

/** The pre-flight budget: CAD_CLOUD_HEALTH_TIMEOUT_MS when it is a positive number, else 5 s. */
export function reachabilityTimeoutMs(): number {
  const raw = Number(process.env.CAD_CLOUD_HEALTH_TIMEOUT_MS?.trim());
  return Number.isFinite(raw) && raw > 0 ? raw : CLOUD_REACHABILITY_TIMEOUT_MS;
}

/**
 * GET {url}/health before any token work: off Vercel the keyless token calls
 * alone can burn 10 s each and the build another 60 s, while a service that is
 * not there should hand the request to the browser engine within 5 s. Returns
 * the "down" outcome when the service could not be reached, null when it could.
 * 401/403 means a host answered and only the token is missing: that is reachable
 * (Cloud Run IAM rejects an unauthenticated /health), so the build goes ahead.
 */
async function reachabilityOutcome(url: string, doFetch: typeof fetch, timeoutMs: number): Promise<BuildOutcome | null> {
  const down = (detail: string): BuildOutcome => ({ kind: "down", reason: "unreachable", detail, engine: "cloud-run" });
  let res: Response;
  try {
    res = await doFetch(`${url}/health`, { method: "GET", signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return down(timedOut ? `health: no answer within ${timeoutMs} ms` : "health: unreachable");
  }
  if (res.ok || res.status === 401 || res.status === 403) return null;
  return down(`health: HTTP ${res.status}`);
}

/** The /build request body (same for Cloud Run and the worker proxy). */
export function buildBody(req: BuildRequest) {
  return {
    code: req.code,
    units: "mm",
    checks: { min_wall_mm: req.minWallMm, must_contain_box: req.mustContainBox },
  };
}

/** A /build answer (status + JSON) as an outcome; the same contract on both engines. */
export function buildOutcomeFrom(status: number, body: unknown, engine: Engine): BuildOutcome {
  const parsed = BuildResponse.safeParse(body);
  if (!parsed.success) {
    if (status === 401 || status === 403 || status >= 500)
      return { kind: "down", reason: "refused", detail: `HTTP ${status}`, engine };
    return { kind: "down", reason: "bad_response", detail: `HTTP ${status}: not the build contract`, engine };
  }
  const d = parsed.data;
  return {
    kind: "result",
    engine,
    result: {
      ok: d.ok,
      stepB64: d.step_b64 ?? null,
      stlB64: d.stl_b64 ?? null,
      previewSvg: d.preview_svg ?? null,
      bbox: d.bbox ?? null,
      volumeMm3: d.volume_mm3 ?? null,
      checks: (d.checks ?? []).map((c) => ({ name: c.name, pass: c.pass, detail: c.detail ?? "" })),
      log: (d.log ?? "").slice(-20_000),
      error: d.error ?? null,
    },
  };
}

/**
 * The Mac's answer. A timeout or a lost answer after the worker took the call
 * is "down" WITHOUT a Cloud Run call: the build may still be running on the
 * Mac. The existing retry / browser fallback then decides, and nothing is
 * charged on a "down" (cad_deliver only runs on a delivered result).
 */
function fromWorker(outcome: Extract<RouteAttempt, { engine: "mac" }>["outcome"], timeoutMs: number): BuildOutcome {
  if (outcome.kind === "answered") return buildOutcomeFrom(outcome.status, outcome.raw, "mac");
  if (outcome.kind === "timeout")
    return { kind: "down", reason: "timeout", detail: `mac: no answer within ${Math.round(timeoutMs / 1000)} s`, engine: "mac" };
  return { kind: "down", reason: "unreachable", detail: `mac: ${outcome.reason}`, engine: "mac" };
}

/** One call to /build. Never throws. */
export async function buildOnce(req: BuildRequest, opts: BuildOpts = {}): Promise<BuildOutcome> {
  const url = cloudUrl();
  if (!url || !cloudAuthMode())
    return {
      kind: "down",
      reason: "not_configured",
      detail: "GCP_CAD_URL and GCP_WIF_PROVIDER + GCP_CAD_SA_EMAIL (or GCP_CAD_SA_KEY) missing",
    };
  const timeoutMs = opts.timeoutMs ?? CLOUD_BUILD_TIMEOUT_MS;
  // Part B: the Mac Mini first; Cloud Run only when the Mac did not take the call.
  const attempt = await (opts.worker ?? defaultWorker)("cad-build", buildBody(req), timeoutMs).catch(
    (): RouteAttempt => ({ engine: "cloud-run", why: "off" })
  );
  if (attempt.engine === "mac") return fromWorker(attempt.outcome, timeoutMs);

  const doFetch = opts.fetchImpl ?? fetch;
  // Pre-flight, inside the 5 s budget (or the caller's shorter one): an absent
  // service becomes "down" here instead of after the token calls and the build.
  const unreachable = await reachabilityOutcome(url, doFetch, Math.min(reachabilityTimeoutMs(), timeoutMs));
  if (unreachable) return unreachable;
  // Keyless off Vercel: no OIDC token means no token is possible — fail without
  // a Google call (which would otherwise cost up to GOOGLE_CALL_TIMEOUT_MS).
  if (cloudAuthMode() === "keyless" && !vercelOidcToken())
    return { kind: "down", reason: "unreachable", detail: "google auth: no Vercel OIDC token", engine: "cloud-run" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const token = await idToken(url, { fetchImpl: opts.fetchImpl });
    const res = await doFetch(`${url}/build`, {
      method: "POST",
      headers: workerHeaders(token),
      body: JSON.stringify(buildBody(req)),
      signal: controller.signal,
      cache: "no-store",
    });
    const body = await res.json().catch(() => null);
    return buildOutcomeFrom(res.status, body, "cloud-run");
  } catch (e) {
    if (controller.signal.aborted)
      return { kind: "down", reason: "timeout", detail: `no answer within ${Math.round(timeoutMs / 1000)} s`, engine: "cloud-run" };
    // A token failure counts as "worker unavailable" too (retry, then the browser
    // path). The message of a fetch / auth error never contains a key or a token.
    return {
      kind: "down",
      reason: "unreachable",
      detail: e instanceof Error ? e.message.slice(0, 200) : "request failed",
      engine: "cloud-run",
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * /build with one retry when the worker is down; "down" only after two misses in
 * a row. A miss that already spent its whole budget is NOT retried: not_configured
 * cannot change, and "unreachable" / "timeout" would only double the wait the
 * browser fallback is waiting on (the 5 s pre-flight budget must stay 5 s).
 */
const NO_RETRY: ReadonlySet<Extract<BuildOutcome, { kind: "down" }>["reason"]> = new Set([
  "not_configured",
  "unreachable",
  "timeout",
]);

export async function buildWithRetry(req: BuildRequest, opts: BuildOpts = {}): Promise<BuildOutcome> {
  const first = await buildOnce(req, opts);
  if (first.kind === "result" || NO_RETRY.has(first.reason)) return first;
  return buildOnce(req, opts);
}

/** The messages a repair prompt is fed: the worker's error and every failed check. */
export function repairMessages(r: BuildResult): string {
  const lines: string[] = [];
  if (!r.ok) lines.push(`Build failed: ${r.error || "no solid was produced"}`);
  else if (!usable(r)) lines.push("The build returned no STEP/STL/preview: the final shape in `result` must be one non-empty solid.");
  for (const c of r.checks) if (!c.pass) lines.push(`Check "${c.name}" failed: ${c.detail || "no detail"}`);
  const tail = r.log.trim().slice(-2000);
  if (tail && !r.ok) lines.push(`Worker log (end):\n${tail}`);
  return lines.join("\n");
}

export type CloudStep =
  | { action: "deliver"; which: "first" | "second" }
  | { action: "repair" }
  | { action: "fallback" }
  | { action: "fail" };

const clean = (o: BuildOutcome | undefined): o is { kind: "result"; result: BuildResult } =>
  o?.kind === "result" && passes(o.result);

/**
 * What to do after the first build (and, after the repair, the second). Only a
 * model that built AND passed every check is delivered (and so charged):
 *   first down                       → fallback to the browser path
 *   first clean                      → deliver it
 *   failed build OR any failed check → ONE repair (fed the error + check details)
 *   repair clean                     → deliver the repair
 *   repair down                      → fallback to the browser path
 *   repair still failing             → fail: nothing delivered, nothing charged
 * (ok stays true when only min_wall / must_contain_box fail, so the checks are
 * read on their own.)
 */
export function nextCloudStep(first: BuildOutcome, second?: BuildOutcome): CloudStep {
  if (first.kind === "down") return { action: "fallback" };
  if (!second) return clean(first) ? { action: "deliver", which: "first" } : { action: "repair" };
  if (clean(second)) return { action: "deliver", which: "second" };
  return second.kind === "down" ? { action: "fallback" } : { action: "fail" };
}

/** The error code a client sees when the repair still fails: the checks, or the build itself. */
export function cloudFailureCode(last: BuildOutcome): "checks" | "render" {
  return last.kind === "result" && usable(last.result) && !passes(last.result) ? "checks" : "render";
}
