import { getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { IsolatedTitle } from "@/components/ltr-isolate";
import { getOccasions } from "@/lib/store/public-catalog";
import {
  activeOccasions,
  formatOccasionDate,
  occasionBanner,
  occasionHref,
  occasionTitle,
  qatarToday,
} from "@/lib/occasions";
import { cn } from "@/lib/utils";

// The seasonal banner (P3-07): the first occasion that is ON today (Qatar
// date) as a slim dated strip with a link to its collection page, or nothing.
// Server component, cookie-free: the pages that render it stay static / ISR
// (the date is read at render time and refreshed with the 5-minute cache).
// Rendered at the top of the default /store listing. Occasion text comes from the data; only the chrome
// ("On now", "Shop the collection") comes from the Occasions messages.
export async function OccasionBanner({ locale }: { locale: string }) {
  const occasions = await getOccasions();
  const today = qatarToday();
  const [occasion] = activeOccasions(occasions, today);
  if (!occasion) return null;

  const t = await getTranslations("Occasions");
  const title = occasionTitle(occasion, locale);
  const line = occasionBanner(occasion, locale);
  const range = t("range", {
    start: formatOccasionDate(occasion.start, locale),
    end: formatOccasionDate(occasion.end, locale),
  });

  return (
    <section
      aria-label={title}
      className="g-card flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
    >
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-semibold text-signal">
          {t("onNow")}
          <span className="font-normal text-steel"> · {range}</span>
        </p>
        <p className="text-lg font-semibold text-navy">
          <IsolatedTitle text={title} locale={locale} />
        </p>
        {line && (
          <p className="text-sm leading-relaxed text-steel">
            <IsolatedTitle text={line} locale={locale} />
          </p>
        )}
      </div>
      <Link
        href={occasionHref(occasion)}
        className="g-link inline-flex min-h-11 shrink-0 items-center gap-1 self-start sm:self-center"
      >
        {t("shop")}
        <ArrowRight className={cn("h-4 w-4", locale === "ar" && "-scale-x-100")} aria-hidden />
      </Link>
    </section>
  );
}
