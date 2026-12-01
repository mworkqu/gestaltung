import { Fragment } from "react";
import { getTranslations } from "next-intl/server";
import {
  ArrowRight,
  Box,
  ChevronDown,
  ChevronRight,
  CircuitBoard,
  ListChecks,
} from "lucide-react";

import { Link } from "@/i18n/navigation";
import { getPriceRules } from "@/lib/store/public-catalog";
import { formatQar } from "@/lib/format/money";
import { cn } from "@/lib/utils";

// Building blocks of the marketing pages (home, how-it-works, design, store; P3-03). Server
// components only: nothing here reads cookies or headers, so the pages stay
// static / ISR. Tokens come from DESIGN.md section 10; the one addition is the
// larger hero scale (V2_TITLE), shared by the four v2 heroes.

/** v2 hero h1: visibly larger than .title-page (36 / 48 / 48 px). 34 px on phones so the CTA stays above the fold. */
export const V2_TITLE =
  "text-balance text-[2.125rem] font-extrabold leading-[1.08] tracking-tight text-heading sm:text-6xl sm:leading-[1.05] lg:text-[4.5rem] lg:leading-[1.03]";

/** Blueprint motif for the hero card only (DESIGN.md: blueprint in hero and dividers). Decorative; the card needs `relative overflow-hidden`. */
export function BlueprintDecor() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      <div className="bg-blueprint-grid absolute inset-0 opacity-40 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
      <span className="absolute -end-24 -top-24 hidden h-80 w-80 rounded-full border border-borderstrong opacity-70 sm:block" />
      <span className="absolute -end-40 -top-40 hidden h-[34rem] w-[34rem] rounded-full border border-dashed border-borderstrong/70 opacity-70 sm:block" />
    </div>
  );
}

/** Kicker + h2 (+ optional line) above a section. */
export function SectionHead({
  kicker,
  title,
  intro,
  id,
  className,
}: {
  kicker?: string;
  title: string;
  intro?: string;
  id?: string;
  className?: string;
}) {
  return (
    <div className={cn("max-w-2xl space-y-2", className)}>
      {kicker && <span className="kicker block text-cobalt">{kicker}</span>}
      <h2 id={id} className="text-balance title-section">
        {title}
      </h2>
      {intro && <p className="text-sm leading-relaxed text-body sm:text-base">{intro}</p>}
    </div>
  );
}

/** Icon chip + title + text, the head of a path / outcome tile. */
export function ChoiceHead({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface text-cobalt shadow-neu-sm"
          aria-hidden
        >
          {icon}
        </span>
        <h3 className="title-card">{title}</h3>
      </div>
      <p className="text-sm leading-relaxed text-body">{text}</p>
    </div>
  );
}

/**
 * "From an idea to a report" in one picture (2026-12-01): describing the idea
 * and reading its summary are not charged; the full report is, from the price
 * of the smallest project size. The price is data (store_settings.evaluation
 * through the cached, cookie-free getter), so this is safe on static pages.
 * Links to /pricing for the sizes and the steps after the report.
 */
export async function IdeaFlow({ locale }: { locale: string }) {
  const t = await getTranslations({ locale, namespace: "SiteV2" });
  const rules = await getPriceRules();
  const from = formatQar(Math.min(...Object.values(rules.evaluation.report_qar)), locale, { decimals: 0 });
  const isRtl = locale === "ar";
  const arrow = cn("h-4 w-4", isRtl && "-scale-x-100");

  const steps = [
    { icon: ListChecks, title: t("flowStep1Title"), badge: t("flowNoCharge"), text: t("flowStep1Text"), paid: false },
    { icon: CircuitBoard, title: t("flowStep2Title"), badge: t("flowNoCharge"), text: t("flowStep2Text"), paid: false },
    { icon: Box, title: t("flowStep3Title"), badge: t("flowFrom", { price: from }), text: t("flowStep3Text"), paid: true },
  ];

  return (
    <section aria-labelledby="v2-flow" className="neu animate-fade-up space-y-8 card-pad" data-testid="home-idea-flow">
      <SectionHead id="v2-flow" kicker={t("flowKicker")} title={t("flowHeading")} intro={t("flowIntro")} />

      {/* The diagram: three steps joined by connectors. Phones stack them top to bottom. */}
      <div role="list" aria-label={t("flowLabel")} className="flex flex-col lg:flex-row lg:items-stretch">
        {steps.map(({ icon: Icon, title, badge, text, paid }, i) => (
          <Fragment key={title}>
            {i > 0 && (
              <div aria-hidden className="flex items-center justify-center py-2 text-faint lg:px-3 lg:py-0">
                <ChevronDown className="h-5 w-5 lg:hidden" strokeWidth={1.75} />
                <ChevronRight className={cn("hidden h-5 w-5 lg:block", isRtl && "-scale-x-100")} strokeWidth={1.75} />
              </div>
            )}
            <div role="listitem" className="tile min-w-0 flex-1 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface text-cobalt shadow-neu-sm">
                  <Icon className="h-5 w-5" strokeWidth={1.5} aria-hidden />
                </span>
                <span
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-bold",
                    paid ? "bg-cobalt text-white" : "border border-borderstrong bg-surface text-heading",
                  )}
                >
                  {badge}
                </span>
              </div>
              <h3 className="title-card">{title}</h3>
              <p className="text-sm leading-relaxed text-mutedtext">{text}</p>
            </div>
          </Fragment>
        ))}
      </div>

      <Link href="/pricing" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-cobalt hover:text-cobalt-hover">
        {t("flowLink")}
        <ArrowRight className={arrow} aria-hidden />
      </Link>
    </section>
  );
}
