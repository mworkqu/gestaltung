import { getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { formatQar } from "@/lib/format/money";
import type { IdeaSummary } from "@/lib/intake/summary";
import { cn } from "@/lib/utils";

// The free idea summary, as a page: what we understood, how big the project
// is, and ONE button — the full report with its price. Shared by
// /projects/[id]/summary and its e2e fixture. No part names, no part prices,
// no wiring here; those are the paid report (lib/intake/summary.ts).
export async function IdeaSummaryView({
  locale,
  summary,
  reportHref,
  editHref,
}: {
  locale: string;
  summary: IdeaSummary;
  reportHref: string;
  editHref: string;
}) {
  const t = await getTranslations({ locale, namespace: "IdeaSummary" });
  const isRtl = locale === "ar";
  const price = formatQar(summary.reportQar, locale, { decimals: 0 });
  const counts: [string, number][] = [
    [t("countControllers"), summary.counts.controllers],
    [t("countSensors"), summary.counts.sensors],
    [t("countMovers"), summary.counts.movers],
    [t("countOutputs"), summary.counts.outputs],
  ];

  return (
    <div className="container max-w-3xl page-stack" data-testid="idea-summary" data-size={summary.size}>
      <header className="neu hero-pad space-y-3">
        <p className="kicker text-mutedtext">{t("kicker")}</p>
        <h1 className="title-page">{summary.name}</h1>
        {summary.oneLine && <p className="text-base leading-relaxed text-body sm:text-lg">{summary.oneLine}</p>}
      </header>

      <section className="neu card-pad space-y-6">
        <div className="space-y-2">
          <h2 className="kicker text-cobalt">{t("goalTitle")}</h2>
          <p className="text-base leading-relaxed text-heading">{summary.goal}</p>
        </div>
        {summary.how && (
          <div className="space-y-2">
            <h2 className="kicker text-cobalt">{t("howTitle")}</h2>
            <p className="text-base leading-relaxed text-body">{summary.how}</p>
          </div>
        )}
        {summary.features.length > 0 && (
          <div className="space-y-2">
            <h2 className="kicker text-cobalt">{t("featuresTitle")}</h2>
            <ul className="space-y-2 text-base leading-relaxed text-body">
              {summary.features.map((f) => (
                <li key={f} className="flex gap-2">
                  <span aria-hidden className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-cobalt" />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="neu card-pad space-y-5">
        <div className="space-y-2">
          <h2 className="kicker text-cobalt">{t("sizeTitle")}</h2>
          <p className="title-section" data-testid="idea-size">
            {t(`size_${summary.size}`)}
          </p>
          <p className="text-base leading-relaxed text-body">{t(`sizeLine_${summary.size}`)}</p>
        </div>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {counts.map(([label, n]) => (
            <div key={label} className="tile p-4">
              <dd className={cn("text-2xl font-extrabold text-heading", !isRtl && "font-mono")}>{n}</dd>
              <dt className="mt-1 text-xs leading-snug text-mutedtext">{label}</dt>
            </div>
          ))}
        </dl>
        {(summary.notes.length > 0 || summary.scaleNote) && (
          <div className="space-y-2">
            <h2 className="kicker text-cobalt">{t("notesTitle")}</h2>
            <ul className="space-y-2 text-sm leading-relaxed text-body">
              {summary.scaleNote && <li>{summary.scaleNote}</li>}
              {summary.notes.map((n) => (
                <li key={n}>{t(`note_${n}`)}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="rounded-[28px] bg-ink p-8 text-white sm:p-12" data-testid="report-offer">
        <h2 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">{t("reportTitle")}</h2>
        <p className="mt-3 max-w-xl text-base leading-relaxed text-white/80">{t("reportBody")}</p>
        <Link
          href={reportHref}
          className="mt-6 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-cobalt px-6 py-3 text-sm font-semibold text-white transition hover:bg-cobalt-hover active:scale-[0.98]"
        >
          {t("reportCta", { price })}
          <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden />
        </Link>
      </section>

      <p className="px-1 text-sm text-mutedtext">
        <Link href={editHref} className="font-medium text-cobalt underline-offset-2 hover:underline">
          {t("editLink")}
        </Link>
      </p>
    </div>
  );
}

/** The idea chat has not produced a card yet: send the visitor back to it. */
export async function IdeaSummaryNotReady({ locale, editHref }: { locale: string; editHref: string }) {
  const t = await getTranslations({ locale, namespace: "IdeaSummary" });
  return (
    <div className="container max-w-xl page-stack" data-testid="idea-summary-not-ready">
      <section className="neu card-pad space-y-4">
        <h1 className="title-section">{t("notReadyTitle")}</h1>
        <p className="text-base leading-relaxed text-body">{t("notReadyBody")}</p>
        <Link
          href={editHref}
          className="inline-flex min-h-[48px] items-center justify-center rounded-full bg-cobalt px-6 py-3 text-sm font-semibold text-white hover:bg-cobalt-hover"
        >
          {t("notReadyCta")}
        </Link>
      </section>
    </div>
  );
}
