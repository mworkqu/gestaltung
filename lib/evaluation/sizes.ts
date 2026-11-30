/**
 * Project sizes: what a customer sees instead of the old build tiers.
 *
 * The size is decided by CODE from what the build contains (lib/studio/tiers.ts
 * classifies the idea card), never from who the visitor says they are — nobody
 * gets a lower price by calling themselves a student. The one thing the
 * visitor's own answer can do is RAISE the size: a product that will be sold
 * to others is a Launch project whatever its part count.
 *
 * Pure. Prices come from lib/evaluation/settings.ts, never from a model.
 */

import { tierOf, type SpecLike, type TierId } from "@/lib/studio/tiers";
import type { EvaluationSettings, ExpectedBand, SizeId } from "./settings";

const SIZE_OF_TIER: Record<TierId, SizeId> = { explorer: "spark", maker: "build", engineer: "lab" };

const RANK: Record<SizeId, number> = { spark: 0, build: 1, lab: 2, launch: 3 };

export const sizeRank = (id: SizeId): number => RANK[id];

/** The size a stored tier id maps to; an unknown id is the smallest size. */
export function sizeOfTier(tier: string | null | undefined): SizeId {
  return tier && Object.hasOwn(SIZE_OF_TIER, tier) ? SIZE_OF_TIER[tier as TierId] : "spark";
}

/** The project's size: its build tier, raised to Launch when it will be sold to others. */
export function sizeFor(spec: SpecLike | null | undefined, opts: { forSale?: boolean } = {}): SizeId {
  if (opts.forSale) return "launch";
  return SIZE_OF_TIER[tierOf(spec).id];
}

/** What the full report costs for a size, in whole QAR. */
export function reportPriceQar(size: SizeId, settings: EvaluationSettings): number {
  return settings.report_qar[size];
}

export type BandCheck = "below" | "inside" | "above";

/** Owner report only: where a computed project total sits against the expected amount for its size. */
export function bandCheck(totalQar: number, band: ExpectedBand): BandCheck {
  if (totalQar < band.min) return "below";
  if (band.max !== null && totalQar > band.max) return "above";
  return "inside";
}
