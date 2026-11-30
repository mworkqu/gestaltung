/**
 * The front door's router: from the visitor's own words and the names of the
 * files they attached, which of the four paths fits.
 *
 *   parts    they know what they need            -> the store
 *   circuit  they have parts, need them connected -> a circuit report
 *   make     they already have a design           -> making (print, CNC, laser)
 *   product  they have an idea                    -> the full path
 *
 * Rules in code, not a model: same input, same answer. It is a SUGGESTION — the
 * page says what it understood in one sentence and the visitor confirms or
 * changes it; nothing is ever routed silently. It does not choose a
 * manufacturing method (the engineer does).
 */

import { normalizeText } from "@/lib/text/normalize";

export const INTAKE_PATHS = ["parts", "circuit", "make", "product"] as const;
export type IntakePath = (typeof INTAKE_PATHS)[number];

/** Why a path was suggested. One message key per code (`Intake.why_<code>`). */
export type IntakeReason = "design_file" | "make_words" | "circuit_words" | "parts_words" | "idea";

export type IntakeSuggestion = { path: IntakePath; reason: IntakeReason };

/** Design files a workshop can make from. */
const DESIGN_EXT = new Set(["stl", "step", "stp", "dxf", "iges", "igs", "3mf", "obj", "dwg"]);

export function isDesignFile(name: string): boolean {
  const dot = name.lastIndexOf(".");
  return dot >= 0 && DESIGN_EXT.has(name.slice(dot + 1).toLowerCase());
}

// Phrases, not single words: "connect" alone appears in half of all product
// ideas ("a lamp that connects to wifi"). Arabic is written already folded the
// way normalizeText folds it (alef, ya, ta marbuta).
const CIRCUIT = [
  "how do i connect", "how to connect", "how do i wire", "how to wire", "wire it", "wiring",
  "circuit diagram", "schematic", "pinout", "pin out", "breadboard", "which pin",
  "كيف اوصل", "توصيل", "مخطط الدائره", "مخطط دائره", "مخطط التوصيل", "لوحه التجارب", "اي منفذ",
];
const MAKE = [
  "3d print", "print this", "print my", "print it", "cnc", "laser cut", "laser-cut", "machine this", "machine my",
  "manufacture my", "manufacture this", "make my file", "my stl", "my step", "my dxf", "my drawing",
  "طباعه ثلاثيه", "اطبع", "طباعه", "قص ليزر", "قص بالليزر", "تصنيع", "خراطه", "ملف stl",
];
const PARTS = [
  "do you have", "do you sell", "in stock", "price of", "how much is", "i want to buy", "i need to buy",
  "where can i buy", "looking for a", "looking for an",
  "هل عندكم", "عندكم", "هل يتوفر", "متوفر", "كم سعر", "سعر", "اريد شراء", "ابغي اشتري", "ابي اشتري", "ابحث عن",
];
// Words that mean "work it out for me": with these, buy-words do not make it a parts request.
const IDEA = [
  "device", "system", "robot", "project", "prototype", "product", "build", "design", "invent", "idea", "automatic",
  "جهاز", "نظام", "روبوت", "مشروع", "نموذج", "منتج", "ابني", "اصمم", "فكره", "تلقائي",
];

const has = (text: string, phrases: readonly string[]) => phrases.some((p) => text.includes(p));

/** The path to suggest for this text and these attachments. */
export function suggestPath(input: { text: string; fileNames?: readonly string[] }): IntakeSuggestion {
  const text = ` ${normalizeText(input.text).replace(/\s+/g, " ").trim()} `;
  const files = input.fileNames ?? [];

  if (files.some(isDesignFile)) return { path: "make", reason: "design_file" };
  if (has(text, CIRCUIT)) return { path: "circuit", reason: "circuit_words" };
  if (has(text, MAKE)) return { path: "make", reason: "make_words" };
  if (has(text, PARTS) && !has(text, IDEA)) return { path: "parts", reason: "parts_words" };
  return { path: "product", reason: "idea" };
}

export const isIntakePath = (v: unknown): v is IntakePath =>
  typeof v === "string" && (INTAKE_PATHS as readonly string[]).includes(v);
