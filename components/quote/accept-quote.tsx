"use client";

// "Accept quote" on /quote/<token>: the one primary button opens an inline
// confirm step that asks for the accepter's name; the server action marks the
// quote accepted once (quote_accept in 0117) and e-mails the owner. Then the
// page shows who accepted and a numbered "what happens next".

import { useRef, useState, useTransition, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { ArrowRight } from "lucide-react";

import { NextSteps } from "@/components/concept/next-steps";
import type { AcceptQuoteResult } from "@/app/[locale]/quote/[token]/actions";
import { dayFormatter } from "@/lib/format/date";
import type { Locale } from "@/lib/locale";

export type AcceptQuoteAction = (token: string, name: string) => Promise<AcceptQuoteResult>;

export function AcceptedQuote({ title, plan }: { title: string; plan: "split" | "full" }) {
  const t = useTranslations("R.quote");
  return (
    <div className="flex flex-col gap-4" data-testid="quote-accepted">
      <p role="status" className="rounded-[10px] bg-tint px-4 py-3 font-semibold text-navy">
        {title}
      </p>
      <NextSteps
        title={t("nextTitle")}
        steps={plan === "split" ? [t("next1Split"), t("next2"), t("next3Split")] : [t("next1Full"), t("next2"), t("next3Full")]}
      />
    </div>
  );
}

export function AcceptQuote({
  token,
  number,
  plan,
  locale,
  secondary,
  action,
}: {
  token: string;
  number: string;
  plan: "split" | "full";
  locale: Locale;
  /** Download PDF + Ask a question, kept beside the primary button. */
  secondary: ReactNode;
  action: AcceptQuoteAction;
}) {
  const t = useTranslations("R.quote");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [pending, start] = useTransition();
  const [result, setResult] = useState<AcceptQuoteResult | null>(null);
  const input = useRef<HTMLInputElement>(null);

  if (result?.ok) {
    return (
      <div className="flex flex-col gap-4">
        <AcceptedQuote
          title={t("acceptedTitle", { date: dayFormatter(locale).format(new Date(result.acceptedAt)), name: result.name })}
          plan={plan}
        />
        <div className="flex flex-wrap gap-3 print:hidden">{secondary}</div>
      </div>
    );
  }

  const err = result && !result.ok ? result.error : null;
  const arrow = locale === "ar" ? "h-4 w-4 -scale-x-100" : "h-4 w-4";

  function confirm(e: React.FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (n.length < 2 || n.length > 80) {
      setResult({ ok: false, error: "bad_name" });
      input.current?.focus();
      return;
    }
    start(async () => {
      try {
        setResult(await action(token, n));
      } catch {
        setResult({ ok: false, error: "failed" });
      }
    });
  }

  return (
    <div className="flex flex-col gap-4 print:hidden">
      {!open ? (
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className="g-btn-primary"
            onClick={() => {
              setOpen(true);
              requestAnimationFrame(() => input.current?.focus());
            }}
            data-testid="quote-accept"
          >
            {t("accept")}
            <ArrowRight className={arrow} aria-hidden />
          </button>
          {secondary}
        </div>
      ) : (
        <form onSubmit={confirm} noValidate className="g-card flex max-w-xl flex-col gap-3 p-5" data-testid="quote-accept-confirm">
          <h2 className="g-h3">{t("acceptTitle", { number })}</h2>
          <p className="g-muted">{t("acceptIntro")}</p>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="quote-accept-name" className="g-label">
              {t("acceptName")}
            </label>
            <input
              ref={input}
              id="quote-accept-name"
              autoComplete="name"
              maxLength={80}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (err) setResult(null);
              }}
              aria-invalid={err === "bad_name"}
              aria-describedby="quote-accept-error"
              className="g-input"
            />
          </div>
          <p id="quote-accept-error" role="alert" className="min-h-5 text-sm font-semibold text-[#B91C1C]">
            {err ? t(`err_${err}`) : null}
          </p>
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={pending} className="g-btn-primary">
              {pending ? t("accepting") : t("acceptConfirm")}
            </button>
            <button
              type="button"
              className="g-btn-secondary"
              onClick={() => {
                setOpen(false);
                setResult(null);
              }}
            >
              {t("cancel")}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
