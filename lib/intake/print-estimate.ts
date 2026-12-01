/**
 * The price shown at once when a visitor attaches an STL to "make my file".
 * Pure. It is the owner's 3D-print rule (store_settings.studio_quote_rule)
 * applied to the weight of the model PRINTED SOLID in PLA — the heaviest it
 * can be — so it is an upper figure, labelled as an estimate the engineer
 * confirms. Nothing here guesses an infill, a material or a print time.
 */

import { printPrice, type QuoteRule } from "@/lib/studio/request-summary";
import { gramsFromVolume } from "@/lib/studio/weight";

import { stlVolumeMm3 } from "./stl-volume";

export type PrintEstimate = { grams: number; qar: number };

/** Models heavier than this are not priced by the rule (the engineer quotes them). */
export const PRINT_ESTIMATE_MAX_GRAMS = 5000;

export function printEstimate(buf: ArrayBuffer, rule: QuoteRule): PrintEstimate | null {
  const volume = stlVolumeMm3(buf);
  if (volume === null) return null;
  const grams = gramsFromVolume(volume, "PLA");
  if (grams <= 0 || grams > PRINT_ESTIMATE_MAX_GRAMS) return null;
  // Rounded UP to QAR 5, like every other quote on the site.
  return { grams, qar: Math.ceil(printPrice(grams, rule) / 5) * 5 };
}
