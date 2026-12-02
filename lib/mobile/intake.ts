// Part intake: a photo now, a catalogue entry later.
//
// The owner buys something, photographs it on the phone and moves on. The
// photo lands in an inbox and NOTHING else happens — it is not a product, it
// is not on the shelf, it is not in the shop. Later Claude is pointed at the
// inbox, works out what each photo is, asks about anything a picture cannot
// settle, and writes a draft next to it. The apps then show the drafts, the
// owner checks one, types a count and presses Add; only then does a part exist.
//
// Why a draft is a FILE and not a table row: this needs no migration (0115 and
// 0116 are still unrun), there are tens of these and not millions, and the
// draft is meant to be read and edited by hand — it is the JSON file the owner
// asked for, not a hidden record.
//
// Pure: no I/O, no Supabase, no Next. lib/mobile/intake-server.ts does the
// reading and writing, and the part it finally creates goes through
// applyShelfUnits like every other way of putting something on the shelf.

import { parseQty, skuFromName, type AddStockRequest } from "./business";

/** Where things live inside the private `part-intake` bucket. */
export const INBOX_PREFIX = "inbox";
export const DRAFT_PREFIX = "drafts";
/** A photo that has been turned into a part: kept, so a mistake can be undone. */
export const DONE_PREFIX = "done";
/**
 * Who sent each photo, one small file per photo. A sidecar rather than a
 * column, for the same reason the drafts are files: no migration, and it can
 * be read by eye. Storage has nowhere to put the uploader — the upload runs as
 * the service role, so the bucket's own `owner` is always empty.
 */
export const SENDER_PREFIX = "by";

/** What a phone camera produces, and all we accept. */
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic"] as const;
export type PhotoType = (typeof PHOTO_TYPES)[number];
const EXT: Record<PhotoType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
};

/** 12 MB: a full-size iPhone photo with room to spare, and small enough to post. */
export const PHOTO_MAX_BYTES = 12 * 1024 * 1024;
/** A draft is a page of JSON at most; anything larger is not a draft. */
export const DRAFT_MAX_BYTES = 20_000;

export const CONFIDENCE = ["high", "medium", "low"] as const;
export type Confidence = (typeof CONFIDENCE)[number];

/**
 * What Claude writes after looking at one photo.
 *
 * Either it recognised something already in the catalogue — `existingPartId`,
 * and adding it tops up that part's shelf — or it is new, and `newPart`
 * describes it. Never both: the catalogue search happens while reading the
 * photo, not when the owner presses Add, because that is the rule the owner
 * set for the whole shelf ("search the catalogue; if it is there, mine is the
 * one that sells first; if not, add it to the catalogue").
 */
export type Draft = {
  version: 1;
  /** The photo this came from, e.g. "inbox/2026-11-30-7f3a.jpg". */
  photo: string;
  /** Claude's own summary, shown as the card's title before anything else. */
  title: string;
  existingPartId?: string;
  newPart?: {
    name: string;
    nameAr?: string;
    sku?: string;
    category?: string;
    unitPrice?: number;
    description?: string;
    tags?: string[];
    /** Anything measurable off the photo or the packaging: {"voltage":"5 V"}. */
    specs?: Record<string, string>;
  };
  /** How sure Claude is. "low" is shown in red: look before you press Add. */
  confidence: Confidence;
  /** What the picture could not settle. Shown on the card, in Claude's words. */
  questions?: string[];
  /** Anything worth saying that is not a question. */
  notes?: string;
  /** A count Claude could read off the packaging ("pack of 10"), if any. */
  suggestedQty?: number;
  /** When Claude wrote it. */
  at: string;
};

export type DraftFile = { path: string; draft: Draft };

/** One photo waiting to be looked at. */
export type InboxPhoto = {
  path: string;
  bytes: number;
  at: string;
  /** True once a draft names this photo: it is waiting for the owner, not for Claude. */
  drafted: boolean;
  /** Who put it there, when that was recorded. Older photos have none. */
  by: string | null;
};

/** One person's photos, for a screen arranged by who sent what. */
export type PhotoGroup = {
  /** The sender's e-mail, or null for photos from before senders were recorded. */
  by: string | null;
  /** What to show as the heading. */
  label: string;
  photos: InboxPhoto[];
  /** Still waiting for Claude to describe them. */
  waiting: number;
  /** The newest photo in the group, which is what the groups are sorted by. */
  lastAt: string;
};

export type IntakeView = {
  waiting: InboxPhoto[];
  /** The same photos, arranged by who sent them. */
  groups: PhotoGroup[];
  ready: DraftFile[];
  /** Counts for the tile on the home screen. */
  totals: { waiting: number; ready: number };
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/;

/** Is this a path we wrote, inside the bucket, with no traversal in it? */
export function isIntakePath(path: unknown, prefix: string): path is string {
  if (typeof path !== "string") return false;
  const parts = path.split("/");
  if (parts.length !== 2 || parts[0] !== prefix) return false;
  return SAFE_SEGMENT.test(parts[1]) && !parts[1].includes("..");
}

/** The name a new photo gets: sortable by eye, unique without a database. */
export function photoPath(type: PhotoType, now: Date, rand: string): string {
  const day = now.toISOString().slice(0, 10);
  const tag = rand.replace(/[^a-z0-9]/gi, "").slice(0, 8).toLowerCase() || "x";
  return `${INBOX_PREFIX}/${day}-${tag}.${EXT[type]}`;
}

/** The sender note that belongs to a photo: same name, .json, in by/. */
export function senderPathFor(photo: string): string {
  const base = photo.split("/").pop() ?? "";
  return `${SENDER_PREFIX}/${base.replace(/\.[a-z0-9]+$/i, "")}.json`;
}

/** The draft that belongs to a photo: same name, .json, in drafts/. */
export function draftPathFor(photo: string): string {
  const base = photo.split("/").pop() ?? "";
  return `${DRAFT_PREFIX}/${base.replace(/\.[a-z0-9]+$/i, "")}.json`;
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

function parseSpecs(v: unknown): Record<string, string> | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, raw] of Object.entries(v as Record<string, unknown>)) {
    const key = str(k, 40);
    const val = typeof raw === "number" ? String(raw) : str(raw, 120);
    if (key && val && Object.keys(out).length < 20) out[key] = val;
  }
  return Object.keys(out).length ? out : undefined;
}

function parseList(v: unknown, max: number, each: number): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v.map((x) => str(x, each)).filter(Boolean).slice(0, max);
  return out.length ? out : undefined;
}

type NewPart = NonNullable<Draft["newPart"]>;

/** Everything a draft may say about a part we do not have yet. */
function parseNewPart(np: Record<string, unknown>, name: string): NewPart {
  const price = typeof np.unitPrice === "number" && Number.isFinite(np.unitPrice) && np.unitPrice >= 0 ? np.unitPrice : undefined;
  const nameAr = str(np.nameAr, 200);
  const sku = str(np.sku, 64);
  const category = str(np.category, 64);
  const description = str(np.description, 600);
  const tags = parseList(np.tags, 12, 40);
  const specs = parseSpecs(np.specs);
  return {
    name,
    ...(nameAr ? { nameAr } : {}),
    ...(sku ? { sku } : {}),
    ...(category ? { category } : {}),
    ...(price !== undefined ? { unitPrice: price } : {}),
    ...(description ? { description } : {}),
    ...(tags ? { tags } : {}),
    ...(specs ? { specs } : {}),
  };
}

/**
 * A draft read back from the bucket. Hand-edited files are expected, so this
 * is forgiving about what it can fix and strict about what it cannot: a draft
 * that names neither an existing part nor a new one is not a draft.
 */
export function parseDraft(raw: unknown): { ok: true; value: Draft } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") return { ok: false, error: "not an object" };
  const d = raw as Record<string, unknown>;

  const photo = str(d.photo, 160);
  if (!isIntakePath(photo, INBOX_PREFIX)) return { ok: false, error: "photo must be a path in inbox/" };

  const existing = str(d.existingPartId, 40);
  const hasExisting = existing !== "";
  if (hasExisting && !UUID_RE.test(existing)) return { ok: false, error: "existingPartId is not a part id" };

  const np = d.newPart && typeof d.newPart === "object" ? (d.newPart as Record<string, unknown>) : null;
  const name = np ? str(np.name, 200) : "";
  if (hasExisting && name) return { ok: false, error: "name an existing part or a new one, not both" };
  if (!hasExisting && name.length < 2) return { ok: false, error: "a new part needs a name" };

  const confidence = CONFIDENCE.find((c) => c === str(d.confidence, 10)) ?? "low";
  const qty = parseQty(d.suggestedQty);

  const value: Draft = {
    version: 1,
    photo,
    title: str(d.title, 120) || name || "Unnamed part",
    confidence,
    at: str(d.at, 40) || new Date(0).toISOString(),
    ...(hasExisting ? { existingPartId: existing } : {}),
    ...(np && !hasExisting ? { newPart: parseNewPart(np, name) } : {}),
    ...(parseList(d.questions, 8, 200) ? { questions: parseList(d.questions, 8, 200) } : {}),
    ...(str(d.notes, 600) ? { notes: str(d.notes, 600) } : {}),
    ...(qty !== null && qty > 0 ? { suggestedQty: qty } : {}),
  };
  return { ok: true, value };
}

/**
 * The draft, plus the count the owner typed, as the add-stock request the
 * existing write path already understands. One shelf rule, one code path:
 * nothing here writes to `parts` or `own_stock` itself.
 */
export function draftToAddStock(draft: Draft, qtyRaw: unknown, now: Date): { ok: true; value: AddStockRequest } | { ok: false; error: string } {
  const qty = parseQty(qtyRaw);
  if (qty === null) return { ok: false, error: "qty" };
  if (draft.existingPartId) return { ok: true, value: { partId: draft.existingPartId, qty } };
  const np = draft.newPart;
  if (!np) return { ok: false, error: "draft" };
  return {
    ok: true,
    value: {
      newPart: {
        name: np.name,
        sku: np.sku ?? skuFromName(np.name, now),
        category: np.category ?? "other",
        unitPrice: np.unitPrice ?? 0,
      },
      qty,
    },
  };
}

/**
 * The fields a draft knows that the add-stock path does not carry, ready to
 * patch onto the part once it exists. Empty when there is nothing to add.
 */
export type DraftExtras = { name_ar?: string; description?: string; tags?: string[]; specs?: Record<string, string> };

export function draftExtras(draft: Draft): DraftExtras {
  const np = draft.newPart;
  if (!np) return {};
  const out: DraftExtras = {};
  if (np.nameAr) out.name_ar = np.nameAr;
  if (np.description) out.description = np.description;
  if (np.tags?.length) out.tags = np.tags;
  if (np.specs && Object.keys(np.specs).length) out.specs = np.specs;
  return out;
}

/** Inbox + drafts into what the apps show, newest first, drafts marked off. */
export function buildIntake(photos: InboxPhoto[], drafts: DraftFile[]): IntakeView {
  const drafted = new Set(drafts.map((d) => d.draft.photo));
  const waiting = photos
    .map((p) => ({ ...p, drafted: drafted.has(p.path) }))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  const ready = [...drafts].sort((a, b) => (a.draft.at < b.draft.at ? 1 : a.draft.at > b.draft.at ? -1 : 0));
  return {
    waiting,
    groups: groupPhotos(waiting),
    ready,
    totals: { waiting: waiting.filter((p) => !p.drafted).length, ready: ready.length },
  };
}

/**
 * The same photos, arranged by who sent them.
 *
 * Whoever sent something most recently comes first, so the pile you are
 * working through is at the top. Photos from before senders were recorded are
 * kept, in their own group at the end, rather than being hidden or guessed at.
 */
export function groupPhotos(photos: InboxPhoto[]): PhotoGroup[] {
  const byPerson = new Map<string, PhotoGroup>();
  for (const p of photos) {
    const key = p.by ?? "";
    let group = byPerson.get(key);
    if (!group) {
      group = {
        by: p.by,
        label: p.by ? senderLabel(p.by) : "Before senders were recorded",
        photos: [],
        waiting: 0,
        lastAt: p.at,
      };
      byPerson.set(key, group);
    }
    group.photos.push(p);
    if (!p.drafted) group.waiting += 1;
    if (p.at > group.lastAt) group.lastAt = p.at;
  }
  return [...byPerson.values()].sort((a, b) => {
    // The unattributed pile is history, not someone's work: it goes last.
    if ((a.by === null) !== (b.by === null)) return a.by === null ? 1 : -1;
    return a.lastAt < b.lastAt ? 1 : a.lastAt > b.lastAt ? -1 : 0;
  });
}

/** A readable heading for a sender: the name part of the address. */
export function senderLabel(email: string): string {
  const head = email.split("@")[0] ?? "";
  if (!head) return email;
  return (
    head
      .replace(/[._-]+/g, " ")
      .replace(/\d+/g, "")
      .trim()
      .replace(/\b[a-z]/g, (c) => c.toUpperCase()) || head
  );
}
