import { getTranslations } from "next-intl/server";
import { ArrowLeft, ArrowRight, MessageCircle } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { whatsappLink, type ContactPhone } from "@/lib/contact-phone";
import type { Rung } from "@/lib/evaluation/ladder";
import type { ProjectReport } from "@/lib/evaluation/report-server";
import type { SizeId } from "@/lib/evaluation/settings";
import { formatQar } from "@/lib/format/money";

// The paid full report: the parts with the store's listed prices, the cost
// ladder, what is still open, and where to go next. A page on the site, not a
// file. Every number is computed by lib/evaluation/ladder.ts from stored
// prices and rules; a step without stored data shows no number and says the
// engineer's quote is to come.
export async function FullReport({
  locale,
  name,
  size,
  report,
  paidQar,
  creditDays,
  backHref,
  studioHref,
  phone,
}: {
  locale: string;
  name: string;
  size: SizeId;
  report: ProjectReport;
  paidQar: number;
  creditDays: number;
  backHref: string;
  studioHref: string;
  phone: ContactPhone;
}) {
  const t = await getTranslations({ locale, namespace: "IdeaSummary" });
  const ar = locale === "ar";
  const qar = (n: number) => formatQar(n, locale);
  const { ladder, parts } = report;

  const open: string[] = [];
  if (parts.length === 0) open.push(t("open_parts"));
  if (ladder.toSource.length > 0) open.push(t("open_source", { count: ladder.toSource.length }));
  if (parts.length > 0 && report.nets === 0) open.push(t("open_wiring"));
  if (parts.length > 0 && !report.circuitOnly && ladder.caseGrams === 0) open.push(t("open_case"));
  if (parts.length > 0 && !report.hasCode) open.push(t("open_code"));

  const basis = (r: Rung): string | null => {
    if (r.id === "case" && r.addQar !== null) return t("rungCaseBasis", { grams: ladder.caseGrams });
    if (r.id === "wired" && ladder.assembly) {
      return t("rungWiredBasis", { parts: ladder.assembly.components, connections: ladder.assembly.connections, days: ladder.assembly.days });
    }
    return null;
  };

  return (
    <div className="container max-w-3xl page-stack" data-testid="full-report-page" data-size={size}>
      <Link href={backHref} className="inline-flex min-h-[44px] items-center gap-1 px-1 text-sm font-medium text-mutedtext hover:text-cobalt">
        <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden />
        {t("fullBack")}
      </Link>

      <header className="neu hero-pad space-y-3">
        <p className="kicker text-mutedtext">{report.circuitOnly ? t("fullKickerCircuit") : t("fullKicker", { size: t(`size_${size}`) })}</p>
        <h1 className="title-page">{t("fullTitle", { name })}</h1>
        <p className="text-base leading-relaxed text-body sm:text-lg">{t("fullIntro")}</p>
      </header>

      <section className="neu card-pad space-y-4" data-testid="report-parts">
        <h2 className="kicker text-cobalt">{t("partsTitle")}</h2>
        {parts.length === 0 ? (
          <p className="text-sm leading-relaxed text-body">{t("partsEmpty")}</p>
        ) : (
          <>
            <ul className="divide-y divide-borderstrong/30">
              {parts.map((p) => (
                <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 text-sm">
                  <span className="min-w-0 font-medium text-heading">
                    {ar ? p.name_ar : p.name}
                    {p.quantity > 1 ? <span className="text-mutedtext"> × {p.quantity}</span> : null}
                  </span>
                  {p.price_qar === null ? (
                    <span className="text-mutedtext">{t("partsSourced")}</span>
                  ) : (
                    <span className="tabular-nums text-heading" dir="ltr">
                      {qar(p.price_qar * p.quantity)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <p className="flex items-baseline justify-between gap-4 border-t border-borderstrong/40 pt-3 text-sm font-semibold text-heading">
              <span>{t("partsTotal")}</span>
              <span className="tabular-nums" dir="ltr" data-testid="report-parts-total">
                {qar(ladder.rungs[0]!.addQar ?? 0)}
              </span>
            </p>
          </>
        )}
      </section>

      <section className="neu card-pad space-y-5" data-testid="report-ladder">
        <div className="space-y-1">
          <h2 className="kicker text-cobalt">{t("ladderTitle")}</h2>
          <p className="text-sm text-mutedtext">{t("ladderIntro")}</p>
        </div>
        <ol className="space-y-3">
          {ladder.rungs.map((r, i) => {
            const note = basis(r);
            return (
              <li key={r.id} className="tile space-y-2 p-4" data-testid={`rung-${r.id}`} data-state={r.state}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h3 className="text-base font-bold text-heading">
                    <span className="me-2 text-mutedtext">{i + 1}</span>
                    {t(`rung_${r.id}`)}
                  </h3>
                  {r.addQar === null ? (
                    <span className="text-sm font-semibold text-mutedtext">{t("rungPending")}</span>
                  ) : (
                    <span className="text-base font-bold tabular-nums text-heading" dir="ltr">
                      {i === 0 ? qar(r.addQar) : t("rungAdds", { price: qar(r.addQar) })}
                    </span>
                  )}
                </div>
                <p className="text-sm leading-relaxed text-body">{t(`rung_${r.id}_gets`)}</p>
                {r.addQar === null ? <p className="text-xs text-mutedtext">{t(`rungPending_${r.id}`)}</p> : null}
                {note ? <p className="text-xs text-mutedtext">{note}</p> : null}
                {r.state === "estimate" ? <p className="text-xs font-semibold text-cobalt">{t("rungEstimate")}</p> : null}
                {i > 0 ? (
                  <p className="border-t border-borderstrong/30 pt-2 text-sm font-semibold text-heading" data-testid={`rung-${r.id}-total`}>
                    {r.totalQar === null ? <span className="font-normal text-mutedtext">{t("rungNoTotal")}</span> : t("rungTotal", { price: qar(r.totalQar) })}
                  </p>
                ) : null}
              </li>
            );
          })}
          <li className="tile space-y-2 p-4" data-testid="rung-engineer">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="text-base font-bold text-heading">{t("engineerTitle")}</h3>
              <span className="text-base font-bold tabular-nums text-heading">{t("engineerRate", { price: formatQar(ladder.engineerHourQar, locale, { decimals: 0 }) })}</span>
            </div>
            <p className="text-sm leading-relaxed text-body">{t("engineerNote")}</p>
          </li>
        </ol>
        <p className="text-xs text-mutedtext">{t("deliveryNote")}</p>
      </section>

      {size === "launch" ? (
        <section className="neu card-pad space-y-2" data-testid="launch-note">
          <h2 className="kicker text-cobalt">{t("launchTitle")}</h2>
          <p className="text-sm leading-relaxed text-body">{t("launchBody", { price: formatQar(ladder.engineerHourQar, locale, { decimals: 0 }) })}</p>
        </section>
      ) : null}

      <section className="neu card-pad space-y-3" data-testid="report-open">
        <h2 className="kicker text-cobalt">{t("openTitle")}</h2>
        {open.length === 0 ? (
          <p className="text-sm leading-relaxed text-body">{t("open_none")}</p>
        ) : (
          <ul className="list-disc space-y-1.5 ps-5 text-sm leading-relaxed text-body">
            {open.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-[28px] bg-ink p-8 text-white sm:p-12">
        <h2 className="kicker text-white/70">{t("nextTitle")}</h2>
        <p className="mt-3 max-w-xl text-base leading-relaxed text-white/80">{t("nextStudioNote")}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href={studioHref}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-cobalt px-6 py-3 text-sm font-semibold text-white transition hover:bg-cobalt-hover active:scale-[0.98]"
            data-testid="report-open-studio"
          >
            {t("nextStudio")}
            <ArrowRight className="h-4 w-4 rtl:rotate-180" strokeWidth={1.75} aria-hidden />
          </Link>
          <a
            href={whatsappLink(phone, t("nextEngineerText", { name }))}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-white/40 px-6 py-3 text-sm font-semibold text-white transition hover:bg-white/10 active:scale-[0.98]"
          >
            <MessageCircle className="h-4 w-4" strokeWidth={1.75} aria-hidden />
            {t("nextEngineer")}
          </a>
        </div>
        <p className="mt-6 max-w-xl text-sm leading-relaxed text-white/80" data-testid="report-credit-note">
          {t("creditNote", { price: formatQar(paidQar, locale, { decimals: 0 }), days: creditDays })}
        </p>
      </section>
    </div>
  );
}
