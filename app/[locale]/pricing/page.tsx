import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { PricingViewed } from "@/components/analytics/pricing-viewed";
import { TrackClick } from "@/components/analytics/track-click";
import { PRICE_RANGES, SHOW_PRICE_RANGES, formatRange, type PriceRangeId } from "@/lib/redesign/flags";
import { pageMetadata } from "@/lib/seo";
import { cn } from "@/lib/utils";

// Prices (redesign, Dec 2026): typical ranges per project type and four rules.
// Static. Ranges come only from lib/redesign/flags.ts; with SHOW_PRICE_RANGES
// off the price column and every range text disappear.
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "R.prices" });
  return pageMetadata({ locale, path: "/pricing", title: t("metaTitle"), description: t("metaDescription") });
}

const TYPES = Object.keys(PRICE_RANGES) as PriceRangeId[];
const RULES = [1, 2, 3, 4] as const;

export default async function PricingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("R.prices");
  const arrow = cn("h-4 w-4", locale === "ar" && "-scale-x-100");

  return (
    <main className="g-container flex flex-col gap-8 py-10 sm:py-14">
      <PricingViewed />
      <div className="flex max-w-[720px] flex-col gap-3">
        <h1 className="g-h1">{t("title")}</h1>
        <p className="g-lead">{t(SHOW_PRICE_RANGES ? "subRanges" : "subNoRanges")}</p>
      </div>

      {/* Table on tablet and up; stacked rows on a phone (no horizontal scroll). */}
      <div className="g-card overflow-hidden" role="table" aria-label={t("title")}>
        <div role="rowgroup" className="hidden border-b border-line bg-canvas sm:block">
          <div
            role="row"
            className={cn("grid gap-4 px-6 py-3 text-sm font-semibold text-steel", SHOW_PRICE_RANGES ? "grid-cols-[1.1fr_1.6fr_1fr]" : "grid-cols-[1fr_1.6fr]")}
          >
            <span role="columnheader">{t("colType")}</span>
            <span role="columnheader">{t("colExample")}</span>
            {SHOW_PRICE_RANGES && (
              <span role="columnheader" className="text-end">
                {t("colPrice")}
              </span>
            )}
          </div>
        </div>
        <div role="rowgroup">
          {TYPES.map((id) => (
            <div
              key={id}
              role="row"
              className={cn(
                "flex flex-col gap-1 border-b border-line px-5 py-4 last:border-b-0 sm:grid sm:items-center sm:gap-4 sm:px-6",
                SHOW_PRICE_RANGES ? "sm:grid-cols-[1.1fr_1.6fr_1fr]" : "sm:grid-cols-[1fr_1.6fr]",
              )}
            >
              <span role="cell" className="font-semibold text-navy">
                {t(id)}
              </span>
              <span role="cell" className="g-muted">
                {t(`${id}Text`)}
              </span>
              {SHOW_PRICE_RANGES && (
                <span role="cell" className="font-semibold tabular-nums text-navy sm:text-end" dir="ltr">
                  {t("price", { range: formatRange(id) })}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>

      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {RULES.map((n) => (
          <li key={n} className="g-card flex flex-col gap-1.5 p-5">
            <h2 className="g-h3">{t(`rule${n}Title`)}</h2>
            <p className="g-muted">{t(`rule${n}Text`)}</p>
          </li>
        ))}
      </ul>

      <div>
        <TrackClick event="path_chosen" params={{ path: "plan" }}>
          <Link href="/projects/new" className="g-btn-primary">
            {t("cta")}
            <ArrowRight className={arrow} aria-hidden />
          </Link>
        </TrackClick>
      </div>
    </main>
  );
}
