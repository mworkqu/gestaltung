// The reads and writes behind /api/mobile/intake.
//
// Everything lives in one private bucket, `part-intake`:
//
//   inbox/2026-11-30-7f3a.jpg     a photo, waiting to be looked at
//   drafts/2026-11-30-7f3a.json   what Claude made of it
//   done/2026-11-30-7f3a.json     the draft of a part that now exists
//
// Nothing here is public and nothing here is a product. Creating the part is
// the LAST step and it goes through applyShelfUnits — the same code the
// website's stock page and the add-item sheet use — so the own-stock offer
// that puts our shelf first is written exactly once, in one place.
//
// The bucket is private, so the apps never touch storage directly: they get
// short-lived signed URLs from here to show a thumbnail.

import { applyShelfUnits } from "@/lib/admin/shelf-apply";
import { createUserClient } from "@/lib/supabase/as-user";
import { createServiceClient } from "@/lib/supabase/service";
import { newPartRow } from "./business";
import {
  buildIntake,
  draftExtras,
  draftPathFor,
  draftToAddStock,
  isIntakePath,
  parseDraft,
  photoPath,
  senderPathFor,
  DONE_PREFIX,
  DRAFT_MAX_BYTES,
  DRAFT_PREFIX,
  INBOX_PREFIX,
  SENDER_PREFIX,
  type Draft,
  type DraftFile,
  type InboxPhoto,
  type IntakeView,
  type PhotoType,
} from "./intake";
import type { MobileResult } from "./business-server";

export const INTAKE_BUCKET = "part-intake";

/** Long enough to scroll a list and look at the pictures, short enough to leak nothing. */
const SIGNED_URL_SECONDS = 900;
/** The owner photographs a handful of things at a time, not a warehouse. */
const LIST_CAP = 200;

type Listed = { name: string; created_at?: string | null; updated_at?: string | null; metadata?: { size?: number } | null };

function listedAt(f: Listed): string {
  return f.created_at ?? f.updated_at ?? new Date(0).toISOString();
}

/**
 * Everything waiting, for the apps' Intake screen. Signed URLs are included
 * for the photos so a thumbnail can be shown without making the bucket public.
 */
export async function loadIntake(): Promise<MobileResult<IntakeView & { urls: Record<string, string> }>> {
  const db = createServiceClient();
  if (!db) return { ok: false, error: "unavailable" };
  const store = db.storage.from(INTAKE_BUCKET);

  const [photoList, draftList, senders] = await Promise.all([
    store.list(INBOX_PREFIX, { limit: LIST_CAP, sortBy: { column: "created_at", order: "desc" } }),
    store.list(DRAFT_PREFIX, { limit: LIST_CAP, sortBy: { column: "created_at", order: "desc" } }),
    sendersByPhoto(db),
  ]);
  // A missing bucket reads as "nothing yet", not as a broken screen: the first
  // photo creates it (see ensureBucket in docs/PART_INTAKE.md).
  if (photoList.error && draftList.error) return { ok: false, error: "unavailable" };

  const photos: InboxPhoto[] = ((photoList.data ?? []) as Listed[])
    .filter((f) => f.name && !f.name.startsWith("."))
    .map((f) => ({
      path: `${INBOX_PREFIX}/${f.name}`,
      bytes: f.metadata?.size ?? 0,
      at: listedAt(f),
      drafted: false,
      by: senders.get(f.name.replace(/\.[a-z0-9]+$/i, "")) ?? null,
    }));

  const draftNames = ((draftList.data ?? []) as Listed[]).filter((f) => f.name.endsWith(".json")).map((f) => `${DRAFT_PREFIX}/${f.name}`);
  const drafts: DraftFile[] = [];
  for (const path of draftNames) {
    const one = await readDraft(path);
    // A draft we cannot read is skipped rather than failing the screen: it is
    // a hand-editable file and a half-saved one must not hide the others.
    if (one.ok) drafts.push({ path, draft: one.data });
  }

  const view = buildIntake(photos, drafts);
  const wanted = view.waiting.map((p) => p.path);
  const urls: Record<string, string> = {};
  if (wanted.length) {
    const signed = await store.createSignedUrls(wanted, SIGNED_URL_SECONDS);
    for (const s of signed.data ?? []) {
      if (s.path && s.signedUrl) urls[s.path] = s.signedUrl;
    }
  }
  return { ok: true, data: { ...view, urls } };
}

/** Save one photo. It becomes nothing else: no part, no product, no shelf. */
export async function savePhoto(
  bytes: Uint8Array,
  type: PhotoType,
  now: Date,
  by: string | null,
): Promise<MobileResult<{ path: string }>> {
  const db = createServiceClient();
  if (!db) return { ok: false, error: "unavailable" };
  const path = photoPath(type, now, Math.random().toString(36).slice(2, 10));
  const up = await db.storage.from(INTAKE_BUCKET).upload(path, bytes, { contentType: type, upsert: false });
  if (up.error) return { ok: false, error: "unavailable" };

  // Who sent it, beside the photo. The upload runs as the service role, so the
  // bucket's own `owner` is empty and there is nowhere else to put this.
  // A failure here loses the name, not the photo: the photo is the thing.
  if (by) {
    const note = JSON.stringify({ by: by.trim().toLowerCase(), at: now.toISOString() });
    await db.storage
      .from(INTAKE_BUCKET)
      .upload(senderPathFor(path), new TextEncoder().encode(note), { contentType: "application/json", upsert: true });
  }
  return { ok: true, data: { path } };
}

/** Who sent each photo, read back from the sidecars. */
async function sendersByPhoto(db: NonNullable<ReturnType<typeof createServiceClient>>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const listed = await db.storage.from(INTAKE_BUCKET).list(SENDER_PREFIX, { limit: LIST_CAP });
  if (listed.error) return out;
  const names = ((listed.data ?? []) as Listed[]).filter((f) => f.name.endsWith(".json")).map((f) => f.name);
  await Promise.all(
    names.map(async (name) => {
      try {
        const got = await db.storage.from(INTAKE_BUCKET).download(`${SENDER_PREFIX}/${name}`);
        if (got.error || !got.data) return;
        const parsed = JSON.parse(await got.data.text()) as { by?: unknown };
        if (typeof parsed.by === "string" && parsed.by) out.set(name.replace(/\.json$/, ""), parsed.by);
      } catch {
        // A sidecar we cannot read means an unattributed photo, not a failure.
      }
    }),
  );
  return out;
}

export async function readDraft(path: string): Promise<MobileResult<Draft>> {
  if (!isIntakePath(path, DRAFT_PREFIX)) return { ok: false, error: "not_found" };
  const db = createServiceClient();
  if (!db) return { ok: false, error: "unavailable" };
  const got = await db.storage.from(INTAKE_BUCKET).download(path);
  if (got.error || !got.data) return { ok: false, error: "not_found" };
  const text = await got.data.text();
  if (text.length > DRAFT_MAX_BYTES) return { ok: false, error: "too_big" };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "bad_json" };
  }
  const parsed = parseDraft(raw);
  return parsed.ok ? { ok: true, data: parsed.value } : { ok: false, error: parsed.error };
}

export type ApplyOutcome = {
  partId: string;
  created: boolean;
  name: string | null;
  qty: number;
  /** Fields from the draft that were written onto the new part. */
  enriched: string[];
};

/**
 * Turn one draft into a part on the shelf.
 *
 * The count comes from the owner, never from the draft: Claude's
 * `suggestedQty` is only what the packaging seemed to say, and the app shows
 * it as a default the owner can overwrite. The write runs as the owner (the
 * database checks auth.uid(); see lib/supabase/as-user.ts) and goes through
 * applyShelfUnits, so this adds no new way to put something on the shelf —
 * only a new way to describe it first.
 */
export async function applyDraft(
  draftPath: string,
  qtyRaw: unknown,
  accessToken: string,
  now: Date,
): Promise<MobileResult<ApplyOutcome>> {
  const read = await readDraft(draftPath);
  if (!read.ok) return read;
  const draft = read.data;

  const req = draftToAddStock(draft, qtyRaw, now);
  if (!req.ok) return { ok: false, error: req.error };

  const db = createUserClient(accessToken);
  if (!db) return { ok: false, error: "unavailable" };

  let partId: string;
  let created = false;
  let name: string | null = null;

  if ("partId" in req.value) {
    const found = await db.from("parts").select("id,name").eq("id", req.value.partId).maybeSingle();
    if (found.error) return { ok: false, error: "unavailable" };
    if (!found.data) return { ok: false, error: "not_found" };
    partId = found.data.id as string;
    name = (found.data.name as string | null) ?? null;
  } else {
    const ins = await db.from("parts").insert(newPartRow(req.value.newPart, now)).select("id,name").single();
    if (ins.error || !ins.data) return { ok: false, error: ins.error?.message ?? "unavailable" };
    partId = ins.data.id as string;
    name = (ins.data.name as string | null) ?? null;
    created = true;
  }

  // The description, the Arabic name, the tags and the specs Claude read off
  // the photo. Only on a part we just created: never overwrite what the owner
  // has already written on an existing product.
  const extras = created ? draftExtras(draft) : {};
  const enriched = Object.keys(extras);
  if (enriched.length) {
    const patched = await db.from("parts").update(extras).eq("id", partId);
    // Worth knowing, not worth failing the add for: the part and its count are
    // already correct and the owner can type the rest on the website.
    if (patched.error) enriched.length = 0;
  }

  const shelf = await applyShelfUnits(db as never, partId, req.value.qty);
  if ("error" in shelf) return { ok: false, error: shelf.error };

  await archiveDraft(draftPath);
  return { ok: true, data: { partId, created, name, qty: req.value.qty, enriched } };
}

/**
 * The draft of a part that now exists moves to done/ and its photo stays where
 * it is. Nothing is deleted: if the owner adds the wrong thing, the picture and
 * what Claude said about it are both still there.
 */
async function archiveDraft(draftPath: string): Promise<void> {
  const db = createServiceClient();
  if (!db) return;
  const base = draftPath.split("/").pop() ?? "";
  await db.storage.from(INTAKE_BUCKET).move(draftPath, `${DONE_PREFIX}/${base}`);
}

/**
 * Throw a draft away without creating anything (Claude got it wrong, or the
 * photo was a mistake). The photo goes too: it is the thing that would
 * otherwise come back as "waiting" forever.
 */
export async function discardDraft(draftPath: string): Promise<MobileResult<{ removed: string[] }>> {
  const read = await readDraft(draftPath);
  const db = createServiceClient();
  if (!db) return { ok: false, error: "unavailable" };
  const paths = [draftPath, ...(read.ok ? [read.data.photo, senderPathFor(read.data.photo)] : [])];
  const del = await db.storage.from(INTAKE_BUCKET).remove(paths);
  if (del.error) return { ok: false, error: "unavailable" };
  return { ok: true, data: { removed: paths } };
}

/** Drop one photo nobody has drafted yet (a blurry shot, a duplicate). */
export async function discardPhoto(path: string): Promise<MobileResult<{ removed: string[] }>> {
  if (!isIntakePath(path, INBOX_PREFIX)) return { ok: false, error: "not_found" };
  const db = createServiceClient();
  if (!db) return { ok: false, error: "unavailable" };
  const del = await db.storage.from(INTAKE_BUCKET).remove([path, draftPathFor(path), senderPathFor(path)]);
  if (del.error) return { ok: false, error: "unavailable" };
  return { ok: true, data: { removed: [path] } };
}
