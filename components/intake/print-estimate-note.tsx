"use client";

// "Make my file": the price of a 3D print, shown as soon as an STL is attached.
// Computed in the browser from the file (lib/intake/print-estimate.ts) with the
// owner's print rule — an upper figure for the model printed solid, labelled
// as an estimate the engineer confirms. Other file types show nothing.

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { formatQar } from "@/lib/format/money";
import { printEstimate, type PrintEstimate } from "@/lib/intake/print-estimate";
import type { QuoteRule } from "@/lib/studio/request-summary";

/** The estimate for the first attached .stl, or null (no STL, unreadable, still reading). */
export function usePrintEstimate(files: readonly File[], rule: QuoteRule | undefined): PrintEstimate | null {
  const [estimate, setEstimate] = useState<PrintEstimate | null>(null);
  const stl = files.find((f) => /\.stl$/i.test(f.name)) ?? null;
  useEffect(() => {
    let live = true;
    setEstimate(null);
    if (!stl || !rule) return;
    void stl
      .arrayBuffer()
      .then((buf) => live && setEstimate(printEstimate(buf, rule)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [stl, rule]);
  return estimate;
}

export function PrintEstimateNote({ estimate }: { estimate: PrintEstimate | null }) {
  const t = useTranslations("Intake");
  const locale = useLocale();
  if (!estimate) return null;
  return (
    <div className="tile space-y-1 p-4" data-testid="intake-print-estimate">
      <p className="text-sm font-semibold text-heading">{t("printEstimate", { price: formatQar(estimate.qar, locale, { decimals: 0 }) })}</p>
      <p className="text-xs leading-relaxed text-mutedtext">{t("printEstimateNote", { grams: estimate.grams })}</p>
    </div>
  );
}

/** Where a CNC job and a laser job start — the owner's two starting prices, never a quote. */
export function MakeStartNote({ start }: { start?: { cnc: number; laser: number } }) {
  const t = useTranslations("Intake");
  const locale = useLocale();
  if (!start) return null;
  const qar = (n: number) => formatQar(n, locale, { decimals: 0 });
  return (
    <p className="text-xs leading-relaxed text-mutedtext" data-testid="intake-make-start">
      {t("makeStart", { cnc: qar(start.cnc), laser: qar(start.laser) })}
    </p>
  );
}
