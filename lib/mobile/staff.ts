// The staff phone app's one feed: the meetings ahead, the open engineering
// jobs and what is on our own shelf. Pure — rows in, the answer out — so the
// rules below are tested without a database.
//
// It is deliberately small. The app it feeds is built to take as little room
// on a phone as possible, so this sends only what one row on a screen shows:
// no images, no prices, no history.

import { isUuid } from "@/lib/uuid";

const DAY_MS = 86_400_000;
const QATAR_MS = 3 * 3_600_000;

/** How far ahead the meetings list looks, counting today. */
const MEETING_DAYS = 7;

export type MeetingInput = {
  id: string;
  starts_at: string;
  mode: string | null;
  status: string | null;
  name: string | null;
  phone: string | null;
  topic: string | null;
  meet_link: string | null;
  is_test: boolean | null;
};

export type JobInput = {
  id: string;
  project_id: string | null;
  kind: string | null;
  status: string | null;
  eta_at: string | null;
  note: string | null;
  is_test: boolean | null;
  created_at: string | null;
};

export type ShelfInput = { part_id: string; qty: number | null };
export type ShelfPartInput = { id: string; sku: string | null; name: string | null; is_test: boolean | null };

export type StaffMeeting = {
  id: string;
  startsAt: string;
  /** True when it falls on today's date in Qatar. */
  today: boolean;
  mode: string;
  status: string;
  name: string;
  phone: string;
  topic: string | null;
  meetLink: string | null;
};

export type StaffJob = {
  id: string;
  kind: string;
  status: "queued" | "in_progress";
  project: string | null;
  note: string | null;
  etaAt: string | null;
  late: boolean;
};

export type StaffShelf = { partId: string; name: string; sku: string | null; qty: number };

export type StaffFeed = {
  generatedAt: string;
  meetings: StaffMeeting[];
  jobs: StaffJob[];
  stock: StaffShelf[];
};

export type StaffInput = {
  now: Date;
  includeTest: boolean;
  meetings: MeetingInput[];
  jobs: JobInput[];
  projectNames: Map<string, string>;
  shelf: ShelfInput[];
  parts: ShelfPartInput[];
};

/** Midnight in Qatar on the day `now` falls on, as an instant. */
export function qatarDayStart(now: Date): number {
  return Math.floor((now.getTime() + QATAR_MS) / DAY_MS) * DAY_MS - QATAR_MS;
}

/** The window the meetings query asks for: today in Qatar and the days after. */
export function meetingWindow(now: Date): { from: string; to: string } {
  const start = qatarDayStart(now);
  return { from: new Date(start).toISOString(), to: new Date(start + MEETING_DAYS * DAY_MS).toISOString() };
}

const OPEN = ["queued", "in_progress"];

function meetingsOf(input: StaffInput): StaffMeeting[] {
  const dayStart = qatarDayStart(input.now);
  const windowEnd = dayStart + MEETING_DAYS * DAY_MS;
  const out: StaffMeeting[] = [];
  for (const m of input.meetings) {
    if (m.is_test && !input.includeTest) continue;
    // A cancelled or missed meeting is nobody's job any more.
    if (m.status === "cancelled" || m.status === "no_show") continue;
    const at = Date.parse(m.starts_at);
    if (!Number.isFinite(at) || at < dayStart || at >= windowEnd) continue;
    out.push({
      id: m.id,
      startsAt: new Date(at).toISOString(),
      today: at < dayStart + DAY_MS,
      mode: m.mode ?? "online",
      status: m.status ?? "booked",
      name: m.name ?? "",
      phone: m.phone ?? "",
      topic: m.topic?.trim() || null,
      meetLink: m.meet_link?.trim() || null,
    });
  }
  return out.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

function jobsOf(input: StaffInput): StaffJob[] {
  const nowMs = input.now.getTime();
  // Oldest first: the queue is worked in the order it was asked for.
  const rows = input.jobs
    .filter((j) => (input.includeTest || !j.is_test) && !!j.status && OPEN.includes(j.status))
    .sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""));
  return rows.map((j) => {
    const eta = j.eta_at ? Date.parse(j.eta_at) : NaN;
    const due = Number.isFinite(eta);
    return {
      id: j.id,
      kind: j.kind ?? "",
      status: j.status as StaffJob["status"],
      project: (j.project_id && input.projectNames.get(j.project_id)) || null,
      note: j.note?.trim() || null,
      etaAt: due ? new Date(eta).toISOString() : null,
      late: due && eta < nowMs,
    };
  });
}

function shelfOf(input: StaffInput): StaffShelf[] {
  const partById = new Map(input.parts.map((p) => [p.id, p]));
  const out: StaffShelf[] = [];
  for (const s of input.shelf) {
    const qty = s.qty ?? 0;
    // A count for a product that no longer exists has nothing to show.
    const part = qty > 0 ? partById.get(s.part_id) : undefined;
    if (!part || (part.is_test && !input.includeTest)) continue;
    out.push({ partId: part.id, name: part.name?.trim() || part.sku || "Unnamed", sku: part.sku, qty });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function buildStaff(input: StaffInput): StaffFeed {
  return {
    generatedAt: input.now.toISOString(),
    meetings: meetingsOf(input),
    jobs: jobsOf(input),
    stock: shelfOf(input),
  };
}

/** The one thing the app may do to a job: start it. `{ "job": "<uuid>" }`. */
export function parseStartJob(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const id = (body as Record<string, unknown>).job;
  return isUuid(id) ? id : null;
}
