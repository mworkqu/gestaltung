// Who works here, what each of them has sent in, and how it turned out.
//
// The staff iPhone app (mobile/GestaltungStaff) lets an employee photograph an
// item as it arrives. Each one is written to a folder on this Mac with the
// sender's e-mail and the time (lib/mobile/arrivals.ts), and the Mac's own AI
// later says what it thinks the thing is and which product in the store it
// matches. That is a feed of arrivals — a list of things.
//
// This is the other way round: a list of PEOPLE, each with what they sent and
// what became of it. It answers the three questions the owner actually asks —
// who added it, when, and what was the result — without reading a folder by
// hand.
//
// "Result" is deliberately about the upload, not about the sale:
//
//   matched    the AI looked and found a product in our store it believes it is
//   no match   the AI looked and found nothing like it — probably new stock
//   waiting    the AI has not looked yet. It only runs when the site has been
//              quiet for ten minutes, so this is normal, not a failure
//   no photo   the note is there but the JPEG is gone (the folder went to USB)
//
// Pure: no I/O, no Supabase, no filesystem. lib/mobile/employees-server.ts
// does the reading.

import type { ArrivalRecord, Condition } from "./arrivals";

/** A row of `profiles`. Only staff roles reach this module. */
export type StaffProfileInput = {
  id: string;
  full_name: string | null;
  role: string | null;
  created_at: string | null;
};

/** What only the service key can read: the sign-in address behind a profile. */
export type StaffIdentityInput = {
  id: string;
  email: string | null;
  lastSignInAt: string | null;
};

/** The roles that can use the staff app. Everything else is a customer. */
export const STAFF_ROLES = ["super_admin", "workshop"] as const;

export type UploadResult = "matched" | "no_match" | "waiting" | "no_photo";

/**
 * Where the upload actually got to. Kept apart from `result` on purpose:
 * what the AI thought and what the owner did with it are two different
 * questions, and squeezing them into one word loses the answer to both.
 */
export type UploadState = "approved" | "skipped" | "open";

/** One upload, as the admin screens show it. */
export type Upload = {
  photo: string;
  at: string;
  /** The e-mail the app sent it under. */
  by: string;
  /** What the employee typed, else what the AI thinks, else nothing. */
  what: string | null;
  /** True when `what` is the AI's words and not the employee's. */
  whatIsGuess: boolean;
  condition: Condition;
  qty: number;
  comment: string | null;
  result: UploadResult;
  state: UploadState;
  /** The inbox photo it became, once approved. */
  inbox: string | null;
  /** The store product the AI matched, when it found one. */
  matchPartId: string | null;
  matchName: string | null;
  matchSku: string | null;
  /** "high" | "medium" | "low", when the AI has looked. */
  confidence: string | null;
};

export type Employee = {
  /** The profile id, or null for someone who has sent items but has no account. */
  id: string | null;
  name: string;
  email: string | null;
  role: string;
  /** When the account was made. */
  since: string | null;
  lastSignInAt: string | null;
  /** True for the admin asking. */
  isYou: boolean;
  uploads: number;
  /** The items counted, not the photos: three of one thing is three. */
  units: number;
  firstAt: string | null;
  lastAt: string | null;
  matched: number;
  noMatch: number;
  waiting: number;
  noPhoto: number;
  /** Of their uploads, how many the owner has put in the catalogue. */
  approved: number;
  skipped: number;
  byCondition: Record<Condition, number>;
  /** Their newest few, so a card can show them without another call. */
  recent: Upload[];
};

export type EmployeesView = {
  employees: Employee[];
  totals: {
    people: number;
    /** People with an account who have never sent anything. */
    idle: number;
    uploads: number;
    units: number;
    matched: number;
    noMatch: number;
    waiting: number;
    noPhoto: number;
    approved: number;
    skipped: number;
    /** Uploads nobody has decided about yet — the real "to do" number. */
    open: number;
  };
  /** Every upload in the window, newest first — the log, across everyone. */
  log: Upload[];
  /** True when at least one upload came from an address with no account. */
  hasUnknownSenders: boolean;
};

const RECENT_PER_PERSON = 5;

const ZERO_CONDITIONS = (): Record<Condition, number> => ({ new: 0, good: 0, used: 0, damaged: 0 });

/** Lower-cased and trimmed: the app sends whatever the sign-in form held. */
export function normalEmail(v: string | null | undefined): string {
  return (v ?? "").trim().toLowerCase();
}

/** A name to show when the profile has none: the part before the @. */
export function nameFromEmail(email: string): string {
  const head = email.split("@")[0] ?? "";
  if (!head) return "Someone";
  return head
    .replace(/[._-]+/g, " ")
    .replace(/\d+/g, "")
    .trim()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase()) || head;
}

/**
 * What became of one upload.
 *
 * `photoPresent` is false once the folder has gone to the USB drive, and that
 * is reported as its own result rather than hidden: the note still says what
 * arrived and who sent it, but the picture cannot be shown any more.
 */
export function uploadResult(record: ArrivalRecord, photoPresent: boolean): UploadResult {
  if (!photoPresent) return "no_photo";
  if (!record.ai) return "waiting";
  return record.ai.match ? "matched" : "no_match";
}

/** What the owner has done with it, if anything. */
export function uploadState(record: ArrivalRecord): UploadState {
  if (record.inbox) return "approved";
  if (record.skipped) return "skipped";
  return "open";
}

export function toUpload(record: ArrivalRecord, photoPresent: boolean): Upload {
  const ai = record.ai;
  const typed = record.name?.trim() || null;
  const guessed = ai?.what?.trim() || null;
  return {
    photo: record.photo,
    at: record.at,
    by: normalEmail(record.by),
    what: typed ?? guessed,
    whatIsGuess: !typed && Boolean(guessed),
    condition: record.condition,
    qty: record.qty,
    comment: record.comment,
    result: uploadResult(record, photoPresent),
    state: uploadState(record),
    inbox: record.inbox ?? null,
    matchPartId: ai?.match?.partId ?? null,
    matchName: ai?.match?.name ?? null,
    matchSku: ai?.match?.sku ?? null,
    confidence: ai?.confidence ?? null,
  };
}

function blank(email: string, profile: StaffProfileInput | undefined, identity: StaffIdentityInput | undefined, isYou: boolean): Employee {
  return {
    id: profile?.id ?? null,
    name: profile?.full_name?.trim() || (email ? nameFromEmail(email) : "Unknown sender"),
    email: email || identity?.email || null,
    role: profile?.role ?? "none",
    since: profile?.created_at ?? null,
    lastSignInAt: identity?.lastSignInAt ?? null,
    isYou,
    uploads: 0,
    units: 0,
    firstAt: null,
    lastAt: null,
    matched: 0,
    noMatch: 0,
    waiting: 0,
    noPhoto: 0,
    approved: 0,
    skipped: 0,
    byCondition: ZERO_CONDITIONS(),
    recent: [],
  };
}

/**
 * The roster.
 *
 * Everyone with a staff role appears, whether or not they have ever sent
 * anything — "who has sent nothing" is a thing the owner wants to see. An
 * upload from an address with no account still appears, as its own row, rather
 * than being dropped: an unexplained sender is worth knowing about.
 */
export function buildEmployees(input: {
  profiles: StaffProfileInput[];
  identities: StaffIdentityInput[];
  /** Newest first or not — this sorts. */
  arrivals: { record: ArrivalRecord; photoPresent: boolean }[];
  /** The profile id of the admin asking, so their own row can be marked. */
  viewerId?: string | null;
}): EmployeesView {
  const identityById = new Map(input.identities.map((i) => [i.id, i]));
  const byEmail = new Map<string, Employee>();
  const staff = input.profiles.filter((p) => (STAFF_ROLES as readonly string[]).includes(p.role ?? ""));

  // Accounts first, so someone who has never sent anything is still listed.
  for (const p of staff) {
    const identity = identityById.get(p.id);
    const email = normalEmail(identity?.email);
    const key = email || `id:${p.id}`;
    byEmail.set(key, blank(email, p, identity, Boolean(input.viewerId) && p.id === input.viewerId));
  }

  const uploads = input.arrivals
    .map(({ record, photoPresent }) => toUpload(record, photoPresent))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));

  let hasUnknownSenders = false;
  for (const u of uploads) {
    const key = u.by || "unknown";
    let person = byEmail.get(key);
    if (!person) {
      person = blank(u.by, undefined, undefined, false);
      if (!u.by) person.name = "Unknown sender";
      byEmail.set(key, person);
      hasUnknownSenders = true;
    }
    person.uploads += 1;
    person.units += u.qty;
    person.byCondition[u.condition] += 1;
    if (u.result === "matched") person.matched += 1;
    else if (u.result === "no_match") person.noMatch += 1;
    else if (u.result === "waiting") person.waiting += 1;
    else person.noPhoto += 1;
    if (u.state === "approved") person.approved += 1;
    else if (u.state === "skipped") person.skipped += 1;
    if (!person.lastAt || u.at > person.lastAt) person.lastAt = u.at;
    if (!person.firstAt || u.at < person.firstAt) person.firstAt = u.at;
    if (person.recent.length < RECENT_PER_PERSON) person.recent.push(u);
  }

  // Busiest first; someone who has sent nothing goes last, by name.
  const employees = [...byEmail.values()].sort((a, b) => {
    if (b.uploads !== a.uploads) return b.uploads - a.uploads;
    return a.name.localeCompare(b.name);
  });

  return {
    employees,
    totals: {
      people: employees.length,
      idle: employees.filter((e) => e.uploads === 0).length,
      uploads: uploads.length,
      units: uploads.reduce((n, u) => n + u.qty, 0),
      matched: uploads.filter((u) => u.result === "matched").length,
      noMatch: uploads.filter((u) => u.result === "no_match").length,
      waiting: uploads.filter((u) => u.result === "waiting").length,
      noPhoto: uploads.filter((u) => u.result === "no_photo").length,
      approved: uploads.filter((u) => u.state === "approved").length,
      skipped: uploads.filter((u) => u.state === "skipped").length,
      open: uploads.filter((u) => u.state === "open").length,
    },
    log: uploads,
    hasUnknownSenders,
  };
}

/** The log for one person, for a screen that drills into them. */
export function uploadsBy(view: EmployeesView, email: string): Upload[] {
  const want = normalEmail(email);
  return view.log.filter((u) => u.by === want);
}

/** One sentence for a card: what this person has done. */
export function employeeLine(e: Employee): string {
  if (e.uploads === 0) return "Nothing sent yet.";
  const items = `${e.uploads} upload${e.uploads === 1 ? "" : "s"}`;
  const units = e.units === e.uploads ? "" : `, ${e.units} items`;
  const open = e.uploads - e.approved - e.skipped;
  const left = open > 0 ? `, ${open} still to go through` : "";
  return `${items}${units}${left}.`;
}
