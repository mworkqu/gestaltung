import { describe, expect, it } from "vitest";

import {
  buildIntake,
  groupPhotos,
  senderLabel,
  draftExtras,
  draftPathFor,
  draftToAddStock,
  isIntakePath,
  parseDraft,
  photoPath,
  type Draft,
  type DraftFile,
  type InboxPhoto,
} from "./intake";

const NOW = new Date("2026-11-30T20:00:00Z");

const draft = (over: Partial<Draft> = {}): Draft => ({
  version: 1,
  photo: "inbox/2026-11-30-7f3a.jpg",
  title: "Blue PLA filament",
  confidence: "high",
  at: "2026-11-30T20:00:00.000Z",
  newPart: { name: "Bambu PLA Basic 1 kg — Blue" },
  ...over,
});

describe("photo paths", () => {
  it("names a photo by the day and a tag", () => {
    expect(photoPath("image/jpeg", NOW, "7F3a!!xx9")).toBe("inbox/2026-11-30-7f3axx9.jpg");
    expect(photoPath("image/heic", NOW, "")).toBe("inbox/2026-11-30-x.heic");
  });

  it("the draft sits beside the photo under the same name", () => {
    expect(draftPathFor("inbox/2026-11-30-7f3a.jpg")).toBe("drafts/2026-11-30-7f3a.json");
    expect(draftPathFor("inbox/a.heic")).toBe("drafts/a.json");
  });

  it("refuses anything that is not a plain name in the right folder", () => {
    expect(isIntakePath("inbox/a.jpg", "inbox")).toBe(true);
    expect(isIntakePath("inbox/../../secret", "inbox")).toBe(false);
    expect(isIntakePath("inbox/a/b.jpg", "inbox")).toBe(false);
    expect(isIntakePath("drafts/a.json", "inbox")).toBe(false);
    expect(isIntakePath("/inbox/a.jpg", "inbox")).toBe(false);
    expect(isIntakePath(42, "inbox")).toBe(false);
  });
});

describe("parseDraft", () => {
  it("takes a full draft and keeps every field", () => {
    const r = parseDraft({
      version: 1,
      photo: "inbox/2026-11-30-7f3a.jpg",
      title: "Blue PLA filament",
      newPart: {
        name: "Bambu PLA Basic 1 kg — Blue",
        nameAr: "خيط طباعة",
        sku: "BAMBU-PLA-BLUE",
        category: "filament",
        unitPrice: 85,
        description: "1 kg spool, 1.75 mm.",
        tags: ["pla", "1.75mm"],
        specs: { diameter: "1.75 mm", weight: 1000 },
      },
      confidence: "high",
      questions: ["Is this the matte or the basic finish?"],
      notes: "Label reads 1.75 mm.",
      suggestedQty: 3,
      at: "2026-11-30T20:00:00.000Z",
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.value.newPart?.unitPrice).toBe(85);
    expect(r.value.newPart?.specs).toEqual({ diameter: "1.75 mm", weight: "1000" });
    expect(r.value.questions).toEqual(["Is this the matte or the basic finish?"]);
    expect(r.value.suggestedQty).toBe(3);
  });

  it("takes a draft that points at a part we already stock", () => {
    const r = parseDraft({
      photo: "inbox/a.jpg",
      existingPartId: "1e057183-6f3a-4e58-9ef3-c2b2d5ff37ce",
      title: "Already in the catalogue",
      confidence: "medium",
    });
    expect(r.ok && r.value.existingPartId).toBe("1e057183-6f3a-4e58-9ef3-c2b2d5ff37ce");
    expect(r.ok && r.value.newPart).toBeUndefined();
  });

  it("refuses a draft that is neither, both, or points outside the inbox", () => {
    expect(parseDraft({ photo: "inbox/a.jpg", confidence: "high" }).ok).toBe(false);
    expect(parseDraft({ photo: "inbox/a.jpg", existingPartId: "nope" }).ok).toBe(false);
    expect(
      parseDraft({ photo: "inbox/a.jpg", existingPartId: "1e057183-6f3a-4e58-9ef3-c2b2d5ff37ce", newPart: { name: "Thing" } }).ok,
    ).toBe(false);
    expect(parseDraft({ photo: "../../etc/passwd", newPart: { name: "Thing" } }).ok).toBe(false);
    expect(parseDraft("nope").ok).toBe(false);
  });

  it("an unknown confidence reads as low, not as high", () => {
    // A hand-edited file should never accidentally look MORE certain.
    const r = parseDraft({ photo: "inbox/a.jpg", newPart: { name: "Thing" }, confidence: "certain" });
    expect(r.ok && r.value.confidence).toBe("low");
  });

  it("drops junk instead of failing on it", () => {
    const r = parseDraft({
      photo: "inbox/a.jpg",
      newPart: { name: "Thing", unitPrice: -5, tags: [1, "", "keep"], specs: { "": "x", k: "" } },
      questions: [],
      suggestedQty: 0,
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.value.newPart?.unitPrice).toBeUndefined();
    expect(r.value.newPart?.tags).toEqual(["keep"]);
    expect(r.value.newPart?.specs).toBeUndefined();
    expect(r.value.questions).toBeUndefined();
    expect(r.value.suggestedQty).toBeUndefined();
  });
});

describe("draftToAddStock", () => {
  it("an existing part is topped up by id", () => {
    const r = draftToAddStock(draft({ existingPartId: "1e057183-6f3a-4e58-9ef3-c2b2d5ff37ce", newPart: undefined }), 4, NOW);
    expect(r.ok && r.value).toEqual({ partId: "1e057183-6f3a-4e58-9ef3-c2b2d5ff37ce", qty: 4 });
  });

  it("a new part gets a SKU and a category even when the draft gave none", () => {
    const r = draftToAddStock(draft(), 2, NOW);
    if (!r.ok) throw new Error(r.error);
    if (!("newPart" in r.value)) throw new Error("expected a new part");
    expect(r.value.newPart.category).toBe("other");
    expect(r.value.newPart.unitPrice).toBe(0);
    expect(r.value.newPart.sku).toMatch(/^OWN-BAMBU-PLA-BASIC-1/);
    expect(r.value.qty).toBe(2);
  });

  it("refuses a count that is not a count", () => {
    expect(draftToAddStock(draft(), "many", NOW)).toEqual({ ok: false, error: "qty" });
    expect(draftToAddStock(draft(), -1, NOW)).toEqual({ ok: false, error: "qty" });
  });
});

describe("draftExtras", () => {
  it("carries the fields the add-stock path has no room for", () => {
    const d = draft({ newPart: { name: "X", nameAr: "س", description: "d", tags: ["t"], specs: { a: "b" } } });
    expect(draftExtras(d)).toEqual({ name_ar: "س", description: "d", tags: ["t"], specs: { a: "b" } });
  });

  it("is empty for an existing part and for a bare new one", () => {
    expect(draftExtras(draft({ existingPartId: "x", newPart: undefined }))).toEqual({});
    expect(draftExtras(draft({ newPart: { name: "X" } }))).toEqual({});
  });
});

describe("buildIntake", () => {
  const photo = (path: string, at: string, by: string | null = null): InboxPhoto => ({ path, bytes: 100, at, drafted: false, by });
  const file = (photoPath: string, at: string): DraftFile => ({
    path: draftPathFor(photoPath),
    draft: draft({ photo: photoPath, at }),
  });

  it("newest first, and a photo with a draft no longer counts as waiting", () => {
    const view = buildIntake(
      [photo("inbox/a.jpg", "2026-11-28T10:00:00Z"), photo("inbox/b.jpg", "2026-11-30T10:00:00Z")],
      [file("inbox/a.jpg", "2026-11-30T12:00:00Z")],
    );
    expect(view.waiting.map((p) => p.path)).toEqual(["inbox/b.jpg", "inbox/a.jpg"]);
    expect(view.waiting[1].drafted).toBe(true);
    expect(view.totals).toEqual({ waiting: 1, ready: 1 });
  });

  it("an empty inbox is an empty view, not a failure", () => {
    expect(buildIntake([], [])).toEqual({ waiting: [], groups: [], ready: [], totals: { waiting: 0, ready: 0 } });
  });
});

describe("grouping the inbox by person", () => {
  const photo = (path: string, at: string, by: string | null, drafted = false): InboxPhoto => ({
    path,
    bytes: 100,
    at,
    drafted,
    by,
  });

  it("puts whoever sent something most recently first", () => {
    const groups = groupPhotos([
      photo("inbox/a.jpg", "2026-12-01T09:00:00Z", "worker@example.com"),
      photo("inbox/b.jpg", "2026-12-02T09:00:00Z", "newhand@example.com"),
      photo("inbox/c.jpg", "2026-12-02T10:00:00Z", "worker@example.com"),
    ]);
    expect(groups.map((g) => g.by)).toEqual(["worker@example.com", "newhand@example.com"]);
    expect(groups[0].photos).toHaveLength(2);
    expect(groups[0].lastAt).toBe("2026-12-02T10:00:00Z");
  });

  it("counts only what Claude has not described yet", () => {
    const groups = groupPhotos([
      photo("inbox/a.jpg", "2026-12-01T09:00:00Z", "worker@example.com", true),
      photo("inbox/b.jpg", "2026-12-01T10:00:00Z", "worker@example.com", false),
    ]);
    expect(groups[0].waiting).toBe(1);
    expect(groups[0].photos).toHaveLength(2);
  });

  it("keeps photos from before senders were recorded, in their own pile, last", () => {
    const groups = groupPhotos([
      photo("inbox/old.jpg", "2026-12-03T09:00:00Z", null),
      photo("inbox/new.jpg", "2026-12-01T09:00:00Z", "worker@example.com"),
    ]);
    // Newest first would have put the unattributed pile on top; it is history,
    // not someone's work, so it goes last whatever its date.
    expect(groups.map((g) => g.by)).toEqual(["worker@example.com", null]);
    expect(groups[1].label).toBe("Before senders were recorded");
  });

  it("reads a heading off the address", () => {
    expect(senderLabel("new.hand1204@example.com")).toBe("New Hand");
    expect(senderLabel("owner@example.com")).toBe("Owner");
  });

  it("buildIntake exposes the groups beside the flat list", () => {
    const view = buildIntake(
      [photo("inbox/a.jpg", "2026-12-01T09:00:00Z", "worker@example.com"), photo("inbox/b.jpg", "2026-12-02T09:00:00Z", null)],
      [],
    );
    expect(view.waiting).toHaveLength(2);
    expect(view.groups.map((g) => g.label)).toEqual(["Worker", "Before senders were recorded"]);
  });
});
