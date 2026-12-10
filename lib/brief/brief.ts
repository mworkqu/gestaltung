// The project brief on /projects/new (redesign, Dec 2026): a short interview
// about the PROBLEM. The client never designs anything; our team does the
// product design, engineering, electronics and software after the brief.
// Pure: shared by the wizard (components/brief), the "What we understood" route
// (app/api/brief-understand) and the lead intake (lib/leads/parse.ts).

import { z } from "zod";

export const USERS = ["public", "staff", "visitors", "investors"] as const;
export const PLACES = ["indoor", "outdoor", "wet", "moving"] as const;
export const STAGES = ["idea", "sketch", "prototype", "working"] as const;
export const PURPOSES = ["prove", "demo", "exhibition", "pilot", "batch"] as const;
export const TIMINGS = ["none", "weeks", "deadline"] as const;

/** English labels for staff (the lead text). The visitor sees R.brief.* in their language. */
export const OPTION_LABELS: Record<string, string> = {
  public: "Customers or the public",
  staff: "Staff or operators",
  visitors: "Visitors at an event",
  investors: "Investors or decision makers",
  indoor: "Indoors",
  outdoor: "Outdoors, sun and heat",
  wet: "Near water or dust",
  moving: "Moving or handheld",
  idea: "Just an idea",
  sketch: "Sketches or drawings",
  prototype: "An early prototype exists",
  working: "Working, needs a better version",
  prove: "Prove it works",
  demo: "Investor or client demo",
  exhibition: "Exhibition or launch",
  pilot: "Pilot with real users",
  batch: "Small batch",
  none: "No fixed date",
  weeks: "In 3 to 6 weeks",
  deadline: "Hard deadline",
};

/** Per-field caps. Chosen so the whole lead text stays under the inquiries.message limit (8000, migration 0103). */
export const LIMITS = {
  problem: 1500,
  why: 500,
  success: 800,
  tried: 500,
  must: 500,
  links: 500,
  deadline: 40,
  qty: 20,
  budget: 60,
  company: 120,
  understood: 350,
  ask: 300,
} as const;

export type BriefAnswers = {
  problem: string;
  why: string;
  users: string[];
  places: string[];
  success: string;
  tried: string;
  must: string;
  stage: string;
  purposes: string[];
  links: string;
  timing: string;
  deadline: string;
  qty: string;
  budget: string;
  company: string;
};

export const EMPTY_ANSWERS: BriefAnswers = {
  problem: "",
  why: "",
  users: [],
  places: [],
  success: "",
  tried: "",
  must: "",
  stage: "",
  purposes: [],
  links: "",
  timing: "",
  deadline: "",
  qty: "",
  budget: "",
  company: "",
};

export const UNDERSTOOD_FIELDS = ["problem", "who_where", "success"] as const;
export type UnderstoodField = (typeof UNDERSTOOD_FIELDS)[number];

/** One line of "What we understood": the text, and whether the client wrote or changed it. */
export type UnderstoodLine = { text: string; own: boolean };
export type Understanding = Record<UnderstoodField, UnderstoodLine>;

export const EMPTY_UNDERSTANDING: Understanding = {
  problem: { text: "", own: false },
  who_where: { text: "", own: false },
  success: { text: "", own: false },
};

const str = (max: number) =>
  z
    .unknown()
    .optional()
    .transform((v) => (typeof v === "string" || typeof v === "number" ? String(v) : "").trim().slice(0, max));

const pick = <T extends readonly string[]>(list: T) =>
  z
    .unknown()
    .optional()
    .transform((v) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && list.includes(x)))] : []));

const one = <T extends readonly string[]>(list: T) =>
  z
    .unknown()
    .optional()
    .transform((v) => (typeof v === "string" && list.includes(v) ? v : ""));

const answersSchema = z.object({
  problem: str(LIMITS.problem),
  why: str(LIMITS.why),
  users: pick(USERS),
  places: pick(PLACES),
  success: str(LIMITS.success),
  tried: str(LIMITS.tried),
  must: str(LIMITS.must),
  stage: one(STAGES),
  purposes: pick(PURPOSES),
  links: str(LIMITS.links),
  timing: one(TIMINGS),
  deadline: str(LIMITS.deadline),
  qty: str(LIMITS.qty),
  budget: str(LIMITS.budget),
  company: str(LIMITS.company),
});

/** Any posted value → a clean BriefAnswers (unknown options dropped, text trimmed and capped). Never throws. */
export function cleanAnswers(raw: unknown): BriefAnswers {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const a = answersSchema.parse(obj);
  return { ...a, deadline: a.timing === "deadline" ? a.deadline : "" };
}

/** Any posted value → a clean Understanding (each line trimmed, one paragraph, capped). Never throws. */
export function cleanUnderstanding(raw: unknown): Understanding {
  const o = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out = { ...EMPTY_UNDERSTANDING };
  for (const f of UNDERSTOOD_FIELDS) {
    const line = (o[f] ?? {}) as Record<string, unknown>;
    const text = typeof line.text === "string" ? line.text.replace(/\s+/g, " ").trim().slice(0, LIMITS.understood) : "";
    out[f] = { text, own: text ? line.own === true : false };
  }
  return out;
}

const NONE = "(not answered)";
const block = (question: string, answer: string) => `${question}\n${answer || NONE}`;
const list = (ids: string[]) => (ids.length ? ids.map((id) => OPTION_LABELS[id] ?? id).join(", ") : NONE);

const UNDERSTOOD_LABELS: Record<UnderstoodField, string> = {
  problem: "The problem",
  who_where: "Who and where",
  success: "Success looks like",
};

/**
 * The brief as plain text for staff: every question in English with the
 * client's answer under it (in their own words and language), then the
 * "What we understood" block. Empty string when the problem is missing.
 */
export function briefLeadText(a: BriefAnswers, u: Understanding, locale: string): string {
  if (!a.problem.trim()) return "";
  const timing = a.timing ? `${OPTION_LABELS[a.timing]}${a.timing === "deadline" && a.deadline ? ` (${a.deadline})` : ""}` : NONE;
  const understood = UNDERSTOOD_FIELDS.filter((f) => u[f].text).map(
    (f) => `${UNDERSTOOD_LABELS[f]}: ${u[f].text}${u[f].own ? " [client's own wording]" : ""}`,
  );
  return [
    "PROJECT BRIEF",
    `Written in ${locale === "ar" ? "Arabic" : "English"}.`,
    ["1. Problem", block("What problem are you trying to solve?", a.problem), block("Why does it matter now?", a.why)].join("\n\n"),
    ["2. Users", `Main users: ${list(a.users)}`, `Where it will be used: ${list(a.places)}`].join("\n"),
    [
      "3. Success",
      block("When it works, what happens?", a.success),
      block("What exists today, or what have you tried?", a.tried),
      block("Any must-haves or limits?", a.must),
    ].join("\n\n"),
    ["4. Stage", `Stage: ${a.stage ? OPTION_LABELS[a.stage] : NONE}`, `What is this build for: ${list(a.purposes)}`].join("\n"),
    ["5. References", block("Links:", a.links), "Files: see the list above."].join("\n"),
    [
      "6. Timing, quantity and budget",
      `Timing: ${timing}`,
      `How many units: ${a.qty || NONE}`,
      `Budget range (QAR): ${a.budget || NONE}`,
    ].join("\n"),
    ["7. Contact", `Company or organisation: ${a.company || NONE}`].join("\n"),
    understood.length
      ? ["WHAT WE UNDERSTOOD (AI summary shown to the client; lines they changed are marked)", ...understood].join("\n")
      : "WHAT WE UNDERSTOOD: no summary (AI off or not reached).",
  ].join("\n\n");
}
