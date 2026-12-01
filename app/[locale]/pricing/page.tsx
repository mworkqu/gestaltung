import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight, Box, PencilRuler, Rocket, type LucideIcon } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { PricingViewed } from "@/components/analytics/pricing-viewed";
import { SIZE_IDS } from "@/lib/evaluation/settings";
import { reportPriceQar } from "@/lib/evaluation/sizes";
import { formatQar as money } from "@/lib/format/money";
import { metaFor } from "@/lib/meta";
import { formatQar } from "@/lib/pricing/plans";
import { getPriceRules, getServicePrices } from "@/lib/store/public-catalog";
import { cn } from "@/lib/utils";

export const generateMetadata = metaFor("pricing");

// Pricing (2026-12-01, "idea to product"). Describing an idea and reading its
// summary costs nothing; the full project report is priced by the size of the
// project; going further is priced step by step. Static: the only data read is
// the cached, cookie-free store_settings (evaluation, studio_quote_rule,
// engineer_services, service_prices; code defaults until the rows exist).
// Every number comes from those settings, never from JSX or from the copy.
export default async function PricingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations("Pricing");
  const tSize = await getTranslations("IdeaSummary");
  const [rules, services] = await Promise.all([getPriceRules(), getServicePrices()]);
  const isRtl = locale === "ar";
  const arrow = cn("h-4 w-4", isRtl && "-scale-x-100");
  const qar = (n: number) => money(n, locale, { decimals: Number.isInteger(n) ? 0 : 2 });
  const days = rules.evaluation.order_credit_days;
  const a = rules.services.assembly;

  const steps: { id: string; title: string; price: string; text: string }[] = [
    { id: "parts", title: t("step_parts"), price: t("step_parts_price"), text: t("step_parts_text") },
    {
      id: "case",
      title: t("step_case"),
      price: t("step_case_price", { base: qar(rules.print.base_qar), gram: qar(rules.print.per_gram_qar) }),
      text: t("step_case_text"),
    },
    {
      id: "make",
      title: t("step_make"),
      price: t("step_make_price", { cnc: qar(rules.evaluation.cnc_start_qar), laser: qar(rules.evaluation.laser_start_qar) }),
      text: t("step_make_text"),
    },
    {
      id: "wired",
      title: t("step_wired"),
      price: t("step_wired_price", { base: qar(a.base_qar), part: qar(a.per_component_qar), connection: qar(a.per_connection_qar) }),
      text: t("step_wired_text"),
    },
    {
      id: "engineer",
      title: t("step_engineer"),
      price: t("step_engineer_price", { price: qar(rules.evaluation.engineer_hour_qar) }),
      text: t("step_engineer_text"),
    },
  ];

  const serviceCards: {
    icon: LucideIcon;
    title: string;
    price: string;
    text: string;
    cta: string;
    href: string;
  }[] = [
    {
      icon: Box,
      title: t("enclosureTitle"),
      price: t("enclosurePrice", { n: formatQar(services.enclosure_from) }),
      text: t("enclosureText"),
      cta: t("enclosureCta"),
      href: "/projects/new",
    },
    {
      icon: PencilRuler,
      title: t("drawingTitle"),
      price: t("drawingPrice", {
        simple: formatQar(services.drawing_simple),
        assembly: formatQar(services.drawing_assembly),
        complex: formatQar(services.drawing_complex_from),
      }),
      text: t("drawingText"),
      cta: t("drawingCta"),
      href: "/design/drawing",
    },
    {
      icon: Rocket,
      title: t("sprintTitle"),
      price: t("sprintPrice", { n: formatQar(services.sprint_from) }),
      text: t("sprintText"),
      cta: t("sprintCta"),
      href: "/contact?kind=institution",
    },
  ];

  const linkCls = "font-semibold text-cobalt hover:underline";
  const faqs: { q: string; a: React.ReactNode }[] = [
    { q: t("faq1Q"), a: t("faq1A") },
    { q: t("faq2Q"), a: t("faq2A") },
    { q: t("faq3Q"), a: t("faq3A") },
    {
      q: t("faq4Q"),
      a: t.rich("faq4A", {
        terms: (chunks) => (
          <Link href="/terms" className={linkCls}>
            {chunks}
          </Link>
        ),
      }),
    },
    {
      q: t("faq5Q"),
      a: t.rich("faq5A", {
        contact: (chunks) => (
          <Link href="/contact?kind=institution" className={linkCls}>
            {chunks}
          </Link>
        ),
      }),
    },
    { q: t("faq6Q"), a: t("faq6A", { days }) },
  ];

  return (
    <div className="container page-stack">
      <PricingViewed />
      {/* Hero */}
      <section className="neu animate-rise flex flex-col gap-5 hero-pad">
        <span className="inline-flex w-fit items-center gap-2 rounded-full bg-panel px-3 py-1.5 shadow-neu-sm">
          <span className="h-2 w-2 rounded-full bg-cobalt" />
          <span className="kicker text-mutedtext">{t("kicker")}</span>
        </span>
        <h1 className="max-w-3xl text-balance title-page">{t("heading")}</h1>
        <p className="max-w-2xl text-base leading-relaxed text-body sm:text-lg">{t("sub")}</p>
        <div>
          <Button asChild size="lg" className="rounded-full">
            <Link href="/projects/new">
              {t("ctaStart")}
              <ArrowRight className={cn("ms-2", arrow)} aria-hidden />
            </Link>
          </Button>
        </div>
      </section>

      {/* The full report, by project size */}
      <section aria-labelledby="sizes-heading" className="animate-fade-up delay-1 space-y-5" data-testid="pricing-sizes">
        <div className="space-y-1 px-1">
          <h2 id="sizes-heading" className="text-balance title-section">
            {t("sizesHeading")}
          </h2>
          <p className="max-w-2xl text-sm leading-relaxed text-body">{t("sizesIntro")}</p>
        </div>
        <ul className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
          {SIZE_IDS.map((id) => (
            <li key={id} className="neu flex min-w-0 flex-col gap-3 p-6" data-testid={`pricing-size-${id}`}>
              <h3 className="text-xl font-extrabold tracking-tight text-heading">{tSize(`size_${id}`)}</h3>
              <p className="flex-1 text-sm leading-relaxed text-mutedtext">{t(`size_${id}_text`)}</p>
              <p className="border-t border-borderstrong/40 pt-3 text-heading">
                <span className="block text-xs font-semibold text-mutedtext">{t("sizeReportLabel")}</span>
                <span className="text-3xl font-extrabold tabular-nums tracking-tight" dir="ltr">
                  {qar(reportPriceQar(id, rules.evaluation))}
                </span>
              </p>
            </li>
          ))}
        </ul>
        <p className="max-w-2xl px-1 text-sm leading-relaxed text-body" data-testid="pricing-circuit">
          {t("circuitLine", { price: qar(rules.evaluation.circuit_report_qar) })}
        </p>
        <p className="max-w-2xl px-1 text-sm leading-relaxed text-body">{t("sizesBack", { days })}</p>
      </section>

      {/* Going further, step by step */}
      <section aria-labelledby="steps-heading" className="neu animate-fade-up delay-2 space-y-6 card-pad" data-testid="pricing-steps">
        <div className="max-w-2xl space-y-2">
          <span className="kicker text-cobalt">{t("stepsKicker")}</span>
          <h2 id="steps-heading" className="text-balance title-section">
            {t("stepsHeading")}
          </h2>
          <p className="text-sm leading-relaxed text-body sm:text-base">{t("stepsIntro")}</p>
        </div>
        <ol className="grid gap-5 md:grid-cols-2">
          {steps.map((s, i) => (
            <li key={s.id} className="tile flex min-w-0 flex-col gap-1.5" data-testid={`pricing-step-${s.id}`}>
              <h3 className="title-card">
                <span className="me-2 text-mutedtext">{i + 1}</span>
                {s.title}
              </h3>
              <p className="text-lg font-extrabold tabular-nums text-cobalt">{s.price}</p>
              <p className="text-sm leading-relaxed text-mutedtext">{s.text}</p>
            </li>
          ))}
        </ol>
        <p className="text-xs text-mutedtext">{t("stepsNote")}</p>
      </section>

      {/* Services, from (P1-07) */}
      <section aria-labelledby="services-heading" className="neu animate-fade-up delay-2 space-y-6 card-pad">
        <div className="max-w-2xl space-y-2">
          <span className="kicker text-cobalt">{t("servicesKicker")}</span>
          <h2 id="services-heading" className="text-balance title-section">
            {t("servicesHeading")}
          </h2>
          <p className="text-sm leading-relaxed text-body sm:text-base">{t("servicesIntro")}</p>
        </div>
        <ul className="grid gap-5 lg:grid-cols-3">
          {serviceCards.map(({ icon: Icon, title, price: from, text, cta, href }) => (
            <li key={href} className="flex min-w-0 flex-col tile">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface text-cobalt shadow-neu-sm">
                <Icon className="h-5 w-5" strokeWidth={1.5} aria-hidden />
              </span>
              <h3 className="mt-4 title-card">{title}</h3>
              <p className="mt-1 text-lg font-extrabold tabular-nums text-cobalt">{from}</p>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-mutedtext">{text}</p>
              <Link
                href={href}
                className="mt-3 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-cobalt hover:text-cobalt-hover"
              >
                {cta}
                <ArrowRight className={arrow} aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* FAQ */}
      <section aria-labelledby="faq-heading" className="neu animate-fade-up delay-3 card-pad">
        <h2 id="faq-heading" className="mb-6 text-balance title-section">
          {t("faqHeading")}
        </h2>
        <dl className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
          {faqs.map(({ q, a }) => (
            <div key={q} className="space-y-1.5">
              <dt className="text-base font-bold text-heading">{q}</dt>
              <dd className="text-sm leading-relaxed text-body">{a}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
