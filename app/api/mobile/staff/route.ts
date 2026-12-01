import { requireSuperAdminBearer } from "@/lib/auth/bearer";
import { jsonError, jsonOk } from "@/lib/http";
import { parseStartJob } from "@/lib/mobile/staff";
import { loadStaff, startJob } from "@/lib/mobile/staff-server";
import { createRateLimiter } from "@/lib/rate-limit";

// /api/mobile/staff — the whole feed of the small staff iPhone app
// (mobile/GestaltungStaff), in one request so the app stays tiny.
//
// GET   the meetings of today and the six days after, the open engineering
//       jobs, and what is on our own shelf.   ?test=1 includes is_test rows.
// POST  { "job": "<uuid>" } starts a queued job (queued → in_progress), through
//       the same database function as the website's Start button.
//
// Counting the shelf is not here: the app posts to /api/mobile/stock, the same
// route the owner's app uses, so there is one way to change a count.
//
// Auth is the admin-only bearer check of every /api/mobile route: the app
// carries no secret, and a signed-in customer is refused with 403.
//
// Answers 200, 400 bad_request, 401 sign_in, 403 forbidden, 404 not_found,
// 409 bad_transition (the job is no longer queued), 413 payload_too_large,
// 415 unsupported_media_type, 429 rate_limited, 503 unavailable. Never cached.
// Rate limit: 60 reads and 30 writes per minute per admin, per server instance.

export const dynamic = "force-dynamic";
export const maxDuration = 20;

const readRate = createRateLimiter({ limit: 60, windowMs: 60_000 });
const writeRate = createRateLimiter({ limit: 30, windowMs: 60_000 });

const NO_STORE = { "cache-control": "no-store" } as const;
const MAX_BYTES = 1_000;

export async function GET(request: Request) {
  const auth = await requireSuperAdminBearer(request);
  if (!auth.ok) return auth.response;

  const limited = readRate.hit(auth.user.id);
  if (!limited.allowed) return jsonError("rate_limited", 429, { retryAfter: limited.retryAfterSec });

  const includeTest = new URL(request.url).searchParams.get("test") === "1";
  const res = await loadStaff({ includeTest });
  if (!res.ok) return jsonError("unavailable", 503);
  return jsonOk(res.data, { headers: NO_STORE });
}

export async function POST(request: Request) {
  const auth = await requireSuperAdminBearer(request);
  if (!auth.ok) return auth.response;

  const limited = writeRate.hit(auth.user.id);
  if (!limited.allowed) return jsonError("rate_limited", 429, { retryAfter: limited.retryAfterSec });

  const type = request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().includes("application/json")) return jsonError("unsupported_media_type", 415);

  const raw = await request.text();
  if (raw.length > MAX_BYTES) return jsonError("payload_too_large", 413);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return jsonError("bad_request", 400, { field: "json" });
  }

  const jobId = parseStartJob(body);
  if (!jobId) return jsonError("bad_request", 400, { field: "job" });

  const res = await startJob(jobId, auth.token);
  if (!res.ok) {
    const status = res.error === "not_found" ? 404 : res.error === "bad_transition" ? 409 : 503;
    return jsonError(res.error, status);
  }
  return jsonOk(res.data, { headers: NO_STORE });
}
