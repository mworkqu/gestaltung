import { requireSuperAdminBearer } from "@/lib/auth/bearer";
import { jsonError, jsonOk } from "@/lib/http";
import { discardPhoto, loadIntake, savePhoto } from "@/lib/mobile/intake-server";
import { PHOTO_MAX_BYTES, PHOTO_TYPES, type PhotoType } from "@/lib/mobile/intake";
import { createRateLimiter } from "@/lib/rate-limit";

// /api/mobile/intake — the photo inbox for parts the owner has not catalogued yet.
//
// GET   everything waiting: the photos, the drafts Claude has written for
//       them, and a signed URL per photo so the apps can show a thumbnail.
// POST  one photo (the raw image as the body, content-type says which kind).
//       It is stored and NOTHING else happens: no part, no product, no shelf,
//       nothing in the shop. Turning it into a part is /api/mobile/intake/apply,
//       and that only runs after Claude has described it and the owner has
//       typed a count.
// DELETE a photo nobody has drafted yet (?path=inbox/…): a blurry shot.
//
// Auth is the same admin-only bearer check as every other /api/mobile route.
//
// Answers 200, 400 bad_request, 401 sign_in, 403 forbidden, 404 not_found,
// 413 payload_too_large, 415 unsupported_media_type, 429 rate_limited,
// 503 unavailable. Never cached.
// Rate limit: 60 photos per minute per admin, per server instance.

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const rate = createRateLimiter({ limit: 60, windowMs: 60_000 });

const NO_STORE = { "cache-control": "no-store" } as const;

export async function GET(request: Request) {
  const auth = await requireSuperAdminBearer(request);
  if (!auth.ok) return auth.response;

  const res = await loadIntake();
  if (!res.ok) return jsonError("unavailable", 503);
  return jsonOk(res.data, { headers: NO_STORE });
}

export async function POST(request: Request) {
  const auth = await requireSuperAdminBearer(request);
  if (!auth.ok) return auth.response;

  const limited = rate.hit(auth.user.id);
  if (!limited.allowed) return jsonError("rate_limited", 429, { retryAfter: limited.retryAfterSec });

  const type = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const photoType = PHOTO_TYPES.find((t) => t === type) as PhotoType | undefined;
  if (!photoType) return jsonError("unsupported_media_type", 415);

  const buf = new Uint8Array(await request.arrayBuffer());
  if (buf.byteLength > PHOTO_MAX_BYTES) return jsonError("payload_too_large", 413);
  if (buf.byteLength < 100) return jsonError("bad_request", 400, { field: "image" });

  // Who sent it, so the inbox can be arranged by person.
  const res = await savePhoto(buf, photoType, new Date(), auth.user.email ?? null);
  if (!res.ok) return jsonError("unavailable", 503);
  return jsonOk(res.data, { headers: NO_STORE });
}

export async function DELETE(request: Request) {
  const auth = await requireSuperAdminBearer(request);
  if (!auth.ok) return auth.response;

  const path = new URL(request.url).searchParams.get("path") ?? "";
  const res = await discardPhoto(path);
  if (!res.ok) return jsonError(res.error === "not_found" ? "not_found" : "unavailable", res.error === "not_found" ? 404 : 503);
  return jsonOk(res.data, { headers: NO_STORE });
}
