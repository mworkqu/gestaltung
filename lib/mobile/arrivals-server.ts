// Writing an arrival into the folder on the Mac that serves the site, and
// reading the folder back. What a file is called and what goes in it is decided
// in lib/mobile/arrivals.ts; this file only touches the disk.

import { appendFile, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { arrivalBase, csvLine, CSV_HEADER, isArrivalBase, parseRecord, type ArrivalNote, type ArrivalRecord } from "./arrivals";

type Result<T> = { ok: true; data: T } | { ok: false; error: "unavailable" };

/**
 * Where arrivals are kept. `~/GestaltungArrivals` unless ARRIVALS_DIR says
 * otherwise. It sits directly in the home folder on purpose: macOS asks for
 * permission before a background server may write to Desktop or Documents,
 * and nobody is there to answer.
 *
 * The owner moves this folder to a USB drive when it grows; the next photo
 * simply makes a new one, with a new list.
 */
export function arrivalsDir(): string {
  return process.env.ARRIVALS_DIR?.trim() || join(homedir(), "GestaltungArrivals");
}

export async function saveArrival(
  photo: Uint8Array,
  note: ArrivalNote,
  by: string,
  now: Date,
  dir: string = arrivalsDir(),
): Promise<Result<ArrivalRecord>> {
  const base = arrivalBase(now, Math.random().toString(36).slice(2, 10));
  const record: ArrivalRecord = { version: 1, photo: `${base}.jpg`, ...note, by, at: now.toISOString() };
  try {
    await mkdir(dir, { recursive: true });
    // `wx`: never write over a photo that is already there.
    await writeFile(join(dir, record.photo), photo, { flag: "wx" });
    await writeFile(join(dir, `${base}.json`), `${JSON.stringify(record, null, 2)}\n`, { flag: "wx" });

    const list = join(dir, "list.csv");
    const fresh = await stat(list).then(
      () => false,
      () => true,
    );
    await appendFile(list, `${fresh ? `${CSV_HEADER}\n` : ""}${csvLine(record)}\n`);
  } catch (err) {
    console.error("[mobile/arrivals] save failed:", err instanceof Error ? err.message : err);
    return { ok: false, error: "unavailable" };
  }
  return { ok: true, data: record };
}

/**
 * One photo back out of the folder, for the app to show beside its line.
 * `name` is the `photo` of a record; anything that is not a name we made is
 * "not found", so a request can never reach outside the folder.
 */
export async function readArrivalPhoto(name: string, dir: string = arrivalsDir()): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!name.endsWith(".jpg") || !isArrivalBase(name.slice(0, -4))) return null;
  try {
    return new Uint8Array(await readFile(join(dir, name)));
  } catch {
    // Not there: never sent, or the folder has gone to the USB drive.
    return null;
  }
}

/** The newest arrivals still in the folder, newest first. */
export async function listArrivals(limit = 30, dir: string = arrivalsDir()): Promise<Result<ArrivalRecord[]>> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    // No folder yet (or it has just gone to the USB drive) is an empty list.
    return { ok: true, data: [] };
  }
  // The names start with the date and time, so sorting them sorts by arrival.
  const notes = names
    .filter((n) => n.endsWith(".json") && isArrivalBase(n.slice(0, -5)))
    .sort()
    .reverse()
    .slice(0, limit);

  const out: ArrivalRecord[] = [];
  for (const name of notes) {
    try {
      const record = parseRecord(JSON.parse(await readFile(join(dir, name), "utf8")));
      if (record) out.push(record);
    } catch {
      // A note edited by hand into something unreadable must not hide the rest.
    }
  }
  return { ok: true, data: out };
}
