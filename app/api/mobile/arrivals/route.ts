import { requireSuperAdminBearer } from "@/lib/auth/bearer";
import { jsonError, jsonOk } from "@/lib/http";
import { ARRIVAL_PHOTO_MAX_BYTES, isJpeg, parseArrivalNote } from "@/lib/mobile/arrivals";
import { listArrivals, saveArrival } from "@/lib/mobile/arrivals-server";
import { createRateLimiter } from "@/lib/rate-limit";

// /api/mobile/arrivals — a photo of an item that has just come in, from the
// staff iPhone app (mobile/GestaltungStaff).
//
// POST  the JPEG as the raw body, and beside it
//       ?condition=new|good|used|damaged&qty=3&name=…&comment=…
//       It is written to a folder on the Mac that serves the site
//       (lib/mobile/arrivals-server.ts), with a note file and a line in
//       list.csv. NOTHING else happens: no part, no shelf count, nothing in
//       the shop. The phone keeps no copy.
// GET   the newest arrivals still in that folder, so the app can show an
//       employee that what they sent has landed.
//
// Auth is the admin-only bearer check of every /api/mobile route.
//
// Answers 200, 400 bad_request, 401 sign_in, 403 forbidden,
// 413 payload_too_large, 415 unsupported_media_type, 429 rate_limited,
// 503 unavailable (the folder could not be written). Never cached.
// Rate limit: 60 photos per minute per admin, per server instance.

// The folder is on a real disk: this cannot run on the edge runtime.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const rate = createRateLimiter({ limit: 60, windowMs: 60_000 });

const NO_STORE = { "cache-control": "no-store" } as const;

export async function GET(request: Request) {
  const auth = await requireSuperAdminBearer(request);
  if (!auth.ok) return auth.response;

  const res = await listArrivals();
  if (!res.ok) return jsonError("unavailable", 503);
  return jsonOk({ arrivals: res.data }, { headers: NO_STORE });
}

export async function POST(request: Request) {
  const auth = await requireSuperAdminBearer(request);
  if (!auth.ok) return auth.response;

  const limited = rate.hit(auth.user.id);
  if (!limited.allowed) return jsonError("rate_limited", 429, { retryAfter: limited.retryAfterSec });

  const type = (request.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (type !== "image/jpeg") return jsonError("unsupported_media_type", 415);

  const note = parseArrivalNote(new URL(request.url).searchParams);
  if (!note.ok) return jsonError("bad_request", 400, { field: note.error });

  // Refuse an oversized upload from its declared length, before reading it.
  if (Number(request.headers.get("content-length") ?? 0) > ARRIVAL_PHOTO_MAX_BYTES) return jsonError("payload_too_large", 413);
  const photo = new Uint8Array(await request.arrayBuffer());
  if (photo.byteLength > ARRIVAL_PHOTO_MAX_BYTES) return jsonError("payload_too_large", 413);
  if (!isJpeg(photo)) return jsonError("bad_request", 400, { field: "image" });

  const res = await saveArrival(photo, note.value, auth.user.email ?? auth.user.id, new Date());
  if (!res.ok) return jsonError("unavailable", 503);
  return jsonOk(res.data, { headers: NO_STORE });
}
