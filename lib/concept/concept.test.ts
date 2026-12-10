import { describe, expect, it } from "vitest";

import { layoutCircuit, fitLabel } from "./circuit";
import { EXAMPLE_CONCEPT, EXAMPLE_CONCEPT_TITLE } from "./example";
import { conceptFromForm, formFromConcept } from "./form";
import { parseBiLines, parseBlockLines, parseCm, parseFlowLines, parsePartLines, parsePlanLines } from "./lines";
import {
  conceptContentSchema,
  EMPTY_CONCEPT,
  localizeConcept,
  parseAnswers,
  publishProblems,
  readConceptContent,
} from "./schema";

// Words the client must never see (redesign brief): the example is client copy.
const BANNED = /3d print|printer|filament|\bfdm\b|\bsla\b|\bcnc\b|laser|nozzle|slicer|esp32|arduino|\bpla\b|petg|\babs\b|resin|alumin|acrylic|\bmdf\b|token|credit/i;

describe("example concept", () => {
  it("is valid stored content and ready to publish", () => {
    expect(conceptContentSchema.safeParse(EXAMPLE_CONCEPT).success).toBe(true);
    expect(publishProblems(EXAMPLE_CONCEPT_TITLE, EXAMPLE_CONCEPT)).toEqual([]);
  });

  it("uses none of the banned words, in either language", () => {
    expect(JSON.stringify(EXAMPLE_CONCEPT)).not.toMatch(BANNED);
  });

  it("localizes with fallback to the other language", () => {
    const v = localizeConcept({ en: "Robot", ar: "" }, EXAMPLE_CONCEPT, "ar");
    expect(v.title).toBe("Robot");
    expect(v.deliverables[0]).toBe("روبوت صغير بعجلتين، حوالي 13 × 9 × 10 سم");
    expect(v.parts.map((g) => g.group)).toEqual(["body", "electronics", "software"]);
    expect(v.flow.filter((f) => f.decision).map((f) => f.label)).toEqual(["عائق أمامه؟"]);
  });
});

describe("publishProblems", () => {
  it("lists what is missing", () => {
    expect(publishProblems({ en: "", ar: "" }, EMPTY_CONCEPT)).toEqual(["title", "problem", "deliverables", "questions"]);
  });
  it("needs 4 to 8 what-you-get lines and every list line in both languages", () => {
    const c = { ...EXAMPLE_CONCEPT, deliverables: EXAMPLE_CONCEPT.deliverables.slice(0, 3) };
    expect(publishProblems(EXAMPLE_CONCEPT_TITLE, c)).toEqual(["deliverables"]);
    const half = { ...EXAMPLE_CONCEPT, flow: [{ label: { en: "Switch on", ar: "" }, decision: false }] };
    expect(publishProblems(EXAMPLE_CONCEPT_TITLE, half)).toEqual(["translation"]);
  });
});

describe("staff text lines", () => {
  it("parses each list format", () => {
    expect(parseBiLines("Design | التصميم\n\n  Build|الصنع  ")).toEqual([
      { en: "Design", ar: "التصميم" },
      { en: "Build", ar: "الصنع" },
    ]);
    expect(parsePlanLines("Design | التصميم | 1")).toEqual([{ phase: { en: "Design", ar: "التصميم" }, week: "1" }]);
    expect(parsePartLines("Wheels | عجلات | ×2\nShell | غلاف | lots")).toEqual([
      { name: { en: "Wheels", ar: "عجلات" }, qty: 2 },
      { name: { en: "Shell", ar: "غلاف" }, qty: 1 },
    ]);
    expect(parseFlowLines("Obstacle? | عائق؟ | ?\nGo | انطلق")).toEqual([
      { label: { en: "Obstacle?", ar: "عائق؟" }, decision: true },
      { label: { en: "Go", ar: "انطلق" }, decision: false },
    ]);
    expect(parseBlockLines("Sensor | Eye | عين | sees | يرى\nwidget | Thing | شيء")).toEqual([
      { kind: "sensor", name: { en: "Eye", ar: "عين" }, note: { en: "sees", ar: "يرى" } },
      { kind: "other", name: { en: "Thing", ar: "شيء" }, note: { en: "", ar: "" } },
    ]);
    expect(parseCm("")).toBeNull();
    expect(parseCm("12,5")).toBe(12.5);
    expect(parseCm("big")).toBe("bad");
  });

  it("round-trips the example through the staff form", () => {
    const form = formFromConcept(EXAMPLE_CONCEPT_TITLE, EXAMPLE_CONCEPT);
    const back = conceptFromForm(form);
    expect(back).toEqual({ ok: true, title: EXAMPLE_CONCEPT_TITLE, content: EXAMPLE_CONCEPT });
  });

  it("points at the bad fields", () => {
    const form = formFromConcept(EXAMPLE_CONCEPT_TITLE, EXAMPLE_CONCEPT);
    const r = conceptFromForm({ ...form, widthCm: "wide", imageUrl: "javascript:alert(1)" });
    expect(r).toEqual({ ok: false, bad: ["widthCm", "imageUrl"] });
  });

  it("reading broken stored content never throws", () => {
    expect(readConceptContent({ nope: true })).toEqual(EMPTY_CONCEPT);
  });
});

describe("parseAnswers", () => {
  it("needs one string per question and at least one answer", () => {
    expect(parseAnswers([" a ", ""], 2)).toEqual(["a", ""]);
    expect(parseAnswers(["", " "], 2)).toBeNull();
    expect(parseAnswers(["a"], 2)).toBeNull();
    expect(parseAnswers([1, 2], 2)).toBeNull();
    expect(parseAnswers(["x".repeat(1001)], 1)).toBeNull();
  });
});

describe("circuit layout", () => {
  const view = localizeConcept(EXAMPLE_CONCEPT_TITLE, EXAMPLE_CONCEPT, "en");
  const layout = layoutCircuit(view.blocks)!;

  it("draws every block of the example, with all four wire kinds", () => {
    expect(layout.boxes.map((b) => b.name).sort()).toEqual(
      ["Battery", "Distance sensor", "Drive motors ×2", "Eye lights", "Main controller", "Motor driver", "Power and charging"].sort(),
    );
    expect(new Set(layout.wires.map((w) => w.kind))).toEqual(new Set(["power", "ground", "signal", "data"]));
    expect(layout.wireless?.label).toBe("Phone link (wireless)");
    expect(layout.boxes.find((b) => b.accent)?.name).toBe("Main controller");
  });

  it("keeps every box inside the drawing and boxes apart", () => {
    for (const b of layout.boxes) {
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.x + b.w).toBeLessThanOrEqual(layout.width);
      expect(b.y + b.h).toBeLessThanOrEqual(layout.height);
    }
    for (const a of layout.boxes)
      for (const b of layout.boxes) {
        if (a === b) continue;
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlap, `${a.name} / ${b.name}`).toBe(false);
      }
  });

  it("needs a controller, and works without power or driver", () => {
    expect(layoutCircuit([{ kind: "sensor", name: "Eye", note: "" }])).toBeNull();
    const small = layoutCircuit([
      { kind: "controller", name: "Brain", note: "" },
      { kind: "motor", name: "Motor", note: "" },
    ])!;
    expect(small.boxes).toHaveLength(2);
    expect(small.wires.every((w) => w.kind === "signal")).toBe(true);
    expect(small.wireless).toBeNull();
  });

  it("shrinks or cuts long names", () => {
    expect(fitLabel("Short", 160).fontSize).toBe(15);
    expect(fitLabel("A rather long block name", 160).fontSize).toBe(13);
    expect(fitLabel("An extremely long block name that cannot fit", 160).text.endsWith("…")).toBe(true);
  });
});
