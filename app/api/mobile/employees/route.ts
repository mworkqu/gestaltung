import { requireSuperAdminBearer } from "@/lib/auth/bearer";
import { jsonError, jsonOk } from "@/lib/http";
import { loadEmployees } from "@/lib/mobile/employees-server";
import { uploadsBy } from "@/lib/mobile/employees";

// GET /api/mobile/employees — who works here and what each of them has sent in.
//
// The other way round from /api/mobile/arrivals, which is a feed of things.
// This is a list of PEOPLE: everyone with a staff role, whether or not they
// have ever sent anything, each with how many items they have photographed,
// when they started and last sent, and how each upload turned out —
//
//   matched    the Mac's AI found a product in the store it believes it is
//   no_match   the AI looked and found nothing like it (probably new stock)
//   waiting    the AI has not looked yet; it only runs when the site is quiet
//   no_photo   the note is here but the JPEG has gone to the USB drive
//
// `?by=<e-mail>` returns one person's uploads instead of the whole roster, for
// a screen that drills into them.
//
// An upload from an address with no account still appears, as its own row with
// role "none", and `hasUnknownSenders` says so. Dropping it would hide exactly
// the thing worth noticing.
//
// Auth is the admin-only bearer check of every /api/mobile route. This route
// READS: it creates nothing, changes nothing, and cannot touch a part, an
// order or an account. The photo itself is still served by
// /api/mobile/arrivals?photo=… — there is no second way to read the folder.
//
// Answers 200, 401 sign_in, 403 forbidden, 503 unavailable. Never cached.

// The arrivals folder is on a real disk: this cannot run on the edge runtime.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const NO_STORE = { "cache-control": "no-store" } as const;

export async function GET(request: Request) {
  const auth = await requireSuperAdminBearer(request);
  if (!auth.ok) return auth.response;

  const res = await loadEmployees(auth.user.id);
  if (!res.ok) return jsonError("unavailable", 503);

  const by = new URL(request.url).searchParams.get("by");
  if (by !== null) {
    const person = res.data.employees.find((e) => e.email === by.trim().toLowerCase()) ?? null;
    return jsonOk({ person, uploads: uploadsBy(res.data, by) }, { headers: NO_STORE });
  }

  return jsonOk(res.data, { headers: NO_STORE });
}
