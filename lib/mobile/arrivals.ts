// Arrivals: an employee photographs an item as it comes in, says what state it
// is in and how many there are, and the photo leaves the phone at once.
//
// It is kept on the Mac that serves the site, in one ordinary folder the owner
// later moves to a USB drive — not on the phone and not in cloud storage. Each
// item is three things in that folder:
//
//   2026-12-01-1432-7f3a.jpg    the photo
//   2026-12-01-1432-7f3a.json   what the employee said about it
//   list.csv                    one line per item, to open in Numbers or Excel
//
// Nothing here is a product and nothing reaches the shop: an arrival is only a
// record waiting for the owner to look at it.
//
// Pure: no I/O. lib/mobile/arrivals-server.ts does the writing.

import { parseAi, type ArrivalAi } from "./arrivals-ai";
import { parseQty } from "./business";

const CONDITIONS = ["new", "good", "used", "damaged"] as const;
export type Condition = (typeof CONDITIONS)[number];

/** The app sends a downscaled JPEG of a few hundred kB; 4 MB is a generous cap. */
export const ARRIVAL_PHOTO_MAX_BYTES = 4 * 1024 * 1024;
const NAME_MAX = 120;
const COMMENT_MAX = 500;

/** Where the phone was when the photo was taken, if the employee shared it. */
export type Where = {
  lat: number;
  lon: number;
  /** How far off the phone said it could be, in metres. */
  accuracy: number | null;
};

export type ArrivalNote = {
  name: string | null;
  condition: Condition;
  qty: number;
  comment: string | null;
  where?: Where;
};

/**
 * A place from text or numbers; null unless both are real coordinates. Kept to
 * five decimals, about a metre: finer than that is noise from the phone.
 */
export function parseWhere(lat: unknown, lon: unknown, accuracy: unknown): Where | null {
  const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);
  const la = num(lat);
  const lo = num(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) return null;
  // 0,0 is what a phone with no fix reports, not a place anyone works.
  if (la === 0 && lo === 0) return null;
  const acc = num(accuracy);
  const round = (n: number) => Math.round(n * 1e5) / 1e5;
  return { lat: round(la), lon: round(lo), accuracy: Number.isFinite(acc) && acc >= 0 ? Math.min(Math.round(acc), 100_000) : null };
}

export type ArrivalRecord = ArrivalNote & {
  version: 1;
  /** The photo's file name inside the folder. */
  photo: string;
  /** The e-mail of the employee who sent it. */
  by: string;
  at: string;
  /** What the Mac's AI made of the photo, once it has looked. */
  ai?: ArrivalAi;
  /**
   * The inbox photo this became, once the owner approved it on the Mac
   * (mac/…/Arrivals.swift writes it). Reading it back here is what lets the
   * admin screens say whether an employee's upload actually reached the
   * catalogue, rather than only what the AI thought of it.
   */
  inbox?: string;
  /** True once the owner has waved this one away without approving it. */
  skipped?: boolean;
};

/** One line of text, trimmed and capped; line breaks would break the list. */
function line(v: string | null, max: number): string | null {
  const s = (v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  return s || null;
}

export type ParsedNote = { ok: true; value: ArrivalNote } | { ok: false; error: "condition" | "qty" };

/** `?condition=used&qty=3&name=…&comment=…` beside the photo, and `&lat=…&lon=…&acc=…` when the place is shared. */
export function parseArrivalNote(params: URLSearchParams): ParsedNote {
  const condition = CONDITIONS.find((c) => c === params.get("condition"));
  if (!condition) return { ok: false, error: "condition" };
  const qty = parseQty(params.get("qty"));
  // Zero of something did not arrive.
  if (qty === null || qty < 1) return { ok: false, error: "qty" };
  const where = parseWhere(params.get("lat"), params.get("lon"), params.get("acc"));
  return {
    ok: true,
    value: {
      name: line(params.get("name"), NAME_MAX),
      condition,
      qty,
      comment: line(params.get("comment"), COMMENT_MAX),
      ...(where ? { where } : {}),
    },
  };
}

/** A JPEG starts FF D8 FF. The content-type header alone is only a claim. */
export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length > 100 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

/**
 * The shared name of one arrival's photo and note: the Qatar date and time,
 * so the folder sorts by when things came in, plus a tag that keeps two
 * photos of the same minute apart.
 */
export function arrivalBase(now: Date, rand: string): string {
  const local = new Date(now.getTime() + 3 * 3_600_000).toISOString();
  const tag = rand.replace(/[^a-z0-9]/gi, "").slice(0, 6).toLowerCase() || "x";
  return `${local.slice(0, 10)}-${local.slice(11, 13)}${local.slice(14, 16)}-${tag}`;
}

const SAFE_BASE = /^\d{4}-\d{2}-\d{2}-\d{4}-[a-z0-9]{1,6}$/;

/** Is this a name we made, with nothing in it that could leave the folder? */
export function isArrivalBase(v: string): boolean {
  return SAFE_BASE.test(v);
}

export const CSV_HEADER = "when,photo,name,condition,count,comment,employee,where";

function cell(v: string | number | null): string {
  let s = v === null ? "" : String(v);
  // A cell starting with = + - or @ is run as a formula by a spreadsheet; a
  // leading apostrophe makes it plain text. The comment is typed by a person.
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** One line of list.csv, without the line break. */
export function csvLine(r: ArrivalRecord): string {
  // One cell, "latitude longitude", so it pastes straight into a map search.
  const where = r.where ? `${r.where.lat} ${r.where.lon}` : null;
  return [r.at, r.photo, r.name, r.condition, r.qty, r.comment, r.by, where].map(cell).join(",");
}

/** A note file read back from the folder; null when it is not one of ours. */
export function parseRecord(raw: unknown): ArrivalRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const condition = CONDITIONS.find((c) => c === r.condition);
  const qty = parseQty(r.qty);
  const ai = parseAi(r.ai);
  const w = r.where && typeof r.where === "object" ? (r.where as Record<string, unknown>) : null;
  const where = w ? parseWhere(w.lat, w.lon, w.accuracy) : null;
  if (!condition || qty === null || typeof r.photo !== "string" || typeof r.at !== "string") return null;
  if (!isArrivalBase(r.photo.replace(/\.jpg$/, ""))) return null;
  return {
    version: 1,
    photo: r.photo,
    name: typeof r.name === "string" ? line(r.name, NAME_MAX) : null,
    condition,
    qty,
    comment: typeof r.comment === "string" ? line(r.comment, COMMENT_MAX) : null,
    by: typeof r.by === "string" ? r.by.slice(0, 200) : "",
    at: r.at,
    ...(where ? { where } : {}),
    ...(ai ? { ai } : {}),
    // Written by the Mac when the owner approves or skips an arrival. This
    // rebuilds the record field by field, so anything not named here is lost:
    // these two have to be carried through explicitly.
    ...(typeof r.inbox === "string" && r.inbox ? { inbox: r.inbox.slice(0, 160) } : {}),
    ...(r.skipped === true ? { skipped: true } : {}),
  };
}
