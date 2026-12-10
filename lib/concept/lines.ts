// The staff concept form keeps every list as a plain textarea: one item per
// line, columns separated by "|". These turn the textareas into concept content
// and back, so the engineer edits text, never JSON. Pure.
//
//   What you get / questions   English | Arabic
//   Work plan                  English | Arabic | week
//   Parts (one box per group)  English | Arabic | qty
//   How it works               English | Arabic | ?        (a third column "?" = decision point)
//   Wiring                     kind | English | Arabic | note English | note Arabic

import { CIRCUIT_KINDS, type Bi, type CircuitBlock, type CircuitKind, type ConceptContent } from "./schema";

const cols = (line: string) => line.split("|").map((c) => c.trim());

const rows = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

const bi = (en: string | undefined, ar: string | undefined): Bi => ({ en: en ?? "", ar: ar ?? "" });

/** "English | Arabic" per line. */
export function parseBiLines(text: string): Bi[] {
  return rows(text).map((l) => {
    const [en, ar] = cols(l);
    return bi(en, ar);
  });
}

export function formatBiLines(items: Bi[]): string {
  return items.map((b) => `${b.en} | ${b.ar}`).join("\n");
}

/** "English | Arabic | week" per line; a missing week stays blank. */
export function parsePlanLines(text: string): ConceptContent["plan"] {
  return rows(text).map((l) => {
    const [en, ar, week] = cols(l);
    return { phase: bi(en, ar), week: (week ?? "").slice(0, 12) };
  });
}

export function formatPlanLines(plan: ConceptContent["plan"]): string {
  return plan.map((r) => `${r.phase.en} | ${r.phase.ar} | ${r.week}`).join("\n");
}

/** "English | Arabic | qty" per line; a missing or bad qty is 1. */
export function parsePartLines(text: string): { name: Bi; qty: number }[] {
  return rows(text).map((l) => {
    const [en, ar, q] = cols(l);
    const n = Number((q ?? "").replace(/^[x×]/i, ""));
    const qty = Number.isInteger(n) && n >= 1 && n <= 999 ? n : 1;
    return { name: bi(en, ar), qty };
  });
}

export function formatPartLines(parts: { name: Bi; qty: number }[]): string {
  return parts.map((p) => `${p.name.en} | ${p.name.ar} | ${p.qty}`).join("\n");
}

/** "English | Arabic | ?" per line: a third column "?" marks a decision point. */
export function parseFlowLines(text: string): ConceptContent["flow"] {
  return rows(text).map((l) => {
    const [en, ar, mark] = cols(l);
    return { label: bi(en, ar), decision: (mark ?? "") === "?" };
  });
}

export function formatFlowLines(flow: ConceptContent["flow"]): string {
  return flow.map((f) => `${f.label.en} | ${f.label.ar}${f.decision ? " | ?" : ""}`).join("\n");
}

const isKind = (k: string): k is CircuitKind => (CIRCUIT_KINDS as readonly string[]).includes(k);

/** "kind | English | Arabic | note English | note Arabic"; an unknown kind is "other". */
export function parseBlockLines(text: string): CircuitBlock[] {
  return rows(text).map((l) => {
    const [kind, en, ar, noteEn, noteAr] = cols(l);
    const k = (kind ?? "").toLowerCase();
    return { kind: isKind(k) ? k : "other", name: bi(en, ar), note: bi(noteEn, noteAr) };
  });
}

export function formatBlockLines(blocks: CircuitBlock[]): string {
  return blocks
    .map((b) => {
      const base = `${b.kind} | ${b.name.en} | ${b.name.ar}`;
      return b.note.en || b.note.ar ? `${base} | ${b.note.en} | ${b.note.ar}` : base;
    })
    .join("\n");
}

/** A centimetre field: blank is null, anything else must be a number 0-10000. */
export function parseCm(raw: string): number | null | "bad" {
  const t = raw.trim().replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 10000 ? n : "bad";
}
