"use client";

// Dashboard → lead → "Quote" (migration 0117): the line items (English,
// Arabic, qty, unit price) with a live total and the payment split, the time
// to deliver, Save draft and Send. Send gives the quote its number, 14 days of
// validity and copies the total onto the lead (final_quote_qar). Shows the
// number, validity, expiry or acceptance, and copies the client link.

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Plus, Trash2 } from "lucide-react";

import type { SaveQuoteDraftResult, SendQuoteResult } from "@/app/[locale]/dashboard/leads/[id]/actions";
import { CopyLinkButton } from "@/components/concept/staff-concept-card";
import { dayFormatter } from "@/lib/format/date";
import { asLocale, type Locale } from "@/lib/locale";
import { lineFromForm, type QuoteForm, type QuoteFormLine, type QuoteFormProblem } from "@/lib/quote/form";
import { QUOTE_LIMITS } from "@/lib/quote/schema";
import { formatQuoteQar, lineAmount, paymentPlan, quoteState, quoteTotal } from "@/lib/quote/totals";
import { cn } from "@/lib/utils";

type Input = { leadId: string; locale: string; form: QuoteForm };
export type SaveQuoteDraftAction = (input: Input) => Promise<SaveQuoteDraftResult>;
export type SendQuoteAction = (input: Input) => Promise<SendQuoteResult>;

const inputCls =
  "neu-inset w-full rounded-xl px-3 py-2.5 text-sm text-heading outline-none focus-visible:ring-2 focus-visible:ring-azure aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-[#b91c1c]";

const EMPTY_LINE: QuoteFormLine = { item_en: "", item_ar: "", qty: "1", unit: "" };

export type StaffQuoteInfo = {
  status: "draft" | "sent" | "accepted";
  number: string | null;
  validUntil: string | null;
  acceptedAt: string | null;
  acceptedName: string | null;
};

function QuoteLineRow({
  n,
  line,
  amount,
  invalid,
  onChange,
  onRemove,
}: {
  n: number;
  line: QuoteFormLine;
  amount: string;
  invalid: (f: "item_en" | "item_ar" | "qty" | "unit") => boolean;
  onChange: (patch: Partial<QuoteFormLine>) => void;
  onRemove: () => void;
}) {
  const t = useTranslations("LeadConcept");
  const name = t("lineN", { n });
  return (
    <li className="neu-inset space-y-2 rounded-xl p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-faint">{name}</span>
        <button
          type="button"
          onClick={onRemove}
          aria-label={t("removeLine", { n })}
          className="inline-flex h-11 w-11 items-center justify-center rounded-full text-faint hover:text-[#b91c1c]"
        >
          <Trash2 className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <input
          dir="ltr"
          aria-label={`${name}: ${t("lineItemEn")}`}
          placeholder={t("lineItemEn")}
          value={line.item_en}
          maxLength={QUOTE_LIMITS.itemMax}
          onChange={(e) => onChange({ item_en: e.target.value })}
          aria-invalid={invalid("item_en")}
          className={inputCls}
        />
        <input
          dir="rtl"
          aria-label={`${name}: ${t("lineItemAr")}`}
          placeholder={t("lineItemAr")}
          value={line.item_ar}
          maxLength={QUOTE_LIMITS.itemMax}
          onChange={(e) => onChange({ item_ar: e.target.value })}
          aria-invalid={invalid("item_ar")}
          className={inputCls}
        />
      </div>
      <div className="grid grid-cols-[5rem_minmax(0,1fr)_auto] items-center gap-2">
        <input
          dir="ltr"
          inputMode="numeric"
          aria-label={`${name}: ${t("lineQty")}`}
          placeholder={t("lineQty")}
          value={line.qty}
          onChange={(e) => onChange({ qty: e.target.value })}
          aria-invalid={invalid("qty")}
          className={inputCls}
        />
        <input
          dir="ltr"
          inputMode="decimal"
          aria-label={`${name}: ${t("lineUnit")}`}
          placeholder={t("lineUnit")}
          value={line.unit}
          onChange={(e) => onChange({ unit: e.target.value })}
          aria-invalid={invalid("unit")}
          className={inputCls}
        />
        <span className="min-w-[6rem] text-end text-sm font-semibold tabular-nums text-heading" dir="ltr" aria-label={t("lineAmount")}>
          {amount}
        </span>
      </div>
    </li>
  );
}

function QuoteInfoLines({ info, locale }: { info: StaffQuoteInfo; locale: Locale }) {
  const t = useTranslations("LeadConcept");
  const day = dayFormatter(locale);
  const state = quoteState({ status: info.status, validUntil: info.validUntil }, Date.now());
  return (
    <div className="space-y-0.5 text-sm text-body" data-testid="lead-quote-info">
      <p className="font-semibold text-heading" dir="ltr">
        {t("numberLine", { number: info.number ?? "" })}
      </p>
      {state === "valid" && info.validUntil && <p>{t("validUntil", { date: day.format(new Date(info.validUntil)) })}</p>}
      {state === "expired" && info.validUntil && (
        <p className="font-semibold text-[#b45309]">{t("expiredOn", { date: day.format(new Date(info.validUntil)) })}</p>
      )}
      {info.status === "accepted" && info.acceptedAt && (
        <p className="font-semibold text-buy">{t("acceptedLine", { date: day.format(new Date(info.acceptedAt)), name: info.acceptedName ?? "" })}</p>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: StaffQuoteInfo["status"] }) {
  const t = useTranslations("LeadConcept");
  const tone = { accepted: "bg-buy/10 text-buy", sent: "bg-azure/10 text-azure", draft: "bg-panel text-mutedtext" }[status];
  return <span className={cn("rounded-full px-3 py-1 text-xs font-semibold", tone)}>{t(`status_${status}`)}</span>;
}

function QuoteTotals({ total, locale }: { total: number; locale: Locale }) {
  const t = useTranslations("LeadConcept");
  const money = (n: number) => formatQuoteQar(n, locale);
  const plan = paymentPlan(total);
  return (
    <div className="space-y-1" aria-live="polite" data-testid="lead-quote-total">
      <p className="text-lg font-bold text-heading">
        <bdi>{t("total", { amount: money(total) })}</bdi>
      </p>
      {total > 0 && (
        <p className="text-sm text-mutedtext">
          {plan.kind === "split" ? t("paySplit", { start: money(plan.start), delivery: money(plan.delivery) }) : t("payFull")}
        </p>
      )}
    </div>
  );
}

/** Send (the card's main action) and Save draft; an accepted quote only keeps its link. */
function QuoteButtons({
  status,
  hasNumber,
  pending,
  link,
  onSend,
  onSave,
}: {
  status: StaffQuoteInfo["status"] | null;
  hasNumber: boolean;
  pending: boolean;
  link: string | null;
  onSend: () => void;
  onSave: () => void;
}) {
  const t = useTranslations("LeadConcept");
  const copy = link ? <CopyLinkButton url={link} label={t("copyLink")} done={t("copied")} /> : null;
  if (status === "accepted") {
    return (
      <div className="space-y-3">
        <p className="text-sm text-mutedtext">{t("lockedNote")}</p>
        {copy}
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {status === "sent" && <p className="text-xs text-faint">{t("editNote")}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={pending}
          onClick={onSend}
          className="inline-flex min-h-11 items-center rounded-full bg-cobalt px-5 text-sm font-semibold text-white hover:bg-cobalt-hover disabled:opacity-60"
          data-testid="lead-quote-send"
        >
          {pending ? t("sending") : t(hasNumber ? "resend" : "send")}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={onSave}
          className="inline-flex min-h-11 items-center rounded-full border border-borderstrong px-4 text-sm font-semibold text-body hover:border-azure/40 disabled:opacity-60"
        >
          {t("saveDraft")}
        </button>
        {copy}
      </div>
    </div>
  );
}

export function StaffQuoteCard({
  leadId,
  locale,
  initialForm,
  initialInfo,
  token,
  linkBase,
  saveAction,
  sendAction,
}: {
  leadId: string;
  locale: string;
  initialForm: QuoteForm;
  initialInfo: StaffQuoteInfo | null;
  token: string | null;
  /** "https://gestaltung360.com/ar/quote/" (the lead's language). */
  linkBase: string;
  saveAction: SaveQuoteDraftAction;
  sendAction: SendQuoteAction;
}) {
  const t = useTranslations("LeadConcept");
  const loc = asLocale(locale);
  const [form, setForm] = useState<QuoteForm>(() =>
    initialForm.lines.length ? initialForm : { ...initialForm, lines: [EMPTY_LINE, EMPTY_LINE, EMPTY_LINE, EMPTY_LINE] },
  );
  const [info, setInfo] = useState<StaffQuoteInfo | null>(initialInfo);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<
    { kind: "saved"; r: SaveQuoteDraftResult } | { kind: "sent"; r: SendQuoteResult } | null
  >(null);

  const locked = info?.status === "accepted";
  const parsed = form.lines.map(lineFromForm);
  const total = quoteTotal(parsed.filter((l): l is NonNullable<typeof l> => l !== null));
  const money = (n: number) => formatQuoteQar(n, loc);

  const problems: QuoteFormProblem[] = result && !result.r.ok ? (result.r.problems ?? []) : [];
  const badLine = (i: number, f: "item_en" | "item_ar" | "qty" | "unit") =>
    problems.some((p) => typeof p === "object" && p.line === i && p.field === f);
  const bad = (p: "title" | "delivery" | "lines") => problems.includes(p);

  const edit = (patch: Partial<QuoteForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    if (result) setResult(null);
  };
  const editLine = (i: number, patch: Partial<QuoteFormLine>) =>
    edit({ lines: form.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) });

  function save() {
    start(async () => {
      try {
        const r = await saveAction({ leadId, locale, form });
        setResult({ kind: "saved", r });
        if (r.ok) setInfo((i) => (i ? { ...i, status: r.status } : { status: r.status, number: null, validUntil: null, acceptedAt: null, acceptedName: null }));
      } catch {
        setResult({ kind: "saved", r: { ok: false, error: "failed" } });
      }
    });
  }

  function send() {
    start(async () => {
      try {
        const r = await sendAction({ leadId, locale, form });
        setResult({ kind: "sent", r });
        if (r.ok) setInfo({ status: "sent", number: r.number, validUntil: r.validUntil, acceptedAt: null, acceptedName: null });
      } catch {
        setResult({ kind: "sent", r: { ok: false, error: "failed" } });
      }
    });
  }

  const link = token && info?.number ? `${linkBase}${token}` : null;
  const err = result && !result.r.ok ? result.r.error : null;
  const okMessage = !result?.r.ok ? null : result.kind === "sent" && result.r.ok ? t("sentOk", { number: result.r.number }) : t("savedDraft");

  const text = (key: "titleEn" | "titleAr" | "deliveryEn" | "deliveryAr", label: string, dir: "ltr" | "rtl", invalid: boolean) => (
    <div className="space-y-1">
      <label htmlFor={`quote-${key}`} className="text-sm font-medium text-heading">
        {label}
      </label>
      <input
        id={`quote-${key}`}
        dir={dir}
        value={form[key]}
        disabled={locked}
        maxLength={key.startsWith("title") ? QUOTE_LIMITS.titleMax : QUOTE_LIMITS.deliveryMax}
        onChange={(e) => edit({ [key]: e.target.value })}
        aria-invalid={invalid}
        className={inputCls}
      />
    </div>
  );

  return (
    <section className="neu space-y-5 p-5 sm:p-6" data-testid="lead-quote">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="title-section">{t("quoteTitle")}</h2>
          <p className="text-sm text-mutedtext">{t("quoteIntro")}</p>
        </div>
        {info && <StatusBadge status={info.status} />}
      </div>

      {info?.number && <QuoteInfoLines info={info} locale={loc} />}

      <div className="grid gap-4 sm:grid-cols-2">
        {text("titleEn", t("titleEn"), "ltr", bad("title"))}
        {text("titleAr", t("titleAr"), "rtl", bad("title"))}
      </div>

      <fieldset className="space-y-3" disabled={locked}>
        <legend className="sr-only">{t("quoteTitle")}</legend>
        <p className={cn("text-xs", bad("lines") ? "font-semibold text-[#b91c1c]" : "text-faint")}>{t("linesHint")}</p>
        <ol className="space-y-3">
          {form.lines.map((l, i) => (
            <QuoteLineRow
              key={i}
              n={i + 1}
              line={l}
              amount={parsed[i] ? money(lineAmount(parsed[i]!)) : "—"}
              invalid={(f) => badLine(i, f)}
              onChange={(patch) => editLine(i, patch)}
              onRemove={() => edit({ lines: form.lines.filter((_, j) => j !== i) })}
            />
          ))}
        </ol>
        {form.lines.length < QUOTE_LIMITS.linesMax && (
          <button
            type="button"
            onClick={() => edit({ lines: [...form.lines, EMPTY_LINE] })}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-borderstrong px-4 text-sm font-semibold text-body hover:border-azure/40 hover:text-azure"
          >
            <Plus className="h-4 w-4" aria-hidden />
            {t("addLine")}
          </button>
        )}
      </fieldset>

      <QuoteTotals total={total} locale={loc} />

      <div className="grid gap-4 sm:grid-cols-2">
        {text("deliveryEn", t("deliveryEn"), "ltr", bad("delivery"))}
        {text("deliveryAr", t("deliveryAr"), "rtl", bad("delivery"))}
      </div>

      <QuoteButtons
        status={info?.status ?? null}
        hasNumber={!!info?.number}
        pending={pending}
        link={link}
        onSend={send}
        onSave={save}
      />

      <div role="status" className="text-sm" data-testid="lead-quote-status">
        {okMessage && <p className="font-semibold text-buy">{okMessage}</p>}
        {err && <p className="font-semibold text-[#b91c1c]">{t(`err_${err}`)}</p>}
      </div>

      {link && (
        <p className="break-all text-xs text-faint">
          {t("linkLabel")}: <span dir="ltr">{link}</span>
        </p>
      )}
    </section>
  );
}
