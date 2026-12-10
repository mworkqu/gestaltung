// The staff quote editor (Dashboard → lead → Quote) as plain strings, and the
// conversion to stored lines. Pure: the card's live total and the server
// action use the same parsing.

import { z } from "zod";

import { QUOTE_LIMITS, type QuoteLine } from "./schema";
import { parseQarInput, parseQtyInput, quoteTotal } from "./totals";

export const quoteFormLineSchema = z.object({
  item_en: z.string().max(400),
  item_ar: z.string().max(400),
  qty: z.string().max(20),
  unit: z.string().max(30),
});

export const quoteFormSchema = z.object({
  titleEn: z.string().max(400),
  titleAr: z.string().max(400),
  deliveryEn: z.string().max(400),
  deliveryAr: z.string().max(400),
  lines: z.array(quoteFormLineSchema).max(QUOTE_LIMITS.linesMax),
});

export type QuoteFormLine = z.infer<typeof quoteFormLineSchema>;
export type QuoteForm = z.infer<typeof quoteFormSchema>;

export type QuoteFormProblem = "title" | "delivery" | "lines" | { line: number; field: "item_en" | "item_ar" | "qty" | "unit" };

export type QuoteFromForm =
  | {
      ok: true;
      title: { en: string; ar: string };
      delivery: { en: string; ar: string };
      lines: QuoteLine[];
    }
  | { ok: false; problems: QuoteFormProblem[] };

const blankLine = (l: QuoteFormLine) => !l.item_en.trim() && !l.item_ar.trim() && !l.qty.trim() && !l.unit.trim();

/** One form line → a stored line, or null while it is incomplete (the live total skips it). */
export function lineFromForm(l: QuoteFormLine): QuoteLine | null {
  const qty = parseQtyInput(l.qty);
  const unit = parseQarInput(l.unit);
  const item_en = l.item_en.trim();
  const item_ar = l.item_ar.trim();
  if (qty === null || unit === null || !item_en || !item_ar) return null;
  if (item_en.length > QUOTE_LIMITS.itemMax || item_ar.length > QUOTE_LIMITS.itemMax) return null;
  return { item_en, item_ar, qty, unit_qar: unit };
}

/**
 * Validate the whole form. A draft may be incomplete except that every line
 * that has anything in it must be a valid line; `forSend` also needs the
 * title, the time to deliver in both languages and at least one line.
 */
export function quoteFromForm(f: QuoteForm, forSend: boolean): QuoteFromForm {
  const problems: QuoteFormProblem[] = [];
  const title = { en: f.titleEn.trim(), ar: f.titleAr.trim() };
  const delivery = { en: f.deliveryEn.trim(), ar: f.deliveryAr.trim() };
  if (title.en.length > QUOTE_LIMITS.titleMax || title.ar.length > QUOTE_LIMITS.titleMax || (forSend && (!title.en || !title.ar)))
    problems.push("title");
  if (
    delivery.en.length > QUOTE_LIMITS.deliveryMax ||
    delivery.ar.length > QUOTE_LIMITS.deliveryMax ||
    (forSend && (!delivery.en || !delivery.ar))
  )
    problems.push("delivery");

  const lines: QuoteLine[] = [];
  f.lines.forEach((l, i) => {
    if (blankLine(l)) return;
    if (!l.item_en.trim() || l.item_en.trim().length > QUOTE_LIMITS.itemMax) problems.push({ line: i, field: "item_en" });
    if (!l.item_ar.trim() || l.item_ar.trim().length > QUOTE_LIMITS.itemMax) problems.push({ line: i, field: "item_ar" });
    if (parseQtyInput(l.qty) === null) problems.push({ line: i, field: "qty" });
    if (parseQarInput(l.unit) === null) problems.push({ line: i, field: "unit" });
    const line = lineFromForm(l);
    if (line) lines.push(line);
  });
  const total = quoteTotal(lines);
  if (
    lines.length > QUOTE_LIMITS.linesMax ||
    total > QUOTE_LIMITS.totalMax ||
    (forSend && (lines.length < QUOTE_LIMITS.linesMin || total <= 0))
  )
    problems.push("lines");

  return problems.length ? { ok: false, problems } : { ok: true, title, delivery, lines };
}

export function formFromQuote(q: {
  title_en: string;
  title_ar: string;
  delivery_en: string;
  delivery_ar: string;
  lines: QuoteLine[];
}): QuoteForm {
  return {
    titleEn: q.title_en,
    titleAr: q.title_ar,
    deliveryEn: q.delivery_en,
    deliveryAr: q.delivery_ar,
    lines: q.lines.map((l) => ({ item_en: l.item_en, item_ar: l.item_ar, qty: String(l.qty), unit: String(l.unit_qar) })),
  };
}
