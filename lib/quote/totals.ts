// Quote arithmetic, payment terms, numbering and validity. Pure, so the staff
// editor's live total, the client page and the tests all agree with the
// database (project_quote_total / send_project_quote in 0117).

import { round2 } from "@/lib/format/money";
import type { Locale } from "@/lib/locale";

import type { QuoteStatus } from "./schema";

type Line = { qty: number; unit_qar: number };

/** One line's amount, rounded to 2 dp (same rule as project_quote_total()). */
export function lineAmount(line: Line): number {
  return round2(line.qty * line.unit_qar);
}

/** The sum of the rounded line amounts. */
export function quoteTotal(lines: Line[]): number {
  return round2(lines.reduce((sum, l) => sum + lineAmount(l), 0));
}

/** Below this total the client pays once, in full; from it on, half to start and half on delivery. */
export const FULL_PAYMENT_BELOW_QAR = 1000;

export type PaymentPlan = { kind: "full"; now: number } | { kind: "split"; start: number; delivery: number };

export function paymentPlan(total: number): PaymentPlan {
  if (total < FULL_PAYMENT_BELOW_QAR) return { kind: "full", now: round2(total) };
  const start = round2(total / 2);
  return { kind: "split", start, delivery: round2(total - start) };
}

export const QUOTE_VALID_DAYS = 14;

/** "GS360-Q-2026-0007"; past 9999 the sequence simply grows. */
export function formatQuoteNumber(year: number, seq: number): string {
  return `GS360-Q-${year}-${seq < 10000 ? String(seq).padStart(4, "0") : String(seq)}`;
}

export const QUOTE_NUMBER_RE = /^GS360-Q-\d{4}-\d{4,}$/;

export type QuoteState = "draft" | "valid" | "expired" | "accepted";

/** What the client can do with the quote right now. */
export function quoteState(q: { status: QuoteStatus; validUntil: string | null }, now: number): QuoteState {
  if (q.status === "accepted") return "accepted";
  if (q.status === "draft") return "draft";
  if (!q.validUntil) return "expired";
  return Date.parse(q.validUntil) >= now ? "valid" : "expired";
}

/** Whole days left before it expires (0 on the last day), null when not valid. */
export function daysLeft(validUntil: string | null, now: number): number | null {
  if (!validUntil) return null;
  const ms = Date.parse(validUntil) - now;
  return ms < 0 ? null : Math.floor(ms / 86_400_000);
}

/**
 * Money on the quote: thousands separators and Latin digits in both languages
 * ("QAR 1,250" / "1,250 ر.ق"), decimals only when there are any.
 */
export function formatQuoteQar(n: number, locale: Locale): string {
  const whole = Number.isInteger(round2(n));
  const amount = round2(n).toLocaleString("en-US", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return locale === "ar" ? `${amount} ر.ق` : `QAR ${amount}`;
}

/** A staff price field ("1,250.5", "1250") → number, or null when it is not a price. */
export function parseQarInput(raw: string): number | null {
  const t = raw.trim().replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n <= 1_000_000 ? n : null;
}

/** A staff quantity field → whole number 1-9999, or null. */
export function parseQtyInput(raw: string): number | null {
  const t = raw.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= 9999 ? n : null;
}
