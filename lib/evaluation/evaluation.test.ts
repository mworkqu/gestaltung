import { describe, expect, it } from "vitest";

import { DEFAULT_EVALUATION_SETTINGS, MIN_REPORT_QAR, checkEvaluationEdit, readEvaluationSettings } from "./settings";
import { bandCheck, reportPriceQar, sizeFor, sizeOfTier, sizeRank } from "./sizes";

describe("readEvaluationSettings", () => {
  it("gives the owner's prices when nothing is stored", () => {
    for (const empty of [undefined, null, {}, [], "x"]) {
      expect(readEvaluationSettings(empty)).toEqual(DEFAULT_EVALUATION_SETTINGS);
    }
    expect(DEFAULT_EVALUATION_SETTINGS.report_qar).toEqual({ spark: 10, build: 25, lab: 50, launch: 50 });
    expect(DEFAULT_EVALUATION_SETTINGS.engineer_hour_qar).toBe(250);
  });

  it("never lets a report cost less than QAR 10", () => {
    const s = readEvaluationSettings({ report_qar: { spark: 0, build: 3, lab: -5, launch: "9" }, circuit_report_qar: 1 });
    expect(s.report_qar).toEqual({ spark: 10, build: 10, lab: 10, launch: 10 });
    expect(s.circuit_report_qar).toBe(MIN_REPORT_QAR);
  });

  it("keeps the owner's edits and fills the rest from the defaults", () => {
    const s = readEvaluationSettings({ report_qar: { build: 40 }, engineer_hour_qar: "300" });
    expect(s.report_qar).toEqual({ spark: 10, build: 40, lab: 50, launch: 50 });
    expect(s.engineer_hour_qar).toBe(300);
    expect(s.order_credit_days).toBe(30);
  });

  it("ignores a price that is not a number", () => {
    const s = readEvaluationSettings({ report_qar: { lab: "lots" }, engineer_hour_qar: null });
    expect(s.report_qar.lab).toBe(50);
    expect(s.engineer_hour_qar).toBe(250);
  });

  it("keeps the default expected amount when a stored one is upside down", () => {
    const s = readEvaluationSettings({ expected_qar: { spark: { min: 900, max: 100 }, build: { min: 2000, max: 6000 } } });
    expect(s.expected_qar.spark).toEqual({ min: 500, max: 1000 });
    expect(s.expected_qar.build).toEqual({ min: 2000, max: 6000 });
    expect(s.expected_qar.launch).toEqual({ min: 10000, max: null });
  });
});

describe("the hidden expected amounts", () => {
  it("come from the internal row when there is one", () => {
    const s = readEvaluationSettings({ report_qar: { build: 30 } }, { expected_qar: { spark: { min: 300, max: 700 } } });
    expect(s.report_qar.build).toBe(30);
    expect(s.expected_qar.spark).toEqual({ min: 300, max: 700 });
    expect(s.expected_qar.lab).toEqual({ min: 5000, max: 10000 });
  });

  it("are the defaults when the internal row cannot be read", () => {
    expect(readEvaluationSettings({}, null).expected_qar).toEqual(DEFAULT_EVALUATION_SETTINGS.expected_qar);
  });
});

describe("sizes", () => {
  const small = { actuators: [], understanding: { controller: { name: "Arduino Uno" }, sensors: [{ name: "PIR", count: 2 }] } };
  const big = { ...small, understanding: { ...small.understanding, sensors: [{ name: "PIR", count: 5 }] } };

  it("maps the build to a size by what it contains", () => {
    expect(sizeFor(null)).toBe("spark");
    expect(sizeFor(small as never)).toBe("spark");
    expect(sizeFor(big as never)).toBe("build");
    expect(sizeFor({ ...small, scope: { customPcb: true } } as never)).toBe("lab");
  });

  it("a product that will be sold is Launch whatever its size", () => {
    expect(sizeFor(small as never, { forSale: true })).toBe("launch");
    expect(sizeFor(null, { forSale: true })).toBe("launch");
  });

  it("maps stored tier ids, unknown ones to the smallest size", () => {
    expect(sizeOfTier("explorer")).toBe("spark");
    expect(sizeOfTier("maker")).toBe("build");
    expect(sizeOfTier("engineer")).toBe("lab");
    expect(sizeOfTier("toString")).toBe("spark");
    expect(sizeOfTier(null)).toBe("spark");
  });

  it("prices the report from the settings and never drops as the size grows", () => {
    const s = DEFAULT_EVALUATION_SETTINGS;
    expect(reportPriceQar("spark", s)).toBe(10);
    expect(reportPriceQar("build", s)).toBe(25);
    expect(reportPriceQar("lab", s)).toBe(50);
    expect(reportPriceQar("launch", s)).toBe(50);
    expect(sizeRank("spark")).toBeLessThan(sizeRank("launch"));
  });

  it("places a total against the expected amount", () => {
    expect(bandCheck(300, { min: 500, max: 1000 })).toBe("below");
    expect(bandCheck(500, { min: 500, max: 1000 })).toBe("inside");
    expect(bandCheck(1000, { min: 500, max: 1000 })).toBe("inside");
    expect(bandCheck(1001, { min: 500, max: 1000 })).toBe("above");
    expect(bandCheck(99999, { min: 10000, max: null })).toBe("inside");
  });
});

describe("the owner's edit form", () => {
  const good = {
    report_spark: "10", report_build: "30", report_lab: "50", report_launch: "75",
    circuit_report: "10", engineer_hour: "250", credit_days: "30", cnc_start: "400", laser_start: "300",
    exp_spark_min: "500", exp_spark_max: "1000", exp_build_min: "1000", exp_build_max: "5000",
    exp_lab_min: "5000", exp_lab_max: "10000", exp_launch_min: "10000", exp_launch_max: "",
  };

  it("accepts whole numbers and reads an empty top as 'and above'", () => {
    const r = checkEvaluationEdit(good, true);
    expect(r.ok && r.prices.report_qar).toEqual({ spark: 10, build: 30, lab: 50, launch: 75 });
    expect(r.ok && r.expected?.launch).toEqual({ min: 10000, max: null });
    expect(r.ok && [r.prices.cnc_start_qar, r.prices.laser_start_qar]).toEqual([400, 300]);
    // What it saves reads back unchanged.
    if (r.ok) expect(readEvaluationSettings(r.prices, { expected_qar: r.expected }).report_qar.launch).toBe(75);
  });

  it("names every bad field and saves nothing: under QAR 10, fractions, blanks, an upside-down band", () => {
    const r = checkEvaluationEdit({ ...good, report_spark: "9", report_lab: "12.5", engineer_hour: "", exp_build_max: "900" }, true);
    expect(r).toEqual({ ok: false, bad: ["report_spark", "report_lab", "engineer_hour", "exp_build_max"] });
  });

  it("leaves the expected amounts alone when they are not on the form", () => {
    const r = checkEvaluationEdit({ report_spark: "10", report_build: "25", report_lab: "50", report_launch: "50", circuit_report: "10", engineer_hour: "250", credit_days: "30", cnc_start: "400", laser_start: "300" }, false);
    expect(r.ok && r.expected).toBeNull();
  });
});
