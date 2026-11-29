import { describe, expect, it } from "vitest";

import { buildProjectOverview, type OverviewProject } from "./project-overview";

const empty: OverviewProject = { brief: null, notes: null, build_route: null, studio: null };
const none = { inquiries: [], cadRuns: [], locale: "en" as const };

describe("buildProjectOverview", () => {
  it("greys out every step of an untouched project", () => {
    const o = buildProjectOverview(empty, none);
    expect(o.reachedCount).toBe(0);
    expect([o.idea, o.parts, o.wiring, o.enclosure, o.print, o.code, o.make].every((c) => !c.reached)).toBe(true);
    expect(o.lastStep).toBeNull();
  });

  it("reads each step from the Studio document", () => {
    const o = buildProjectOverview(
      {
        ...empty,
        brief: "A plant waterer",
        studio: {
          spec: { oneLine: "Waters a plant", features: ["pump"], understanding: { goal: "Keep it alive", howItWorks: "Reads soil" } },
          answers: { idea: "A plant waterer", power: "usb" },
          components: [{ partId: "esp32", instanceId: "a", label: "ESP32 board", reason: "the brain" }, { partId: "r", instanceId: "b", label: "Resistor", auto: true }],
          netlist: { nets: [{ name: "GND", pins: ["a.GND", "b.1"] }] },
          wiringTicks: ["a.GND-b.1"],
          checks: [{ id: "c1", ok: false, plain: "Pump needs a driver" }],
          product: { chosenId: "d2", designs: [{ id: "d1", archetype: "box", status: "ready", why: { en: "Simple", ar: "بسيط" }, previewPath: null }, { id: "d2", archetype: "tower", status: "ready", why: { en: "Tall", ar: "طويل" }, previewPath: "studio-previews/p/d2.png" }] },
          printed: { source: "product", grams: 80, plates: 1, rows: [{ key: "body", name: { en: "Body", ar: "الجسم" }, material: "PLA", count: 1, grams: 80, printable: true }] },
          firmware: { board: "esp32", code: "void setup(){}" },
          lastStep: "print",
        },
      },
      { ...none, cadRuns: [{ status: "done", request: "box", error: null, created_at: "2026-11-01T00:00:00Z" }] }
    );
    expect(o.reachedCount).toBe(6);
    expect(o.make.reached).toBe(false);
    expect(o.idea).toMatchObject({ written: "A plant waterer", oneLine: "Waters a plant", goal: "Keep it alive" });
    expect(o.idea.answers).toEqual([{ key: "power", value: "usb" }]);
    expect(o.parts.items).toHaveLength(2);
    expect(o.parts.items[1].auto).toBe(true);
    expect(o.wiring).toMatchObject({ nets: 1, connections: 2, ticked: 1 });
    expect(o.wiring.checks[0]).toMatchObject({ ok: false, text: "Pump needs a driver" });
    expect(o.enclosure.designs.find((d) => d.chosen)?.id).toBe("d2");
    expect(o.print.grams).toBe(80);
    expect(o.code.board).toBe("esp32");
    expect(o.lastStep).toBe("print");
  });

  it("uses the Arabic text when the admin reads in Arabic", () => {
    const o = buildProjectOverview(
      { ...empty, studio: { product: { designs: [{ id: "d1", why: { en: "Simple", ar: "بسيط" } }] } } },
      { ...none, locale: "ar" }
    );
    expect(o.enclosure.designs[0].why).toBe("بسيط");
  });

  it("counts a request or a build route as 'get it made'", () => {
    const inquiry = { id: "i", name: "Ali", phone: "+97433334444", status: "new", final_quote_qar: null, created_at: null };
    expect(buildProjectOverview(empty, { ...none, inquiries: [inquiry] }).make.reached).toBe(true);
    expect(buildProjectOverview({ ...empty, build_route: "prototype" }, none).make.reached).toBe(true);
  });

  it("counts work kept by the older workspace", () => {
    const o = buildProjectOverview({ ...empty, bom: { lines: [{}, {}] }, netlist: { nets: [] }, firmware: { code: "x" } }, none);
    expect(o.parts).toMatchObject({ reached: true, legacyLines: 2 });
    expect(o.wiring).toMatchObject({ reached: true, legacy: true });
    expect(o.code.reached).toBe(true);
  });

  it("ignores an unknown last step and broken shapes", () => {
    const o = buildProjectOverview({ ...empty, studio: { lastStep: "nope", components: "x", netlist: 3, product: [] } }, none);
    expect(o.lastStep).toBeNull();
    expect(o.reachedCount).toBe(0);
  });
});
