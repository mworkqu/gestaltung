import { describe, expect, it } from "vitest";

import { MIN_SAMPLES, NO_CORRECTIONS, WINDOW, corrected, correctionFor, corrections, isEstimateKind, type EstimatePair } from "./learn";

const pair = (estimate: number, confirmed: number, kind: EstimatePair["kind"] = "print_case"): EstimatePair => ({ kind, estimate, confirmed });

describe("the estimate engine", () => {
  it("changes nothing until enough prices are confirmed", () => {
    expect(correctionFor("cnc", [])).toEqual({ kind: "cnc", samples: 0, factor: 1, applied: false, accuracyPct: null });
    const few = correctionFor("print_case", [pair(100, 150), pair(100, 150)]);
    expect(few.samples).toBe(MIN_SAMPLES - 1);
    expect(few.factor).toBe(1);
    expect(few.applied).toBe(false);
    expect(few.accuracyPct).toBe(67);
  });

  it("uses the middle ratio, so one odd job does not move the price", () => {
    const c = correctionFor("print_case", [pair(100, 120), pair(200, 240), pair(100, 900)]);
    expect(c.factor).toBe(1.2);
    expect(c.applied).toBe(true);
  });

  it("never more than halves or doubles an estimate", () => {
    expect(correctionFor("laser", [pair(10, 90, "laser"), pair(10, 80, "laser"), pair(10, 70, "laser")]).factor).toBe(2);
    expect(correctionFor("laser", [pair(100, 10, "laser"), pair(100, 20, "laser"), pair(100, 30, "laser")]).factor).toBe(0.5);
  });

  it("keeps the kinds apart and ignores broken rows", () => {
    const pairs = [pair(100, 130, "cnc"), pair(100, 130, "cnc"), pair(100, 130, "cnc"), pair(0, 50), pair(100, Number.NaN), pair(100, 100)];
    const all = corrections(pairs);
    expect(all.cnc.factor).toBe(1.3);
    expect(all.print_case.samples).toBe(1);
    expect(all.print_case.accuracyPct).toBe(100);
    expect(all.assembly).toEqual(NO_CORRECTIONS.assembly);
  });

  it("looks only at the newest pairs", () => {
    const newest = Array.from({ length: WINDOW }, () => pair(100, 110));
    const old = Array.from({ length: 30 }, () => pair(100, 300));
    const c = correctionFor("print_case", [...newest, ...old]);
    expect(c.samples).toBe(WINDOW);
    expect(c.factor).toBe(1.1);
  });

  it("rounds a corrected estimate up to the step", () => {
    expect(corrected(184, undefined)).toBe(185);
    expect(corrected(184, NO_CORRECTIONS.print_case)).toBe(185);
    expect(corrected(100, { kind: "cnc", samples: 5, factor: 1.2, applied: true, accuracyPct: 80 })).toBe(120);
    expect(corrected(101, { kind: "cnc", samples: 5, factor: 1.2, applied: true, accuracyPct: 80 }, 1)).toBe(122);
  });

  it("knows its kinds", () => {
    expect(isEstimateKind("laser")).toBe(true);
    expect(isEstimateKind("magic")).toBe(false);
  });
});
