// Redesign switches the owner decides (handoff prompt, 9 Dec 2026).

/**
 * Typical price ranges on the Home cards and the Prices page. The owner asked
 * to confirm the ranges before they are published: set this to false to ship
 * the pages without any range ("Every project gets its own quote" stays).
 */
export const SHOW_PRICE_RANGES = true;

/** Typical price per project type, QAR, one unit. The single source for Home and Prices. */
export const PRICE_RANGES = {
  decorative: [150, 600],
  functional: [250, 1200],
  mechanism: [1200, 4000],
  smart: [1800, 5500],
  exhibition: [2500, 7000],
  software: [3000, 9000],
  large: [7000, 15000],
} as const satisfies Record<string, readonly [number, number]>;

export type PriceRangeId = keyof typeof PRICE_RANGES;

/** "250 – 1,200" with Latin digits in both languages (the site shows prices that way). */
export function formatRange(id: PriceRangeId): string {
  const [lo, hi] = PRICE_RANGES[id];
  const f = (n: number) => n.toLocaleString("en-US");
  return `${f(lo)} – ${f(hi)}`;
}
