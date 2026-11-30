/**
 * The estimate engine: how far the site's estimates were from the engineer's
 * confirmed prices, and the correction to apply to the next estimate of the
 * same kind. Pure arithmetic over stored pairs (price_estimates, migration
 * 0117) — no model, no network.
 *
 *   factor    the median of confirmed / estimate over the newest pairs. A
 *             median, so one odd job does not move every later price.
 *   applied   only from MIN_SAMPLES confirmed pairs on; before that the
 *             estimate is shown as the rule computed it.
 *   limits    a correction never more than halves or doubles an estimate.
 *   accuracy  100 minus the median distance from the confirmed price, in
 *             percent — what the dashboard shows the owner.
 */

export const ESTIMATE_KINDS = ["print_case", "cnc", "laser", "sourced_part", "assembly", "other"] as const;
export type EstimateKind = (typeof ESTIMATE_KINDS)[number];

export const isEstimateKind = (v: unknown): v is EstimateKind => (ESTIMATE_KINDS as readonly unknown[]).includes(v);

/** Fewer confirmed pairs than this: no correction yet. */
export const MIN_SAMPLES = 3;
/** Only the newest pairs count, so the rule follows today's prices. */
export const WINDOW = 20;
const MIN_FACTOR = 0.5;
const MAX_FACTOR = 2;

/** One estimate with its confirmed price; pairs are given newest first. */
export type EstimatePair = { kind: EstimateKind; estimate: number; confirmed: number };

export type Correction = {
  kind: EstimateKind;
  /** Confirmed pairs used (at most WINDOW). */
  samples: number;
  /** Multiply an estimate by this. 1 until there are enough samples. */
  factor: number;
  applied: boolean;
  /** 0-100, null with no samples. */
  accuracyPct: number | null;
};

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

const usable = (p: EstimatePair) => Number.isFinite(p.estimate) && Number.isFinite(p.confirmed) && p.estimate > 0 && p.confirmed > 0;

export function correctionFor(kind: EstimateKind, pairs: readonly EstimatePair[]): Correction {
  const mine = pairs.filter((p) => p.kind === kind && usable(p)).slice(0, WINDOW);
  if (mine.length === 0) return { kind, samples: 0, factor: 1, applied: false, accuracyPct: null };
  const miss = median(mine.map((p) => Math.abs(p.confirmed - p.estimate) / p.confirmed));
  const accuracyPct = Math.max(0, Math.round(100 - miss * 100));
  if (mine.length < MIN_SAMPLES) return { kind, samples: mine.length, factor: 1, applied: false, accuracyPct };
  const raw = median(mine.map((p) => p.confirmed / p.estimate));
  const factor = Math.round(Math.min(Math.max(raw, MIN_FACTOR), MAX_FACTOR) * 100) / 100;
  return { kind, samples: mine.length, factor, applied: factor !== 1, accuracyPct };
}

export type Corrections = Record<EstimateKind, Correction>;

export function corrections(pairs: readonly EstimatePair[]): Corrections {
  return Object.fromEntries(ESTIMATE_KINDS.map((k) => [k, correctionFor(k, pairs)])) as Corrections;
}

/** No stored pairs (or the table does not exist yet): every estimate stays as computed. */
export const NO_CORRECTIONS: Corrections = corrections([]);

/** An estimate after its kind's correction, rounded UP to `step` QAR like every other quote. */
export function corrected(estimate: number, c: Correction | undefined, step = 5): number {
  const v = estimate * (c?.factor ?? 1);
  return Math.ceil(Math.round(v * 100) / 100 / step) * step;
}
