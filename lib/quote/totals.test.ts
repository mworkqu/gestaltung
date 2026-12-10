import { describe, expect, it } from "vitest";

import {
  daysLeft,
  formatQuoteNumber,
  formatQuoteQar,
  FULL_PAYMENT_BELOW_QAR,
  lineAmount,
  parseQarInput,
  parseQtyInput,
  paymentPlan,
  QUOTE_NUMBER_RE,
  quoteState,
  quoteTotal,
} from "./totals";

describe("quote totals", () => {
  it("rounds each line, then sums", () => {
    expect(lineAmount({ qty: 3, unit_qar: 0.335 })).toBe(1.01);
    expect(quoteTotal([{ qty: 3, unit_qar: 0.335 }, { qty: 2, unit_qar: 450 }])).toBe(901.01);
    expect(quoteTotal([])).toBe(0);
  });

  it("splits 50/50 from QAR 1,000, full payment below", () => {
    expect(FULL_PAYMENT_BELOW_QAR).toBe(1000);
    expect(paymentPlan(999.99)).toEqual({ kind: "full", now: 999.99 });
    expect(paymentPlan(1000)).toEqual({ kind: "split", start: 500, delivery: 500 });
    // An odd cent goes to delivery so the two parts always add up.
    expect(paymentPlan(1000.01)).toEqual({ kind: "split", start: 500.01, delivery: 500 });
    const p = paymentPlan(4321.15);
    expect(p.kind === "split" && Math.round((p.start + p.delivery) * 100) / 100).toBe(4321.15);
  });
});

describe("quote number", () => {
  it("pads the per-year sequence to four digits", () => {
    expect(formatQuoteNumber(2026, 7)).toBe("GS360-Q-2026-0007");
    expect(formatQuoteNumber(2026, 1234)).toBe("GS360-Q-2026-1234");
    expect(formatQuoteNumber(2027, 12345)).toBe("GS360-Q-2027-12345");
    expect(QUOTE_NUMBER_RE.test(formatQuoteNumber(2026, 1))).toBe(true);
    expect(QUOTE_NUMBER_RE.test("GS360-Q-2026-0xx")).toBe(false);
  });
});

describe("validity", () => {
  const now = Date.parse("2026-12-10T10:00:00Z");
  it("valid until the moment it expires, then expired", () => {
    expect(quoteState({ status: "sent", validUntil: "2026-12-24T10:00:00Z" }, now)).toBe("valid");
    expect(quoteState({ status: "sent", validUntil: "2026-12-10T10:00:00Z" }, now)).toBe("valid");
    expect(quoteState({ status: "sent", validUntil: "2026-12-10T09:59:59Z" }, now)).toBe("expired");
    expect(quoteState({ status: "sent", validUntil: null }, now)).toBe("expired");
  });
  it("accepted and draft win over the date", () => {
    expect(quoteState({ status: "accepted", validUntil: "2020-01-01T00:00:00Z" }, now)).toBe("accepted");
    expect(quoteState({ status: "draft", validUntil: "2030-01-01T00:00:00Z" }, now)).toBe("draft");
  });
  it("counts whole days left", () => {
    expect(daysLeft("2026-12-24T10:00:00Z", now)).toBe(14);
    expect(daysLeft("2026-12-10T12:00:00Z", now)).toBe(0);
    expect(daysLeft("2026-12-09T12:00:00Z", now)).toBeNull();
  });
});

describe("formatting and input", () => {
  it("formats QAR with separators and Latin digits in both languages", () => {
    expect(formatQuoteQar(1250, "en")).toBe("QAR 1,250");
    expect(formatQuoteQar(1250.5, "en")).toBe("QAR 1,250.50");
    expect(formatQuoteQar(1250, "ar")).toBe("1,250 ر.ق");
  });
  it("parses staff price and quantity fields", () => {
    expect(parseQarInput("1,250.5")).toBe(1250.5);
    expect(parseQarInput("0")).toBe(0);
    expect(parseQarInput("12.345")).toBeNull();
    expect(parseQarInput("-5")).toBeNull();
    expect(parseQarInput("2000000")).toBeNull();
    expect(parseQtyInput("3")).toBe(3);
    expect(parseQtyInput("0")).toBeNull();
    expect(parseQtyInput("1.5")).toBeNull();
  });
});
