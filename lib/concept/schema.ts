// The engineering concept (migration 0117, project_concepts.content): what the
// engineer writes in English and Arabic, and the one-language view the client
// page renders. Pure: zod and plain data only.
//
// Client-facing words: plain names only. No part numbers, brand or board names,
// no process or material words (the redesign brief's "words the client must
// never see"); the staff form says so next to the fields.

import { z } from "zod";

import type { Locale } from "@/lib/locale";

const text = (max: number) => z.string().trim().max(max);
/** One text in both languages. */
const bi = (max: number) => z.object({ en: text(max), ar: text(max) });

export type Bi = { en: string; ar: string };

export const CIRCUIT_KINDS = ["battery", "power", "controller", "driver", "sensor", "light", "motor", "wireless", "other"] as const;
export type CircuitKind = (typeof CIRCUIT_KINDS)[number];

const PART_GROUPS = ["body", "electronics", "software"] as const;
export type PartGroup = (typeof PART_GROUPS)[number];

const CONCEPT_LIMITS = {
  deliverablesMin: 4,
  deliverablesMax: 8,
  planMax: 8,
  blocksMax: 14,
  partsPerGroupMax: 20,
  flowMax: 10,
  questionsMax: 10,
} as const;

const blockSchema = z.object({
  kind: z.enum(CIRCUIT_KINDS),
  name: bi(40),
  note: bi(40),
});

const partSchema = z.object({
  name: bi(80),
  qty: z.number().int().min(1).max(999),
});

const cm = z.number().min(0).max(10000).nullable();

/** https only, so a concept can never point the page at a script or data URL. */
const imageUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => /^https:\/\/[^\s"'<>]+$/i.test(v), "https");

export const conceptContentSchema = z.object({
  problem: z.object({ problem: bi(240), who_where: bi(240), success: bi(240) }),
  deliverables: z.array(bi(140)).max(CONCEPT_LIMITS.deliverablesMax),
  plan: z.array(z.object({ phase: bi(60), week: text(12) })).max(CONCEPT_LIMITS.planMax),
  circuit: z.object({ blocks: z.array(blockSchema).max(CONCEPT_LIMITS.blocksMax) }),
  parts: z.object({
    body: z.array(partSchema).max(CONCEPT_LIMITS.partsPerGroupMax),
    electronics: z.array(partSchema).max(CONCEPT_LIMITS.partsPerGroupMax),
    software: z.array(partSchema).max(CONCEPT_LIMITS.partsPerGroupMax),
  }),
  flow: z.array(z.object({ label: bi(60), decision: z.boolean() })).max(CONCEPT_LIMITS.flowMax),
  dimensions: z.object({ length_cm: cm, width_cm: cm, height_cm: cm }),
  questions: z.array(bi(200)).max(CONCEPT_LIMITS.questionsMax),
  image_url: imageUrl.nullable(),
  model: z.enum(["robot"]).nullable(),
});

export type ConceptContent = z.infer<typeof conceptContentSchema>;
export type CircuitBlock = z.infer<typeof blockSchema>;

export const EMPTY_CONCEPT: ConceptContent = {
  problem: { problem: { en: "", ar: "" }, who_where: { en: "", ar: "" }, success: { en: "", ar: "" } },
  deliverables: [],
  plan: [],
  circuit: { blocks: [] },
  parts: { body: [], electronics: [], software: [] },
  flow: [],
  dimensions: { length_cm: null, width_cm: null, height_cm: null },
  questions: [],
  image_url: null,
  model: null,
};

/** A stored jsonb value → content, or the empty concept when it does not parse (never throws). */
export function readConceptContent(value: unknown): ConceptContent {
  const r = conceptContentSchema.safeParse(value);
  return r.success ? r.data : EMPTY_CONCEPT;
}

export type PublishProblem =
  | "title"
  | "problem"
  | "deliverables"
  | "questions"
  | "translation";

const filled = (b: Bi) => b.en.trim() !== "" && b.ar.trim() !== "";
const half = (b: Bi) => (b.en.trim() === "") !== (b.ar.trim() === "");

/**
 * What still stops a concept from being published (empty = ready). A client
 * must get the problem, 4-8 "what you get" lines and at least one question, in
 * both languages; every other section is optional and hidden when empty.
 */
export function publishProblems(title: Bi, c: ConceptContent): PublishProblem[] {
  const out: PublishProblem[] = [];
  if (!filled(title)) out.push("title");
  const p = c.problem;
  if (![p.problem, p.who_where, p.success].every(filled)) out.push("problem");
  if (
    c.deliverables.length < CONCEPT_LIMITS.deliverablesMin ||
    c.deliverables.length > CONCEPT_LIMITS.deliverablesMax ||
    !c.deliverables.every(filled)
  )
    out.push("deliverables");
  if (c.questions.length < 1 || !c.questions.every(filled)) out.push("questions");
  const others: Bi[] = [
    ...c.plan.map((r) => r.phase),
    ...c.circuit.blocks.flatMap((b) => [b.name, b.note]),
    ...PART_GROUPS.flatMap((g) => c.parts[g].map((x) => x.name)),
    ...c.flow.map((f) => f.label),
  ];
  if (others.some(half)) out.push("translation");
  return out;
}

// ── the one-language view ────────────────────────────────────────────────────

export type ConceptView = {
  title: string;
  problem: { problem: string; who_where: string; success: string };
  deliverables: string[];
  plan: { phase: string; week: string }[];
  blocks: { kind: CircuitKind; name: string; note: string }[];
  parts: { group: PartGroup; items: { name: string; qty: number }[] }[];
  flow: { label: string; decision: boolean }[];
  dimensions: { length_cm: number | null; width_cm: number | null; height_cm: number | null };
  questions: string[];
  imageUrl: string | null;
  model: "robot" | null;
};

/** The client's language, falling back to the other one for a line left blank. */
export function localizeConcept(title: Bi, c: ConceptContent, locale: Locale): ConceptView {
  const other: Locale = locale === "ar" ? "en" : "ar";
  const s = (b: Bi) => (b[locale].trim() || b[other].trim());
  return {
    title: s(title),
    problem: { problem: s(c.problem.problem), who_where: s(c.problem.who_where), success: s(c.problem.success) },
    deliverables: c.deliverables.map(s).filter(Boolean),
    plan: c.plan.map((r) => ({ phase: s(r.phase), week: r.week })).filter((r) => r.phase),
    blocks: c.circuit.blocks.map((b) => ({ kind: b.kind, name: s(b.name), note: s(b.note) })).filter((b) => b.name),
    parts: PART_GROUPS.map((group) => ({
      group,
      items: c.parts[group].map((x) => ({ name: s(x.name), qty: x.qty })).filter((x) => x.name),
    })).filter((g) => g.items.length > 0),
    flow: c.flow.map((f) => ({ label: s(f.label), decision: f.decision })).filter((f) => f.label),
    dimensions: c.dimensions,
    // Not filtered: answers are stored by question index.
    questions: c.questions.map(s),
    imageUrl: c.image_url,
    model: c.model,
  };
}

/** The client's answers as stored (one string per question), or null. */
export function readAnswers(value: unknown): string[] | null {
  const r = z.array(z.string()).max(CONCEPT_LIMITS.questionsMax).safeParse(value);
  return r.success ? r.data : null;
}

/** Validate what the answers form posts: one string per question, at least one filled. */
export function parseAnswers(raw: unknown, questionCount: number): string[] | null {
  const r = z.array(z.string().max(1000)).safeParse(raw);
  if (!r.success || r.data.length !== questionCount || questionCount < 1) return null;
  const answers = r.data.map((a) => a.trim());
  return answers.some((a) => a !== "") ? answers : null;
}

/** Concept tokens are generated in the database: 64 hex characters (two UUIDs). */
export const TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;
