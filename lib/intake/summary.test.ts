import { describe, expect, it } from "vitest";

import { DEFAULT_EVALUATION_SETTINGS as S } from "@/lib/evaluation/settings";
import { clampSpec } from "@/lib/studio/schema";

import { newIntake, readIntake } from "./intake";
import { nextAction, ownerReportText } from "./owner-report";
import { ideaSummary } from "./summary";

const spec = (extra: Record<string, unknown> = {}) =>
  clampSpec({
    name: "Plant minder",
    oneLine: "Waters a plant when the soil is dry",
    use: "desk",
    power: "usb",
    environment: "indoor",
    features: ["Waters by itself", " "],
    inputs: [],
    outputs: [],
    sizeHint: "palm",
    style: "rounded",
    quantity: 1,
    understanding: {
      goal: "Keep one plant watered",
      howItWorks: "A sensor reads the soil and a pump runs when it is dry.",
      controller: "Arduino Uno",
      sensors: [{ name: "Soil moisture sensor", count: 1 }],
      actuators: [{ name: "Water pump", count: 1, kind: "pump" }],
      outputs: [],
    },
    ...extra,
  });

const now = new Date("2026-11-30T10:00:00.000Z");

describe("ideaSummary", () => {
  it("is null until there is an idea card", () => {
    expect(ideaSummary(null, null, S)).toBeNull();
  });

  it("gives the size and the report price, and counts parts without naming them", () => {
    const s = ideaSummary(spec(), null, S)!;
    expect(s.size).toBe("spark");
    expect(s.reportQar).toBe(10);
    expect(s.counts).toMatchObject({ controllers: 1, sensors: 1, movers: 1 });
    expect(s.features).toEqual(["Waters by itself"]);
    expect(JSON.stringify(s)).not.toContain("Soil moisture");
    expect(JSON.stringify(s)).not.toContain("Arduino");
  });

  it("a product to be sold is Launch at the Launch price", () => {
    const s = ideaSummary(spec(), { forSale: true, path: "product" }, S)!;
    expect(s.size).toBe("launch");
    expect(s.reportQar).toBe(50);
  });

  it("a circuit-only request has the circuit price", () => {
    expect(ideaSummary(spec(), { forSale: false, path: "circuit" }, { ...S, circuit_report_qar: 15 })!.reportQar).toBe(15);
  });

  it("names what a person must look at", () => {
    const s = ideaSummary(spec({ scope: { controllers: 1, customPcb: true } }), null, S)!;
    expect(s.size).toBe("lab");
    expect(s.notes).toContain("custom_pcb");
  });
});

describe("intake record", () => {
  it("round-trips through the stored spec", () => {
    const intake = newIntake({ path: "product", reason: "idea", forSale: true, now });
    expect(readIntake({ intake })).toEqual(intake);
  });

  it("reads anything malformed as absent", () => {
    expect(readIntake(null)).toBeNull();
    expect(readIntake({ intake: { path: "school" } })).toBeNull();
    expect(readIntake({ intake: { path: "make", reason: "x", files: "no", at: "never" } })).toMatchObject({
      path: "make",
      reason: "chosen",
      files: [],
      contactAt: null,
    });
  });
});

describe("owner report", () => {
  it("carries the internal expectation and the next action", () => {
    const intake = newIntake({ path: "product", reason: "idea", now });
    const text = ownerReportText({
      projectName: "New project",
      link: "https://example.test/en/projects/1/summary",
      brief: "I want my plant watered",
      intake,
      summary: ideaSummary(spec(), intake, S),
      settings: S,
    });
    expect(text.startsWith("Idea summary: Plant minder")).toBe(true);
    expect(text).toContain("Size: Spark");
    expect(text).toContain("Report price shown: QAR 10");
    expect(text).toContain("QAR 500 to QAR 1000");
    expect(text).toContain("Notes:\nI want my plant watered");
  });

  it("picks the next action by size", () => {
    expect(nextAction("spark")).toBe("wait_for_payment");
    expect(nextAction("build")).toBe("wait_for_payment");
    expect(nextAction("lab")).toBe("review_card");
    expect(nextAction("launch")).toBe("call_launch");
  });
});
