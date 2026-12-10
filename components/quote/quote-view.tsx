// The quote as the client sees it (approved Quote mockup): number and
// validity, project name, "Step 3 of 4", the Item / Qty / Unit price / Amount
// table with its total, three fact cards (payment, time to deliver, one round
// of changes) and the buttons. Used by /quote/example and /quote/<token>.
// Server component.
//
// "Download PDF" prints: the stylesheet below keeps only #quote-sheet on A4,
// with the company's legal name, C.R. number and address on top (never bank
// details). No PDF library.

import { getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";

import { AcceptedQuote, AcceptQuote, type AcceptQuoteAction } from "@/components/quote/accept-quote";
import { PrintButton } from "@/components/quote/print-button";
import { Link } from "@/i18n/navigation";
import { COMPANY, COMPANY_ADDRESS } from "@/lib/company";
import { dayFormatter } from "@/lib/format/date";
import type { Locale } from "@/lib/locale";
import { formatQuoteQar, lineAmount, paymentPlan, QUOTE_VALID_DAYS, quoteTotal, type QuoteState } from "@/lib/quote/totals";

const PRINT_CSS = `
@media print {
  @page { size: A4; margin: 14mm; }
  html, body { background: #fff !important; }
  body *:not(:has(#quote-sheet)):not(#quote-sheet):not(#quote-sheet *) { display: none !important; }
  #quote-sheet { max-width: none !important; padding: 0 !important; gap: 14px !important; }
  #quote-sheet .g-card { break-inside: avoid; }
  #quote-sheet .overflow-x-auto { overflow: visible !important; }
  #quote-sheet table { min-width: 0 !important; }
}
`;

export type QuoteViewLine = { item: string; qty: number; unit: number | null };

type T = Awaited<ReturnType<typeof getTranslations<"R.quote">>>;
type Plan = ReturnType<typeof paymentPlan> | null;

function Money({ n, locale, hidden }: { n: number | null; locale: Locale; hidden: string }) {
  if (n === null) {
    return (
      <span aria-label={hidden} title={hidden}>
        —
      </span>
    );
  }
  return <span dir="ltr">{formatQuoteQar(n, locale)}</span>;
}

/** Letterhead on paper only: legal name, C.R. and address. Never bank details. */
function Letterhead({ t, locale, sentAt, validUntil }: { t: T; locale: Locale; sentAt: string | null; validUntil: string | null }) {
  const day = dayFormatter(locale);
  return (
    <div className="hidden border-b border-line pb-3 text-[12px] text-steel print:block">
      <div className="text-[15px] font-bold text-navy">{locale === "ar" ? COMPANY.legalNameAr : COMPANY.legalNameEn}</div>
      <div>
        <span dir="ltr">{t("printCr", { cr: COMPANY.crNumber })}</span> · {COMPANY_ADDRESS[locale]}
      </div>
      {sentAt && <div>{t("printDate", { date: day.format(new Date(sentAt)) })}</div>}
      {validUntil && <div>{t("printValid", { date: day.format(new Date(validUntil)) })}</div>}
    </div>
  );
}

function QuoteTable({ t, locale, lines, total, example }: { t: T; locale: Locale; lines: QuoteViewLine[]; total: number | null; example: boolean }) {
  const hidden = t("amountHidden");
  const th = "border-b border-line px-4 py-3 text-start font-semibold";
  const td = "border-b border-line px-4 py-3.5";
  return (
    // Phones: Item + Amount only, with "qty × unit price" under the item name,
    // so nothing scrolls sideways. From sm up (and in print): all four columns.
    <div className="g-card overflow-x-auto">
      <table className="w-full border-collapse">
        <thead>
          <tr className="text-[13px] font-semibold text-steel">
            <th scope="col" className={th}>
              {t("colItem")}
            </th>
            <th scope="col" className={`${th} hidden sm:table-cell`}>
              {t("colQty")}
            </th>
            <th scope="col" className={`${th} hidden sm:table-cell`}>
              {t("colUnit")}
            </th>
            <th scope="col" className={th}>
              {t("colAmount")}
            </th>
          </tr>
        </thead>
        <tbody className="text-[15px] text-navy">
          {lines.map((l, i) => {
            const unit = example ? null : l.unit;
            return (
              <tr key={i}>
                <td className={td}>
                  {l.item}
                  <span className="mt-0.5 block text-[13px] tabular-nums text-steel sm:hidden">
                    <span dir="ltr">{l.qty} ×</span> <Money n={unit} locale={locale} hidden={hidden} />
                  </span>
                </td>
                <td className={`${td} hidden tabular-nums sm:table-cell`}>{l.qty}</td>
                <td className={`${td} hidden tabular-nums sm:table-cell`}>
                  <Money n={unit} locale={locale} hidden={hidden} />
                </td>
                <td className={`${td} font-semibold tabular-nums`}>
                  <Money n={unit === null ? null : lineAmount({ qty: l.qty, unit_qar: unit })} locale={locale} hidden={hidden} />
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="text-navy">
            <td className="px-4 py-[18px] text-[17px] font-bold">{t("total")}</td>
            <td colSpan={2} className="hidden sm:table-cell" />
            <td className="px-4 py-[18px] text-xl font-bold tabular-nums" data-testid="quote-total">
              <Money n={total} locale={locale} hidden={hidden} />
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function PaymentFact({ t, locale, plan }: { t: T; locale: Locale; plan: Plan }) {
  if (plan?.kind === "full") {
    return (
      <>
        <div className="font-semibold text-navy">{t("payFullTitle")}</div>
        <div className="text-sm text-steel">{t("payFullText")}</div>
      </>
    );
  }
  return (
    <>
      <div className="font-semibold text-navy">{t("paySplitTitle")}</div>
      <div className="text-sm text-steel">{t("paySplitText")}</div>
      {plan && (
        <div className="mt-1 text-sm font-semibold text-navy">
          <bdi>{t("paySplitAmounts", { start: formatQuoteQar(plan.start, locale), delivery: formatQuoteQar(plan.delivery, locale) })}</bdi>
        </div>
      )}
    </>
  );
}

function QuoteFacts({ t, locale, plan, delivery }: { t: T; locale: Locale; plan: Plan; delivery: string }) {
  return (
    <ul className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr))]">
      <li className="g-card p-[18px]">
        <PaymentFact t={t} locale={locale} plan={plan} />
      </li>
      {delivery && (
        <li className="g-card p-[18px]">
          <div className="font-semibold text-navy">{t("deliveryTitle", { time: delivery })}</div>
          <div className="text-sm text-steel">{t("deliveryText")}</div>
        </li>
      )}
      <li className="g-card p-[18px]">
        <div className="font-semibold text-navy">{t("changesTitle")}</div>
        <div className="text-sm text-steel">{t("changesText")}</div>
      </li>
    </ul>
  );
}

function StateBanner({ t, locale, state, validUntil }: { t: T; locale: Locale; state: QuoteState | "example"; validUntil: string | null }) {
  if (state === "expired" && validUntil) {
    return (
      <div role="status" className="rounded-[10px] border border-[#F5C26B] bg-[#FFF7E6] px-4 py-3 text-navy" data-testid="quote-expired">
        <p className="font-semibold">{t("expiredTitle", { date: dayFormatter(locale).format(new Date(validUntil)) })}</p>
        <p className="text-[15px] text-steel">{t("expiredText")}</p>
      </div>
    );
  }
  if (state === "draft") {
    return (
      <div role="status" className="rounded-[10px] bg-tint px-4 py-3 text-navy" data-testid="quote-draft">
        <p className="font-semibold">{t("draftTitle")}</p>
        <p className="text-[15px] text-steel">{t("draftText")}</p>
      </div>
    );
  }
  return null;
}

type ActionsProps = {
  t: T;
  locale: Locale;
  state: QuoteState | "example";
  number: string;
  plan: Plan;
  whatsappUrl: string;
  acceptedAt: string | null;
  acceptedName: string | null;
  token?: string;
  acceptAction?: AcceptQuoteAction;
};

/** The buttons, with exactly one primary for each state. */
function QuoteActions({ t, locale, state, number, plan, whatsappUrl, acceptedAt, acceptedName, token, acceptAction }: ActionsProps) {
  const ask = (primary: boolean) => (
    <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className={primary ? "g-btn-primary" : "g-btn-secondary"}>
      {t("ask")}
    </a>
  );
  const download = <PrintButton label={t("download")} />;
  const row = "flex flex-wrap gap-3 print:hidden";

  if (state === "example") {
    return (
      <div className={row}>
        <Link href="/projects/new" className="g-btn-primary">
          {t("startProject")}
          <ArrowRight className={locale === "ar" ? "h-4 w-4 -scale-x-100" : "h-4 w-4"} aria-hidden />
        </Link>
        {download}
        {ask(false)}
      </div>
    );
  }
  if (state === "accepted") {
    return (
      <div className="flex flex-col gap-4">
        {acceptedAt && (
          <AcceptedQuote
            title={t("acceptedTitle", { date: dayFormatter(locale).format(new Date(acceptedAt)), name: acceptedName ?? "" })}
            plan={plan?.kind ?? "split"}
          />
        )}
        <div className={row}>
          {download}
          {ask(false)}
        </div>
      </div>
    );
  }
  if (state === "valid" && token && acceptAction) {
    return (
      <AcceptQuote
        token={token}
        number={number}
        plan={plan?.kind ?? "split"}
        locale={locale}
        action={acceptAction}
        secondary={
          <>
            {download}
            {ask(false)}
          </>
        }
      />
    );
  }
  return (
    <div className={row}>
      {ask(true)}
      {state === "expired" && download}
    </div>
  );
}

function kickerText(t: T, locale: Locale, state: QuoteState | "example", number: string, validUntil: string | null): string {
  if (state === "example") return t("kickerExample", { number, days: String(QUOTE_VALID_DAYS) });
  if (state === "valid" && validUntil) return t("kickerValid", { number, date: dayFormatter(locale).format(new Date(validUntil)) });
  return t("kickerPlain", { number });
}

export async function QuoteView({
  locale,
  number,
  title,
  lines,
  delivery,
  state,
  sentAt = null,
  validUntil = null,
  acceptedAt = null,
  acceptedName = null,
  whatsappUrl,
  token,
  acceptAction,
}: {
  locale: Locale;
  number: string;
  title: string;
  lines: QuoteViewLine[];
  delivery: string;
  /** "example" has no prices and no accept. */
  state: QuoteState | "example";
  sentAt?: string | null;
  validUntil?: string | null;
  acceptedAt?: string | null;
  acceptedName?: string | null;
  whatsappUrl: string;
  token?: string;
  acceptAction?: AcceptQuoteAction;
}) {
  const t = await getTranslations({ locale, namespace: "R.quote" });
  const example = state === "example";
  const priced = !example && lines.every((l) => l.unit !== null);
  const total = priced ? quoteTotal(lines.map((l) => ({ qty: l.qty, unit_qar: l.unit ?? 0 }))) : null;
  const plan = total === null ? null : paymentPlan(total);

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: PRINT_CSS }} />
      <div id="quote-sheet" className="mx-auto flex w-full max-w-[1000px] flex-col gap-6 px-4 pb-16 pt-9 sm:px-6" data-testid="quote-view" data-state={state}>
        <Letterhead t={t} locale={locale} sentAt={example ? null : sentAt} validUntil={state === "valid" ? validUntil : null} />

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-sm font-semibold text-signal">
              <bdi>{kickerText(t, locale, state, number, validUntil)}</bdi>
            </span>
            <h1 className="g-h1 break-words">{title}</h1>
          </div>
          <span className="g-pill text-sm print:hidden">{t("step")}</span>
        </div>

        <StateBanner t={t} locale={locale} state={state} validUntil={validUntil} />

        {state !== "draft" && lines.length > 0 && <QuoteTable t={t} locale={locale} lines={lines} total={total} example={example} />}
        {state !== "draft" && <QuoteFacts t={t} locale={locale} plan={plan} delivery={delivery} />}

        {example && (
          <p className="rounded-[10px] bg-tint px-4 py-3 text-[15px] text-navy print:hidden" data-testid="quote-example-note">
            {t("exampleNote")}
          </p>
        )}

        <QuoteActions
          t={t}
          locale={locale}
          state={state}
          number={number}
          plan={plan}
          whatsappUrl={whatsappUrl}
          acceptedAt={acceptedAt}
          acceptedName={acceptedName}
          token={token}
          acceptAction={acceptAction}
        />
      </div>
    </>
  );
}
