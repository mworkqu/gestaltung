import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { arrivalBase, csvLine, CSV_HEADER, isArrivalBase, isJpeg, parseArrivalNote, parseRecord, parseWhere, type ArrivalRecord } from "./arrivals";
import { listArrivals, readArrivalPhoto, saveArrival } from "./arrivals-server";

// 23:32 in Doha on 1 December.
const NOW = new Date("2026-12-01T20:32:00Z");

const note = (q: string) => parseArrivalNote(new URLSearchParams(q));

const record = (over: Partial<ArrivalRecord> = {}): ArrivalRecord => ({
  version: 1,
  photo: "2026-12-01-2332-7f3a.jpg",
  name: "Servo motor",
  condition: "used",
  qty: 3,
  comment: null,
  by: "staff@example.com",
  at: "2026-12-01T20:32:00.000Z",
  ...over,
});

const jpeg = () => {
  const bytes = new Uint8Array(200);
  bytes.set([0xff, 0xd8, 0xff, 0xe0]);
  return bytes;
};

describe("the note beside a photo", () => {
  it("reads condition, count, name and comment", () => {
    expect(note("condition=damaged&qty=2&name=%20Servo%20&comment=box%20torn%0Aone%20missing")).toEqual({
      ok: true,
      value: { name: "Servo", condition: "damaged", qty: 2, comment: "box torn one missing" },
    });
  });

  it("name and comment are optional", () => {
    expect(note("condition=new&qty=1")).toEqual({ ok: true, value: { name: null, condition: "new", qty: 1, comment: null } });
  });

  it("refuses an unknown condition and a count that is not at least one", () => {
    expect(note("condition=broken&qty=1")).toEqual({ ok: false, error: "condition" });
    expect(note("qty=1")).toEqual({ ok: false, error: "condition" });
    expect(note("condition=new&qty=0")).toEqual({ ok: false, error: "qty" });
    expect(note("condition=new&qty=1.5")).toEqual({ ok: false, error: "qty" });
    expect(note("condition=new")).toEqual({ ok: false, error: "qty" });
  });

  it("caps a long comment", () => {
    const res = note(`condition=new&qty=1&comment=${"x".repeat(900)}`);
    expect(res.ok && res.value.comment?.length).toBe(500);
  });
});

describe("the place a photo was taken", () => {
  it("is read when shared, to about a metre", () => {
    expect(note("condition=new&qty=1&lat=25.2854512&lon=51.5310398&acc=11.6")).toEqual({
      ok: true,
      value: { name: null, condition: "new", qty: 1, comment: null, where: { lat: 25.28545, lon: 51.53104, accuracy: 12 } },
    });
  });

  it("is simply absent when not shared, or when it is not a real place", () => {
    for (const q of ["", "&lat=25.2", "&lat=abc&lon=51", "&lat=95&lon=51", "&lat=25&lon=200", "&lat=0&lon=0", "&lat=&lon="]) {
      const parsed = note(`condition=new&qty=1${q}`);
      expect(parsed.ok && "where" in parsed.value).toBe(false);
    }
    expect(parseWhere(25.2, 51.5, "x")).toEqual({ lat: 25.2, lon: 51.5, accuracy: null });
  });

  it("survives the note file", () => {
    const where = { lat: 25.28545, lon: 51.53104, accuracy: 12 };
    expect(parseRecord(JSON.parse(JSON.stringify(record({ where }))))?.where).toEqual(where);
    expect(parseRecord({ ...record(), where: { lat: "north", lon: 51 } })?.where).toBeUndefined();
  });
});

describe("names and files", () => {
  it("names an arrival by the Qatar date and time", () => {
    expect(arrivalBase(NOW, "7F3a!!xx9")).toBe("2026-12-01-2332-7f3axx");
    expect(arrivalBase(new Date("2026-12-01T21:05:00Z"), "")).toBe("2026-12-02-0005-x");
  });

  it("recognises only names it made", () => {
    expect(isArrivalBase("2026-12-01-2332-7f3axx")).toBe(true);
    expect(isArrivalBase("../2026-12-01-2332-7f3axx")).toBe(false);
    expect(isArrivalBase("list")).toBe(false);
  });

  it("tells a JPEG from something that only claims to be one", () => {
    expect(isJpeg(jpeg())).toBe(true);
    expect(isJpeg(new Uint8Array(200))).toBe(false);
    expect(isJpeg(new Uint8Array([0xff, 0xd8, 0xff]))).toBe(false);
  });
});

describe("the list", () => {
  it("writes one line per item", () => {
    expect(CSV_HEADER).toBe("when,photo,name,condition,count,comment,employee,where");
    expect(csvLine(record())).toBe("2026-12-01T20:32:00.000Z,2026-12-01-2332-7f3a.jpg,Servo motor,used,3,,staff@example.com,");
    expect(csvLine(record({ where: { lat: 25.28545, lon: 51.53104, accuracy: 12 } }))).toMatch(/,staff@example\.com,25\.28545 51\.53104$/);
  });

  it("quotes commas and quotes, and defuses a formula", () => {
    expect(csvLine(record({ name: 'M3, 10 mm "long"', comment: "=HYPERLINK(1)" }))).toContain('"M3, 10 mm ""long""",used,3,\'=HYPERLINK(1),');
  });

  it("reads a note back and refuses what is not one", () => {
    expect(parseRecord(JSON.parse(JSON.stringify(record())))).toEqual(record());
    expect(parseRecord({ ...record(), condition: "broken" })).toBeNull();
    expect(parseRecord({ ...record(), photo: "../../etc/passwd" })).toBeNull();
    expect(parseRecord(null)).toBeNull();
  });
});

describe("the folder", () => {
  let dir = "";
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("saves the photo, its note and a line in the list, and reads them back newest first", async () => {
    dir = await mkdtemp(join(tmpdir(), "arrivals-"));
    const folder = join(dir, "not-made-yet");

    const first = await saveArrival(jpeg(), { name: "Servo", condition: "used", qty: 3, comment: null }, "a@example.com", NOW, folder);
    const second = await saveArrival(
      jpeg(),
      { name: null, condition: "damaged", qty: 1, comment: "box torn" },
      "b@example.com",
      new Date(NOW.getTime() + 60_000),
      folder,
    );
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;

    const files = (await readdir(folder)).sort();
    expect(files).toHaveLength(5);
    expect(files).toContain("list.csv");
    expect(files).toContain(first.data.photo);
    expect((await readFile(join(folder, first.data.photo))).byteLength).toBe(200);

    const list = (await readFile(join(folder, "list.csv"), "utf8")).trimEnd().split("\n");
    expect(list).toHaveLength(3);
    expect(list[0]).toBe(CSV_HEADER);
    expect(list[2]).toContain(",damaged,1,box torn,b@example.com");

    const back = await listArrivals(30, folder);
    expect(back.ok && back.data.map((r) => r.by)).toEqual(["b@example.com", "a@example.com"]);
  });

  it("gives a photo back by its name, and nothing for a name it did not make", async () => {
    dir = await mkdtemp(join(tmpdir(), "arrivals-"));
    const saved = await saveArrival(jpeg(), { name: null, condition: "new", qty: 1, comment: null }, "a@example.com", NOW, dir);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;

    expect((await readArrivalPhoto(saved.data.photo, dir))?.byteLength).toBe(200);
    expect(await readArrivalPhoto("2026-12-01-1432-nope.jpg", dir)).toBeNull();
    expect(await readArrivalPhoto("../list.csv", dir)).toBeNull();
    expect(await readArrivalPhoto("list.csv", dir)).toBeNull();
    expect(await readArrivalPhoto(saved.data.photo.replace(".jpg", ".json"), dir)).toBeNull();
  });

  it("a folder that is not there is an empty list, not an error", async () => {
    expect(await listArrivals(30, join(tmpdir(), "arrivals-never-made"))).toEqual({ ok: true, data: [] });
  });
});
