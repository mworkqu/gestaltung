import { after } from "next/server";

import { requireSuperAdminBearer } from "@/lib/auth/bearer";
import { jsonError, jsonOk } from "@/lib/http";
import { ARRIVAL_PHOTO_MAX_BYTES, isJpeg, parseArrivalNote } from "@/lib/mobile/arrivals";
import { queueLooks } from "@/lib/mobile/arrivals-ai-server";
import { listArrivals, readArrivalPhoto, saveArrival } from "@/lib/mobile/arrivals-server";
import { createRateLimiter } from "@/lib/rate-limit";

// /api/mobile/arrivals — a photo of an item that has just come in, from the
// staff iPhone app (mobile/GestaltungStaff).
//
// POST  the JPEG as the raw body, and beside it
//       ?condition=new|good|used|damaged&qty=3&name=…&comment=…
//       It is written to a folder on the Mac that serves the site
//       (lib/mobile/arrivals-server.ts), with a note file and a line in
//       list.csv. NOTHING else happens: no part, no shelf count, nothing in
//       the shop. The phone keeps no copy. After the phone has its answer,
//       the Mac's own AI looks at the photo and writes what it thinks it is,
//       and which product in the store it matches, into the note file
//       (lib/mobile/arrivals-ai-server.ts) — a suggestion, nothing more.
// GET   the newest arrivals still in that folder, from every employee, so
//       the app can show what has landed and who sent it.
// GET   ?photo=<the `photo` of one of those> — that one JPEG, read back from
//       the folder for the app to show. 404 once the folder has gone to the
//       USB drive.
//
// Auth is the admin-only bearer check of every /api/mobile route.
//
// Answers 200, 400 bad_request, 401 sign_in, 403 forbidden, 404 not_found,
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

  const photo = new URL(request.url).searchParams.get("photo");
  if (photo !== null) {
    const bytes = await readArrivalPhoto(photo);
    if (!bytes) return jsonError("not_found", 404);
    return new Response(bytes, { headers: { "content-type": "image/jpeg", ...NO_STORE } });
  }

  const res = await listArrivals();
  if (!res.ok) return jsonError("unavailable", 503);
  // Any the AI has not looked at yet (it was off, or busy) get another turn.
  const unseen = res.data.filter((r) => !r.ai).map((r) => r.photo);
  if (unseen.length > 0) after(() => queueLooks(unseen.slice(0, 10)));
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
  const { photo: saved } = res.data;
  after(() => queueLooks([saved]));
  return jsonOk(res.data, { headers: NO_STORE });
}
