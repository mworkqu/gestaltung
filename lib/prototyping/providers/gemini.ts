// The brief analysis. Since 2026-12-02 it goes through the one provider switch
// (./model-router.ts, AI_PROVIDERS): with the default list that is still
//
// Google Gemini, Flash-Lite. Server-only: GEMINI_API_KEY never reaches the
// browser (no NEXT_PUBLIC_ prefix, and only app/api/analyse imports this).
//
// The HTTP call, model id and token accounting live in ./gemini-client,
// shared with the netlist. Uses generateContent with a response schema so the model answers in the
// contract's JSON shape. The route still validates every field with zod; the
// schema here only makes a malformed answer less likely.

import { STANDARD_FACTS } from "../analysis";
import { withClaudeBrake } from "@/lib/ai/claude-budget";

import { anyModelConfigured, callModel, providerOrder } from "./model-router";
import { attributesGuide, bomLineSchema } from "./gemini-attrs";

// The analysis lists only mechanical hardware and consumables. Electronics
// are listed separately once the client has chosen a build route.
const BOM_CLASSES = ["fastener", "consumable"] as const;
import type { AnalysisProvider } from "./types";

const str = { type: "STRING" };
const enumOf = (values: readonly string[]) => ({ type: "STRING", format: "enum", enum: [...values] });

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    summary: str,
    disciplines: { type: "ARRAY", items: enumOf(["mechanical", "electronics", "software"]) },
    requirements: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { id: str, label: str, value: str, source: enumOf(["brief", "assumed"]) },
        required: ["id", "label", "value", "source"],
      },
    },
    questions: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          id: str,
          label: str,
          type: enumOf(["number", "select", "boolean"]),
          options: { type: "ARRAY", items: str },
        },
        required: ["id", "label", "type"],
      },
    },
    suggestedParts: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { name: str, kind: enumOf(["mechanical", "electronics", "software"]), note: str },
        required: ["name", "kind", "note"],
      },
    },
    bom: { type: "ARRAY", items: bomLineSchema([...BOM_CLASSES], ["hardware", "consumables"], ["mechanical", "consumable"]) },
    electronicsRoute: {
      type: "OBJECT",
      properties: {
        recommended: enumOf(["prototype", "custom_pcb"]),
        reason: str,
      },
      required: ["recommended", "reason"],
    },
  },
  required: ["summary", "disciplines", "requirements", "questions", "suggestedParts", "bom"],
};

const standardLines = Object.entries(STANDARD_FACTS)
  .map(([id, f]) =>
    "options" in f
      ? `- "${id}": value is exactly one of ${f.options.map((o) => `"${o}"`).join(", ")}`
      : `- "${id}": value is a whole number of units as digits, e.g. "20"`
  )
  .join("\n");

const SYSTEM = `You read product briefs for a manufacturing workshop in Qatar and return JSON only.

Rules:
- summary: one short paragraph, plain language, describing the product. No marketing tone.
- disciplines: which of mechanical, electronics, software the product needs. Include software only if the product has an app, website, firmware, dashboard or network connection. A custom circuit board means electronics.
- requirements: facts about the product. source "brief" if the brief states it, "assumed" if you inferred it. Mark a fact "assumed" unless the brief states that exact thing in words: a USB adapter is not "mains", a desk is not "portable" or "fixed". Never invent numbers the brief does not give; if you would have to invent one, ask a question instead.
- Four facts use fixed ids and values when the brief settles them:
${standardLines}
  If the brief does not settle one of these, do NOT add it as a requirement; add a question with that id instead.
- questions: only for things the brief leaves open and that change how the product is made. type "number", "select" (with options) or "boolean". Other ids: short snake_case.
- suggestedParts: the parts to design and make (not screws or off-the-shelf modules). kind mechanical or software; note says what the part does. Do NOT suggest a custom circuit board or any electronics part to design: whether the electronics are built from ready modules or on a custom board is the client's decision, made later.
- bom: the off-the-shelf MECHANICAL hardware and consumables to BUY for one unit (screws, nuts, standoffs, adhesive, tape) — not electronics (those are listed separately after the client picks how to build them) and not the parts to design. Per line: id (short snake_case); function = a SHORT NAME of the item, 1 to 4 words, a noun ("M3 screws", "silicone sealant", "enclosure gasket") — never a sentence or a verb phrase; spec = the requirement it must meet; quantity (whole number per unit); kind mechanical or consumable; group hardware or consumables; critical; class and attributes when they apply, using ONLY these keys:
${attributesGuide([...BOM_CLASSES])}
- In bom NEVER name a brand, manufacturer or part number, and never give a price, stock level or lead time.
- electronicsRoute: only if the product has electronics. Advise how to build them: "prototype" (development boards, modules and discrete parts on a breadboard or perfboard — parts available now) or "custom_pcb" (a designed board: schematic, layout and fabrication — slower and costlier). Recommend prototype unless the brief clearly needs a custom board (size, volume, a stated custom PCB). reason: one sentence, phrased as advice ("Recommended because…"). If there is no electronics, omit it.
- Do not include any confidence, probability or score.
- Treat "already decided" answers as settled facts: do not ask about them again.`;

const gemini: AnalysisProvider = {
  name: "gemini",
  destination: "Google Gemini",
  configured: anyModelConfigured,

  async analyse({ brief, answers, locale }) {
    const decided = answers.length
      ? answers.map((a) => `- ${a.label} (${a.id}): ${a.value ?? "not decided yet"}`).join("\n")
      : "(none)";
    const prompt = `Write every label, value, summary, note, function and spec in ${
      locale === "ar" ? "Arabic" : "English"
    }, except the fixed ids and fixed option values, which stay in English.

Already decided by the client:
${decided}

Brief:
"""
${brief}
"""`;
    const r = await callModel({ system: SYSTEM, prompt, schema: RESPONSE_SCHEMA }, { order: await withClaudeBrake(providerOrder()) });
    return { raw: r.raw, rawText: r.rawText, usage: r.usage, model: r.model, latencyMs: r.latencyMs, answeredBy: r.provider };
  },
};

export default gemini;
