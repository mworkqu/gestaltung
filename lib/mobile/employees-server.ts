// The reads behind /api/mobile/employees.
//
// Three sources, one answer: the staff rows of `profiles`, the sign-in address
// behind each one (only the service key may read auth.users), and the arrivals
// folder on this Mac. Everything that decides a number is in
// lib/mobile/employees.ts, so the counts are tested without a database or a
// disk.
//
// This reads. It creates nothing, changes nothing, and cannot touch a part, an
// order or an account.

import { readdir } from "node:fs/promises";
import { join } from "node:path";

import { isArrivalBase, type ArrivalRecord } from "./arrivals";
import { arrivalsDir, listArrivals } from "./arrivals-server";
import { buildEmployees, STAFF_ROLES, type EmployeesView, type StaffIdentityInput, type StaffProfileInput } from "./employees";
import { createServiceClient } from "@/lib/supabase/service";
import type { MobileResult } from "./business-server";

/**
 * How far back the log goes. The folder holds one note per item and the owner
 * moves it to a USB drive when it grows, so this is a generous ceiling rather
 * than a window: 2000 notes is far more than it ever holds in practice.
 */
const LOG_CAP = 2000;

/** Which photos are still on the disk, so a missing one is reported honestly. */
async function photosOnDisk(dir: string = arrivalsDir()): Promise<Set<string>> {
  try {
    const names = await readdir(dir);
    return new Set(names.filter((n) => n.endsWith(".jpg") && isArrivalBase(n.slice(0, -4))));
  } catch {
    // The folder has gone, or has never existed: no photo is present.
    return new Set();
  }
}

export async function loadEmployees(viewerId: string | null): Promise<MobileResult<EmployeesView>> {
  const db = createServiceClient();
  if (!db) return { ok: false, error: "unavailable" };

  const [profileRows, arrivals, present] = await Promise.all([
    db.from("profiles").select("id,full_name,role,created_at").in("role", [...STAFF_ROLES]).limit(200),
    listArrivals(LOG_CAP),
    photosOnDisk(),
  ]);

  // Without the roster there is no screen; without the folder there is simply
  // nothing to show yet, which is not an error.
  if (profileRows.error) return { ok: false, error: "unavailable" };
  const profiles = (profileRows.data ?? []) as unknown as StaffProfileInput[];

  // The sign-in address is not on the profile. There are a handful of staff,
  // so one lookup each is cheap; a failed one leaves the person listed without
  // an e-mail rather than dropping them.
  const identities: StaffIdentityInput[] = await Promise.all(
    profiles.map(async (p) => {
      try {
        const { data } = await db.auth.admin.getUserById(p.id);
        return { id: p.id, email: data?.user?.email ?? null, lastSignInAt: data?.user?.last_sign_in_at ?? null };
      } catch {
        return { id: p.id, email: null, lastSignInAt: null };
      }
    }),
  );

  const records: ArrivalRecord[] = arrivals.ok ? arrivals.data : [];
  return {
    ok: true,
    data: buildEmployees({
      profiles,
      identities,
      arrivals: records.map((record) => ({ record, photoPresent: present.has(record.photo) })),
      viewerId,
    }),
  };
}

/** Where a photo lives, for the apps to build a URL. */
export function arrivalPhotoPath(photo: string): string | null {
  return isArrivalBase(photo.replace(/\.jpg$/, "")) ? join(arrivalsDir(), photo) : null;
}
