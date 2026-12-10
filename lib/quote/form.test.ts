import { describe, expect, it } from "vitest";

import { formFromQuote, lineFromForm, quoteFromForm, type QuoteForm } from "./form";
import { readPublicQuote, readQuoteLines } from "./schema";

const line = (item_en: string, item_ar: string, qty: string, unit: string) => ({ item_en, item_ar, qty, unit });

const base: QuoteForm = {
  titleEn: "Small helper robot",
  titleAr: "روبوت مساعد صغير",
  deliveryEn: "about 3 weeks",
  deliveryAr: "3 أسابيع تقريبًا",
  lines: [line("Design", "التصميم", "1", "1,200"), line("", "", "", ""), line("Parts", "القطع", "2", "150.5")],
};

describe("quoteFromForm", () => {
  it("skips blank lines and parses the rest", () => {
    const r = quoteFromForm(base, true);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lines).toEqual([
      { item_en: "Design", item_ar: "التصميم", qty: 1, unit_qar: 1200 },
      { item_en: "Parts", item_ar: "القطع", qty: 2, unit_qar: 150.5 },
    ]);
  });

  it("names the broken cells of a half-filled line", () => {
    const r = quoteFromForm({ ...base, lines: [line("Design", "", "x", "10")] }, false);
    expect(r).toEqual({ ok: false, problems: [{ line: 0, field: "item_ar" }, { line: 0, field: "qty" }] });
  });

  it("a draft may lack title and delivery; sending may not", () => {
    const draft = { ...base, titleAr: "", deliveryEn: "", lines: [] };
    expect(quoteFromForm(draft, false).ok).toBe(true);
    const sent = quoteFromForm(draft, true);
    expect(sent.ok).toBe(false);
    if (!sent.ok) expect(sent.problems).toEqual(["title", "delivery", "lines"]);
  });

  it("refuses to send a zero total", () => {
    const r = quoteFromForm({ ...base, lines: [line("Free check", "فحص", "1", "0")] }, true);
    expect(r).toEqual({ ok: false, problems: ["lines"] });
  });

  it("round-trips through formFromQuote", () => {
    const r = quoteFromForm(base, true);
    if (!r.ok) throw new Error("expected ok");
    const back = formFromQuote({ title_en: r.title.en, title_ar: r.title.ar, delivery_en: r.delivery.en, delivery_ar: r.delivery.ar, lines: r.lines });
    expect(quoteFromForm(back, true)).toEqual(r);
  });

  it("lineFromForm is null while a line is incomplete", () => {
    expect(lineFromForm(line("A", "ب", "1", ""))).toBeNull();
    expect(lineFromForm(line("A", "ب", "2", "5"))).toEqual({ item_en: "A", item_ar: "ب", qty: 2, unit_qar: 5 });
  });
});

describe("stored quote readers", () => {
  it("drops malformed lines instead of throwing", () => {
    expect(readQuoteLines([{ item_en: "A", item_ar: "ب", qty: 1, unit_qar: 5 }, { item_en: "x" }, "nope"])).toHaveLength(1);
    expect(readQuoteLines(null)).toEqual([]);
  });

  it("reads quote_by_token() output", () => {
    const q = readPublicQuote({
      number: "GS360-Q-2026-0001",
      status: "sent",
      title_en: "Robot",
      title_ar: "روبوت",
      lines: [{ item_en: "A", item_ar: "ب", qty: 1, unit_qar: 5 }],
      total: "5.00",
      delivery_en: "2 weeks",
      delivery_ar: "أسبوعان",
      sent_at: "2026-12-10T10:00:00Z",
      valid_until: "2026-12-24T10:00:00Z",
      expired: false,
      accepted_at: null,
      accepted_name: null,
    });
    expect(q?.total).toBe(5);
    expect(q?.lines).toHaveLength(1);
    expect(readPublicQuote(null)).toBeNull();
  });
});
