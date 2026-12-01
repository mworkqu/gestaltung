/**
 * The cost ladder inside the paid report: what the project costs if the
 * customer stops at the parts, adds the printed case, or has it wired and
 * tested by us — plus the engineer's hourly rate. Pure.
 *
 * Every number here is computed from stored data: the store's listed prices
 * (quoteBreakdown), the print rule (store_settings.studio_quote_rule), the
 * assembly rule (store_settings.engineer_services) and the engineer's hour
 * (store_settings.evaluation). Nothing comes from a model. Where the data is
 * not there yet the rung has NO number and says the engineer's quote is to
 * come; a rung never shows a guess.
 *
 *   firm       computed from listed prices or a fixed rule
 *   estimate   computed by a rule from a weight we estimated; the engineer
 *              confirms it (and the estimate engine learns from that)
 *   pending    not enough stored data: the engineer quotes it
 */

import type { QuoteBreakdown } from "@/lib/studio/request-summary";
import type { Quote } from "@/lib/services/quote";

import { corrected, type Correction } from "./learn";

export type RungId = "parts" | "case" | "wired";
export type RungState = "firm" | "estimate" | "pending";

export type Rung = {
  id: RungId;
  state: RungState;
  /** What this step adds. null = the engineer's quote to come. */
  addQar: number | null;
  /** Everything up to and including this step. null once any step below has no number. */
  totalQar: number | null;
};

export type Ladder = {
  /** Two steps for a circuit-only report (parts, wired), three otherwise. */
  rungs: Rung[];
  /** Different parts on the list / how many of them the store lists a price for. */
  partKinds: number;
  pricedKinds: number;
  /** Parts we would have to source: on the list, no listed price, in no total. */
  toSource: { name: string; name_ar: string; quantity: number }[];
  /** Grams the case price was computed from (0 = no case designed yet). */
  caseGrams: number;
  /** The case weight is measured from the print files, not estimated from the layout. */
  caseMeasured: boolean;
  /** What the print rule gave before the learned correction (what is stored as the estimate). */
  caseRuleQar: number | null;
  /** Parts and connections the assembly rule counted. */
  assembly: { components: number; connections: number; days: number } | null;
  engineerHourQar: number;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export function costLadder(input: {
  breakdown: QuoteBreakdown;
  /** doc.printed exists (the Print step measured the weight). */
  caseMeasured: boolean;
  /** quoteService("assembly", …) when the wiring exists, else null. */
  assembly: Quote | null;
  engineerHourQar: number;
  /** The learned correction for printed-case estimates. */
  caseCorrection?: Correction;
  /** false for a circuit-only report: no case step, and the wiring total sits on the parts alone. */
  includeCase?: boolean;
}): Ladder {
  const b = input.breakdown;
  const toSource = b.components.filter((c) => c.price_qar === null).map((c) => ({ name: c.name, name_ar: c.name_ar, quantity: c.quantity }));
  const partKinds = b.components.length;

  const parts: Rung =
    partKinds === 0
      ? { id: "parts", state: "pending", addQar: null, totalQar: null }
      : { id: "parts", state: "firm", addQar: round2(b.partsQar), totalQar: round2(b.partsQar) };

  const hasCase = b.printedGrams > 0;
  const caseRuleQar = hasCase ? round2(b.printQar) : null;
  // A measured weight is priced by the rule as it is; an estimated one gets the learned correction.
  const caseQar = caseRuleQar === null ? null : input.caseMeasured ? caseRuleQar : corrected(caseRuleQar, input.caseCorrection);
  const caseRung: Rung = {
    id: "case",
    state: caseQar === null ? "pending" : "estimate",
    addQar: caseQar,
    totalQar: caseQar !== null && parts.totalQar !== null ? round2(parts.totalQar + caseQar) : null,
  };

  const withCase = input.includeCase !== false;
  const below = withCase ? caseRung.totalQar : parts.totalQar;
  const a = input.assembly;
  const wired: Rung = {
    id: "wired",
    state: a ? "firm" : "pending",
    addQar: a ? a.total_qar : null,
    totalQar: a && below !== null ? round2(below + a.total_qar) : null,
  };

  return {
    rungs: withCase ? [parts, caseRung, wired] : [parts, wired],
    partKinds,
    pricedKinds: partKinds - toSource.length,
    toSource,
    caseGrams: withCase ? b.printedGrams : 0,
    caseMeasured: withCase && hasCase && input.caseMeasured,
    caseRuleQar: withCase ? caseRuleQar : null,
    assembly: a ? { components: a.components, connections: a.connections, days: a.days } : null,
    engineerHourQar: input.engineerHourQar,
  };
}

/** The highest total the ladder can state, for the owner report's check against the expected amount. */
export function ladderTop(l: Ladder): number | null {
  const known = l.rungs.map((r) => r.totalQar).filter((t): t is number => t !== null);
  return known.length ? Math.max(...known) : null;
}
