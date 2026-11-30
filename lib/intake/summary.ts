/**
 * The free idea summary: what a visitor gets before paying anything. It says
 * what we understood and how big the project is, and names the price of the
 * full report. It deliberately holds NO part names, NO prices of parts and NO
 * wiring — those are the paid report. Pure; every number comes from the
 * settings or from counting the idea card, never from a model.
 */

import { reportPriceQar, sizeFor } from "@/lib/evaluation/sizes";
import type { EvaluationSettings, SizeId } from "@/lib/evaluation/settings";
import type { ProductSpec } from "@/lib/studio/schema";
import { classify, countParts, type PartCount, type TierReason } from "@/lib/studio/tiers";

import type { Intake } from "./intake";

export type IdeaSummary = {
  name: string;
  oneLine: string;
  goal: string;
  how: string;
  /** What it must do, in the visitor's terms (the card's features). */
  features: string[];
  /** How many of each kind of part — counts only, never names. */
  counts: PartCount;
  size: SizeId;
  reportQar: number;
  /** Things a person must look at (reason codes; one message key each). */
  notes: TierReason[];
  scaleNote: string | null;
};

export function ideaSummary(
  spec: ProductSpec | null | undefined,
  intake: Pick<Intake, "forSale" | "path"> | null,
  settings: EvaluationSettings,
): IdeaSummary | null {
  if (!spec) return null;
  const { reasons } = classify(spec);
  const size = sizeFor(spec, { forSale: intake?.forSale });
  const u = spec.understanding;
  return {
    name: spec.name,
    oneLine: spec.oneLine,
    goal: u?.goal?.trim() || spec.oneLine,
    how: u?.howItWorks?.trim() ?? "",
    features: spec.features.map((f) => f.trim()).filter(Boolean),
    counts: countParts(spec),
    size,
    // A circuit-only request has its own, smaller price.
    reportQar: intake?.path === "circuit" ? settings.circuit_report_qar : reportPriceQar(size, settings),
    notes: [...new Set(reasons)],
    scaleNote: spec.scaleNote?.trim() || null,
  };
}
