import { requireSuperAdminBearer } from "@/lib/auth/bearer";
import { jsonError, jsonOk } from "@/lib/http";
import { applyDraft, discardDraft } from "@/lib/mobile/intake-server";
import { createRateLimiter } from "@/lib/rate-limit";

// POST /api/mobile/intake/apply — turn one draft into a part on our shelf.
//
// Body: { "draft": "drafts/2026-11-30-7f3a.json", "qty": 12 }
//   or: { "draft": "drafts/2026-11-30-7f3a.json", "discard": true }
//
// The count is the owner's, never the draft's: Claude's suggestedQty is only
// what the packaging seemed to say, and the app offers it as a default.
//
// This creates nothing the apps could not already create. It is the add-item
// write with a description attached: the part row and the own-stock count both
// go through applyShelfUnits (docs/SOURCING_ORDER.md), running as the owner
// rather than as the service role, exactly like /api/mobile/stock. A draft is
// moved to done/ once it has been used, so the same photo cannot be added
// twice by accident.
//
// Answers 200, 400 bad_request, 401 sign_in, 403 forbidden, 404 not_found,
// 413 payload_too_large, 415 unsupported_media_type, 429 rate_limited,
// 503 unavailable. Never cached.
// Rate limit: 30 writes per minute per admin, per server instance.

export const dynamic = "force-dynamic";
export const maxDuration = 20;

const rate = createRateLimiter({ limit: 30, windowMs: 60_000 });

const NO_STORE = { "cache-control": "no-store" } as const;
const MAX_BYTES = 2_000;

export async function POST(request: Request) {
  const auth = await requireSuperAdminBearer(request);
  if (!auth.ok) return auth.response;

  const limited = rate.hit(auth.user.id);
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

  const b = (body ?? {}) as Record<string, unknown>;
  const draft = typeof b.draft === "string" ? b.draft.trim() : "";
  if (!draft) return jsonError("bad_request", 400, { field: "draft" });

  if (b.discard === true) {
    const gone = await discardDraft(draft);
    if (!gone.ok) return jsonError(gone.error === "not_found" ? "not_found" : "unavailable", gone.error === "not_found" ? 404 : 503);
    return jsonOk(gone.data, { headers: NO_STORE });
  }

  const res = await applyDraft(draft, b.qty, auth.token, new Date());
  if (!res.ok) {
    if (res.error === "not_found") return jsonError("not_found", 404);
    if (res.error === "qty" || res.error === "draft") return jsonError("bad_request", 400, { field: res.error });
    return jsonError("unavailable", 503);
  }
  return jsonOk(res.data, { headers: NO_STORE });
}
