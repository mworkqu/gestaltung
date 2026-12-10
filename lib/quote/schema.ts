// A line-item quote (migration 0117, project_quotes.lines): up to 8 lines of
// {item_en, item_ar, qty, unit_qar}. Pure: zod and plain data only. The same
// limits are checked again by send_project_quote() in the database.

import { z } from "zod";

export const QUOTE_LIMITS = {
  linesMin: 1,
  /** The quote mockup is written for 4 to 8 lines; the staff form suggests that range. */
  linesSuggestedMin: 4,
  linesMax: 8,
  qtyMax: 9999,
  unitMax: 1_000_000,
  totalMax: 1_000_000,
  itemMax: 120,
  deliveryMax: 80,
  titleMax: 120,
} as const;

export const quoteLineSchema = z.object({
  item_en: z.string().trim().min(1).max(QUOTE_LIMITS.itemMax),
  item_ar: z.string().trim().min(1).max(QUOTE_LIMITS.itemMax),
  qty: z.number().int().min(1).max(QUOTE_LIMITS.qtyMax),
  unit_qar: z.number().min(0).max(QUOTE_LIMITS.unitMax),
});

export type QuoteLine = z.infer<typeof quoteLineSchema>;

/** Stored jsonb → lines; drops anything that does not parse (never throws). */
export function readQuoteLines(value: unknown): QuoteLine[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v) => {
    const r = quoteLineSchema.safeParse(v);
    return r.success ? [r.data] : [];
  });
}

export type QuoteStatus = "draft" | "sent" | "accepted";

/** What quote_by_token() returns (0117), parsed. */
export const publicQuoteSchema = z.object({
  number: z.string(),
  status: z.enum(["draft", "sent", "accepted"]),
  title_en: z.string(),
  title_ar: z.string(),
  lines: z.unknown(),
  total: z.coerce.number(),
  delivery_en: z.string(),
  delivery_ar: z.string(),
  sent_at: z.string().nullable(),
  valid_until: z.string().nullable(),
  expired: z.boolean(),
  accepted_at: z.string().nullable(),
  accepted_name: z.string().nullable(),
});

export type PublicQuote = Omit<z.infer<typeof publicQuoteSchema>, "lines"> & { lines: QuoteLine[] };

export function readPublicQuote(value: unknown): PublicQuote | null {
  const r = publicQuoteSchema.safeParse(value);
  if (!r.success) return null;
  return { ...r.data, lines: readQuoteLines(r.data.lines) };
}
