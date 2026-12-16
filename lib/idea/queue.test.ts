import { describe, expect, it } from "vitest";

import { buildable, freeReadyAt, imagePaths, paymentOn, pickNext, type QueueRow } from "./queue";

const NOW = Date.parse("2026-12-17T12:00:00Z");
const h = (n: number) => new Date(NOW - n * 3600 * 1000).toISOString();
const row = (o: Partial<QueueRow>): QueueRow => ({ id: "x", attempts: 0, answered_at: h(1), ...o });

describe("payment switch", () => {
  it("is on only for {enabled: true}", () => {
    expect(paymentOn({ enabled: true })).toBe(true);
    expect(paymentOn({ enabled: "true" })).toBe(false);
    expect(paymentOn(null)).toBe(false);
  });
});

describe("buildable", () => {
  it("switch off: every answered page at once", () => {
    expect(buildable(row({}), false, NOW)).toBe(true);
  });
  it("switch on: free waits 24 hours, paid goes at once", () => {
    expect(buildable(row({ answered_at: h(23) }), true, NOW)).toBe(false);
    expect(buildable(row({ answered_at: h(25) }), true, NOW)).toBe(true);
    expect(buildable(row({ answered_at: h(1), paid_at: h(0.1) }), true, NOW)).toBe(true);
  });
  it("a page put back waits for retry_at", () => {
    expect(buildable(row({ retry_at: new Date(NOW + 60000).toISOString() }), false, NOW)).toBe(false);
    expect(buildable(row({ retry_at: h(0.1) }), false, NOW)).toBe(true);
  });
  it("free time is answers + 24 h", () => {
    expect(freeReadyAt("2026-12-17T10:00:00Z")?.toISOString()).toBe("2026-12-18T10:00:00.000Z");
    expect(freeReadyAt(null)).toBeNull();
  });
});

describe("pickNext", () => {
  it("paid first, then the oldest answers", () => {
    const rows = [row({ id: "old", answered_at: h(30) }), row({ id: "paid", answered_at: h(1), paid_at: h(0.5) }), row({ id: "new", answered_at: h(26) })];
    expect(pickNext(rows, true, NOW)?.id).toBe("paid");
    expect(pickNext(rows.filter((r) => r.id !== "paid"), true, NOW)?.id).toBe("old");
    expect(pickNext([row({ answered_at: h(2) })], true, NOW)).toBeNull();
  });
});

describe("imagePaths", () => {
  const id = "0f8fad5b-d9cb-469f-a165-70867728950e";
  it("takes image attachments from the file list only", () => {
    const msg = `Project request: project brief, 3 files attached\nFiles:\n- quote-uploads/${id}/shelf.JPG\n- quote-uploads/${id}/spec.pdf\n- quote-uploads/${id}/IMG_1.heic\n\nNotes:\n- quote-uploads/${id}/fake.png`;
    expect(imagePaths(msg)).toEqual([`${id}/shelf.JPG`, `${id}/IMG_1.heic`]);
  });
  it("no files, nothing", () => {
    expect(imagePaths("Notes:\nPROJECT BRIEF")).toEqual([]);
  });
});
