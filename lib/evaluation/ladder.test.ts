import { describe, expect, it } from "vitest";

import type { Quote } from "@/lib/services/quote";
import { DEFAULT_QUOTE_RULE, type QuoteBreakdown } from "@/lib/studio/request-summary";

import { costLadder, ladderTop } from "./ladder";

const part = (name: string, price: number | null, quantity = 1) => ({ id: name, name, name_ar: name, sku: price === null ? null : name, price_qar: price, quantity });

function breakdown(over: Partial<QuoteBreakdown> = {}): QuoteBreakdown {
  return {
    rule: DEFAULT_QUOTE_RULE,
    printed: [],
    printedGrams: 0,
    gramsQar: 0,
    printQar: 100,
    components: [part("ESP32", 45), part("Servo", 18, 2), part("Odd sensor", null)],
    partsQar: 81,
    subtotalQar: 181,
    estimate: null,
    ...over,
  };
}

const assembly: Quote = { kind: "assembly", lines: [], total_qar: 180, days: 3, components: 8, connections: 20 };

describe("the cost ladder", () => {
  it("starts with the parts the store lists and names the ones we would source", () => {
    const l = costLadder({ breakdown: breakdown(), caseMeasured: false, assembly: null, engineerHourQar: 250 });
    expect(l.rungs[0]).toEqual({ id: "parts", state: "firm", addQar: 81, totalQar: 81 });
    expect(l.partKinds).toBe(3);
    expect(l.pricedKinds).toBe(2);
    expect(l.toSource).toEqual([{ name: "Odd sensor", name_ar: "Odd sensor", quantity: 1 }]);
    expect(l.engineerHourQar).toBe(250);
  });

  it("gives no number for a step it has no data for, and none above it", () => {
    const l = costLadder({ breakdown: breakdown(), caseMeasured: false, assembly, engineerHourQar: 250 });
    expect(l.rungs[1]).toEqual({ id: "case", state: "pending", addQar: null, totalQar: null });
    // The wiring has its own price, but no total: the case below it is not priced.
    expect(l.rungs[2]).toEqual({ id: "wired", state: "firm", addQar: 180, totalQar: null });
    expect(ladderTop(l)).toBe(81);
  });

  it("prices the map's example: 120 g case 184, wired and tested 180", () => {
    const b = breakdown({ printedGrams: 120, gramsQar: 84, printQar: 184 });
    const l = costLadder({ breakdown: b, caseMeasured: true, assembly, engineerHourQar: 250 });
    expect(l.rungs.map((r) => r.addQar)).toEqual([81, 184, 180]);
    expect(l.rungs.map((r) => r.totalQar)).toEqual([81, 265, 445]);
    expect(l.rungs.map((r) => r.state)).toEqual(["firm", "estimate", "firm"]);
    expect(l.caseMeasured).toBe(true);
    expect(l.assembly).toEqual({ components: 8, connections: 20, days: 3 });
    expect(ladderTop(l)).toBe(445);
  });

  it("applies what the engine learned to an estimated weight only", () => {
    const b = breakdown({ printedGrams: 120, gramsQar: 84, printQar: 184 });
    const learned = { kind: "print_case" as const, samples: 5, factor: 1.2, applied: true, accuracyPct: 80 };
    const estimated = costLadder({ breakdown: b, caseMeasured: false, assembly: null, engineerHourQar: 250, caseCorrection: learned });
    expect(estimated.rungs[1]!.addQar).toBe(225);
    expect(estimated.caseRuleQar).toBe(184);
    const measured = costLadder({ breakdown: b, caseMeasured: true, assembly: null, engineerHourQar: 250, caseCorrection: learned });
    expect(measured.rungs[1]!.addQar).toBe(184);
  });

  it("a circuit-only report has no case step: wiring sits on the parts alone", () => {
    const b = breakdown({ printedGrams: 120, gramsQar: 84, printQar: 184 });
    const l = costLadder({ breakdown: b, caseMeasured: false, assembly, engineerHourQar: 250, includeCase: false });
    expect(l.rungs.map((r) => r.id)).toEqual(["parts", "wired"]);
    expect(l.rungs[1]).toEqual({ id: "wired", state: "firm", addQar: 180, totalQar: 261 });
    expect(l.caseRuleQar).toBeNull();
    expect(ladderTop(l)).toBe(261);
  });

  it("has nothing to say before there are parts", () => {
    const l = costLadder({ breakdown: breakdown({ components: [], partsQar: 0 }), caseMeasured: false, assembly: null, engineerHourQar: 250 });
    expect(l.rungs.every((r) => r.addQar === null && r.totalQar === null)).toBe(true);
    expect(ladderTop(l)).toBeNull();
  });
});
