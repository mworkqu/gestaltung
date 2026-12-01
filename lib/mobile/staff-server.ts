// The reads and the one write behind /api/mobile/staff. Everything that
// decides what is shown lives in lib/mobile/staff.ts; this file only fetches.

import { createUserClient } from "@/lib/supabase/as-user";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { createServiceClient } from "@/lib/supabase/service";
import {
  buildStaff,
  meetingWindow,
  type JobInput,
  type MeetingInput,
  type ShelfInput,
  type ShelfPartInput,
  type StaffFeed,
} from "@/lib/mobile/staff";

type Result<T> = { ok: true; data: T } | { ok: false; error: "unavailable" | "not_found" | "bad_transition" };

const MEETING_COLUMNS = "id,starts_at,mode,status,name,phone,topic,meet_link,is_test";
const JOB_COLUMNS = "id,project_id,kind,status,eta_at,note,is_test,created_at";

/** PostgREST puts an `in` list in the URL, so ids go a chunk at a time. */
const ID_CHUNK = 150;

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export async function loadStaff({ includeTest }: { includeTest: boolean }): Promise<Result<StaffFeed>> {
  const db = createServiceClient();
  if (!db) return { ok: false, error: "unavailable" };

  const now = new Date();
  const window = meetingWindow(now);

  const [meetings, jobs, shelf] = await Promise.all([
    db
      .from("meeting_bookings")
      .select(MEETING_COLUMNS)
      .gte("starts_at", window.from)
      .lt("starts_at", window.to)
      .order("starts_at", { ascending: true })
      .limit(200),
    db
      .from("engineering_jobs")
      .select(JOB_COLUMNS)
      .in("status", ["queued", "in_progress"])
      .order("created_at", { ascending: true })
      .limit(200),
    fetchAllRows<ShelfInput>((from, to) =>
      db.from("own_stock").select("part_id,qty").gt("qty", 0).order("part_id").range(from, to)
    ),
  ]);

  // The three lists are independent: a table that cannot be read (meetings
  // before its migration, say) leaves its own tab empty, not the whole app.
  // Only when nothing at all could be read is that an error.
  if (meetings.error && jobs.error && shelf.error) return { ok: false, error: "unavailable" };

  const jobRows = (jobs.data ?? []) as unknown as JobInput[];
  const projectIds = [...new Set(jobRows.map((j) => j.project_id).filter((id): id is string => !!id))];
  const partIds = shelf.rows.map((s) => s.part_id);

  const [projects, parts] = await Promise.all([
    Promise.all(chunks(projectIds, ID_CHUNK).map((ids) => db.from("projects").select("id,name").in("id", ids))),
    Promise.all(chunks(partIds, ID_CHUNK).map((ids) => db.from("parts").select("id,sku,name,is_test").in("id", ids))),
  ]);

  const projectNames = new Map<string, string>();
  for (const page of projects) {
    for (const p of (page.data ?? []) as unknown as { id: string; name: string | null }[]) {
      if (p.name) projectNames.set(p.id, p.name);
    }
  }

  return {
    ok: true,
    data: buildStaff({
      now,
      includeTest,
      meetings: (meetings.data ?? []) as unknown as MeetingInput[],
      jobs: jobRows,
      projectNames,
      shelf: shelf.rows,
      parts: parts.flatMap((page) => (page.data ?? []) as unknown as ShelfPartInput[]),
    }),
  };
}

/**
 * Move a queued job to "in progress" — the same database function the
 * website's Start button calls, as the signed-in admin, so the database
 * re-checks who is asking and that the job really is still queued.
 */
export async function startJob(jobId: string, accessToken: string): Promise<Result<{ id: string; status: "in_progress" }>> {
  const db = createUserClient(accessToken);
  if (!db) return { ok: false, error: "unavailable" };

  const { error } = await db.rpc("admin_engineering_job_set", {
    p_job: jobId,
    p_status: "in_progress",
    p_result_path: null,
    p_result_name: null,
    p_note: null,
  });
  if (error) {
    const known = (["not_found", "bad_transition"] as const).find((c) => error.message.includes(c));
    if (!known) console.error("[mobile/staff] start job failed:", error.message);
    return { ok: false, error: known ?? "unavailable" };
  }
  return { ok: true, data: { id: jobId, status: "in_progress" } };
}
