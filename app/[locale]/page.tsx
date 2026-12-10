import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight, Check } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { RobotPoster, RobotStage } from "@/components/three/robot-stage";
import { TrackClick } from "@/components/analytics/track-click";
import { SHOW_PRICE_RANGES, formatRange, type PriceRangeId } from "@/lib/redesign/flags";
import { pageMetadata } from "@/lib/seo";
import { cn } from "@/lib/utils";

// Home (redesign, Dec 2026): hero with the live 3D robot, How it works, What we
// make, the Shop band. Static per locale: nothing per-visitor is rendered here.
export const revalidate = 86400;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "R.home" });
  return pageMetadata({ locale, path: "", title: t("metaTitle"), description: t("metaDescription") });
}

const STEPS = ["tell", "concept", "quote", "build"] as const;
const MAKES: { id: PriceRangeId; img: string }[] = [
  { id: "functional", img: "earmuff" },
  { id: "mechanism", img: "lock" },
  { id: "smart", img: "monitor" },
  { id: "exhibition", img: "canopy" },
];

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("R.home");
  const isRtl = locale === "ar";
  const arrow = cn("h-4 w-4", isRtl && "-scale-x-100");

  return (
    <>
      <section className="g-container flex flex-wrap items-center gap-8 pb-8 pt-10 sm:gap-10 sm:pb-10 sm:pt-16">
        <div className="flex min-w-0 flex-[1_1_480px] flex-col gap-5">
          <span className="g-pill self-start">{t("kicker")}</span>
          <h1 className="text-[2.35rem] font-bold leading-[1.08] tracking-[-0.02em] text-navy sm:text-[3.25rem] lg:text-[3.6rem] rtl:leading-[1.25] rtl:tracking-normal">
            {t("title")}
          </h1>
          <p className="g-lead max-w-[520px]">{t("sub")}</p>
          <div className="flex flex-wrap gap-3">
            <TrackClick event="path_chosen" params={{ path: "plan" }}>
              <Link href="/projects/new" className="g-btn-primary">
                {t("ctaStart")}
                <ArrowRight className={arrow} aria-hidden />
              </Link>
            </TrackClick>
            <TrackClick event="path_chosen" params={{ path: "make" }}>
              <Link href="/design" className="g-btn-secondary">
                {t("ctaFile")}
              </Link>
            </TrackClick>
          </div>
          <ul className="mt-1 flex flex-wrap gap-x-5 gap-y-2 text-[15px] text-steel">
            {(["tickEngineer", "tickPrice", "tickPrivate"] as const).map((k) => (
              <li key={k} className="flex items-center gap-1.5">
                <Check className="h-[18px] w-[18px] shrink-0 text-signal" strokeWidth={2.5} aria-hidden />
                {t(k)}
              </li>
            ))}
          </ul>
        </div>
        <div className="g-card min-w-0 flex-[1_1_460px] p-2.5">
          <RobotStage
            lang={isRtl ? "ar" : "en"}
            auto
            label={t("robotLabel")}
            hint={t("robotHint")}
            poster={<RobotPoster eager />}
          />
        </div>
      </section>

      <section className="g-section" aria-labelledby="how-heading">
        <h2 id="how-heading" className="g-h2">
          {t("howTitle")}
        </h2>
        <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s} className="g-card flex flex-col gap-2.5 p-[22px]">
              <span className="g-num">{i + 1}</span>
              <h3 className="g-h3">{t(`step_${s}_title`)}</h3>
              <p className="g-muted">{t(`step_${s}_text`)}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="g-section" aria-labelledby="make-heading">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1.5">
            <h2 id="make-heading" className="g-h2">
              {t("makeTitle")}
            </h2>
            <p className="text-steel">{t("makeSub")}</p>
          </div>
          <Link href="/pricing" className="g-link inline-flex min-h-11 items-center gap-1.5">
            {t(SHOW_PRICE_RANGES ? "makeAllPrices" : "makeHowPriced")}
            <ArrowRight className={arrow} aria-hidden />
          </Link>
        </div>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {MAKES.map((m) => (
            <li key={m.id}>
              <Link href="/projects/new" className="g-card flex h-full flex-col overflow-hidden text-navy transition-colors hover:border-signal">
                {/* eslint-disable-next-line @next/next/no-img-element -- static pre-sized WebP; this project does not use next/image */}
                <img
                  src={`/redesign/card-${m.img}.webp`}
                  alt={t(`make_${m.id}_alt`)}
                  width={800}
                  height={560}
                  loading="lazy"
                  decoding="async"
                  className="block aspect-[10/7] w-full border-b border-line bg-well object-cover"
                />
                <div className="flex flex-col gap-1.5 px-5 pb-5 pt-[18px]">
                  <h3 className="g-h3">{t(`make_${m.id}_title`)}</h3>
                  <p className="g-muted">{t(`make_${m.id}_text`)}</p>
                  {SHOW_PRICE_RANGES && (
                    <p className="text-sm font-semibold text-navy">{t("makeTypically", { range: formatRange(m.id) })}</p>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="g-container pb-6 pt-8 sm:pt-10">
        <div className="flex flex-wrap items-center justify-between gap-5 rounded-2xl bg-navy p-7 sm:p-9">
          <div className="flex max-w-[620px] flex-col gap-2">
            <h2 className="text-[1.625rem] font-bold text-white">{t("shopTitle")}</h2>
            <p className="text-[#C5CEDB]">{t("shopText")}</p>
          </div>
          <Link href="/store" className="g-btn-light">
            {t("shopCta")}
            <ArrowRight className={arrow} aria-hidden />
          </Link>
        </div>
      </section>
    </>
  );
}
