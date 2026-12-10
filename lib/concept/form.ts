// The staff concept form (Dashboard → lead → Concept) as plain strings, and
// the conversion to and from stored concept content. Pure: the client card and
// the server action use the same functions, so what the engineer sees in the
// form is exactly what is saved.

import { z } from "zod";

import {
  formatBiLines,
  formatBlockLines,
  formatFlowLines,
  formatPartLines,
  formatPlanLines,
  parseBiLines,
  parseBlockLines,
  parseCm,
  parseFlowLines,
  parsePartLines,
  parsePlanLines,
} from "./lines";
import { conceptContentSchema, type Bi, type ConceptContent } from "./schema";

export const conceptFormSchema = z.object({
  titleEn: z.string().max(200),
  titleAr: z.string().max(200),
  problemEn: z.string().max(400),
  problemAr: z.string().max(400),
  whoEn: z.string().max(400),
  whoAr: z.string().max(400),
  successEn: z.string().max(400),
  successAr: z.string().max(400),
  deliverables: z.string().max(4000),
  plan: z.string().max(4000),
  blocks: z.string().max(6000),
  partsBody: z.string().max(6000),
  partsElectronics: z.string().max(6000),
  partsSoftware: z.string().max(6000),
  flow: z.string().max(4000),
  lengthCm: z.string().max(20),
  widthCm: z.string().max(20),
  heightCm: z.string().max(20),
  questions: z.string().max(6000),
  imageUrl: z.string().max(600),
  model: z.enum(["", "robot"]),
});

export type ConceptForm = z.infer<typeof conceptFormSchema>;

/** Which form field a problem belongs to, so the card can point at it. */
export type ConceptFormField = keyof ConceptForm;

export type ConceptFromForm =
  | { ok: true; title: Bi; content: ConceptContent }
  | { ok: false; bad: ConceptFormField[] };

/** zod path of a content error → the form field that holds it. */
function fieldOf(path: PropertyKey[]): ConceptFormField {
  const [a, b] = path.map(String);
  switch (a) {
    case "problem":
      return b === "who_where" ? "whoEn" : b === "success" ? "successEn" : "problemEn";
    case "deliverables":
      return "deliverables";
    case "plan":
      return "plan";
    case "circuit":
      return "blocks";
    case "parts":
      return b === "electronics" ? "partsElectronics" : b === "software" ? "partsSoftware" : "partsBody";
    case "flow":
      return "flow";
    case "dimensions":
      return b === "width_cm" ? "widthCm" : b === "height_cm" ? "heightCm" : "lengthCm";
    case "questions":
      return "questions";
    case "image_url":
      return "imageUrl";
    default:
      return "model";
  }
}

export function conceptFromForm(f: ConceptForm): ConceptFromForm {
  const bad: ConceptFormField[] = [];
  const length = parseCm(f.lengthCm);
  const width = parseCm(f.widthCm);
  const height = parseCm(f.heightCm);
  if (length === "bad") bad.push("lengthCm");
  if (width === "bad") bad.push("widthCm");
  if (height === "bad") bad.push("heightCm");
  const title = { en: f.titleEn.trim(), ar: f.titleAr.trim() };
  if (title.en.length > 120) bad.push("titleEn");
  if (title.ar.length > 120) bad.push("titleAr");

  const candidate = {
    problem: {
      problem: { en: f.problemEn, ar: f.problemAr },
      who_where: { en: f.whoEn, ar: f.whoAr },
      success: { en: f.successEn, ar: f.successAr },
    },
    deliverables: parseBiLines(f.deliverables),
    plan: parsePlanLines(f.plan),
    circuit: { blocks: parseBlockLines(f.blocks) },
    parts: {
      body: parsePartLines(f.partsBody),
      electronics: parsePartLines(f.partsElectronics),
      software: parsePartLines(f.partsSoftware),
    },
    flow: parseFlowLines(f.flow),
    dimensions: {
      length_cm: length === "bad" ? null : length,
      width_cm: width === "bad" ? null : width,
      height_cm: height === "bad" ? null : height,
    },
    questions: parseBiLines(f.questions),
    image_url: f.imageUrl.trim() || null,
    model: f.model === "robot" ? ("robot" as const) : null,
  };
  const r = conceptContentSchema.safeParse(candidate);
  if (!r.success) for (const issue of r.error.issues) bad.push(fieldOf(issue.path));
  if (bad.length || !r.success) return { ok: false, bad: [...new Set(bad)] };
  return { ok: true, title, content: r.data };
}

export function formFromConcept(title: Bi, c: ConceptContent): ConceptForm {
  const cm = (n: number | null) => (n === null ? "" : String(n));
  return {
    titleEn: title.en,
    titleAr: title.ar,
    problemEn: c.problem.problem.en,
    problemAr: c.problem.problem.ar,
    whoEn: c.problem.who_where.en,
    whoAr: c.problem.who_where.ar,
    successEn: c.problem.success.en,
    successAr: c.problem.success.ar,
    deliverables: formatBiLines(c.deliverables),
    plan: formatPlanLines(c.plan),
    blocks: formatBlockLines(c.circuit.blocks),
    partsBody: formatPartLines(c.parts.body),
    partsElectronics: formatPartLines(c.parts.electronics),
    partsSoftware: formatPartLines(c.parts.software),
    flow: formatFlowLines(c.flow),
    lengthCm: cm(c.dimensions.length_cm),
    widthCm: cm(c.dimensions.width_cm),
    heightCm: cm(c.dimensions.height_cm),
    questions: formatBiLines(c.questions),
    imageUrl: c.image_url ?? "",
    model: c.model ?? "",
  };
}
