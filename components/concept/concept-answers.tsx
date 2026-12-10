"use client";

// The questions on a real concept (/concept/<token>): one answer box per
// question, "Send answers and get my quote" (the one primary button), then a
// thank-you with the answers and a numbered "what happens next". The action is
// passed in (app/[locale]/concept/[token]/actions.ts).

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { ArrowRight } from "lucide-react";

import { NextSteps } from "@/components/concept/next-steps";
import type { ConceptAnswersResult } from "@/app/[locale]/concept/[token]/actions";

export type SendAnswersAction = (token: string, answers: string[]) => Promise<ConceptAnswersResult>;

export function ConceptAnswered({ questions, answers }: { questions: string[]; answers: string[] }) {
  const t = useTranslations("R.concept");
  return (
    <section className="flex flex-col gap-4" data-testid="concept-answered">
      <h2 className="g-h2 text-[22px] sm:text-[22px]">{t("sentTitle")}</h2>
      <div className="g-card flex flex-col gap-3 p-6">
        <h3 className="g-h3">{t("yourAnswers")}</h3>
        <ol className="flex flex-col gap-3">
          {questions.map((q, i) => (
            <li key={i} className="flex flex-col gap-1">
              <span className="font-semibold text-navy">
                {i + 1}. {q}
              </span>
              <span className="whitespace-pre-line text-steel">{answers[i]?.trim() || t("noAnswer")}</span>
            </li>
          ))}
        </ol>
      </div>
      <NextSteps title={t("nextTitle")} steps={[t("next1"), t("next2"), t("next3")]} testId="concept-next" />
    </section>
  );
}

export function ConceptAnswers({
  token,
  questions,
  whatsappUrl,
  rtl,
  action,
}: {
  token: string;
  questions: string[];
  whatsappUrl: string;
  rtl: boolean;
  action: SendAnswersAction;
}) {
  const t = useTranslations("R.concept");
  const [values, setValues] = useState<string[]>(() => questions.map(() => ""));
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ConceptAnswersResult | null>(null);

  if (result?.ok) return <ConceptAnswered questions={questions} answers={result.answers} />;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!values.some((v) => v.trim())) {
      setResult({ ok: false, error: "bad_answers" });
      return;
    }
    start(async () => {
      try {
        setResult(await action(token, values));
      } catch {
        setResult({ ok: false, error: "failed" });
      }
    });
  }

  const err = result && !result.ok ? result.error : null;

  return (
    <form onSubmit={submit} className="flex flex-col gap-3.5" noValidate data-testid="concept-answers">
      <h2 className="g-h2 text-[22px] sm:text-[22px]">{t("questionsTitle", { count: questions.length })}</h2>
      <ol className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr))]">
        {questions.map((q, i) => (
          <li key={i} className="g-card flex flex-col gap-2.5 p-4">
            <label htmlFor={`concept-q${i}`} className="font-semibold text-navy">
              {i + 1}. {q}
            </label>
            <textarea
              id={`concept-q${i}`}
              rows={2}
              maxLength={1000}
              value={values[i]}
              onChange={(e) => {
                const next = [...values];
                next[i] = e.target.value;
                setValues(next);
                if (err) setResult(null);
              }}
              placeholder={t("answerPlaceholder")}
              className="g-input resize-y"
            />
          </li>
        ))}
      </ol>
      <p role="alert" className="min-h-5 text-sm font-semibold text-[#B91C1C]">
        {err ? t(`err_${err}`) : null}
      </p>
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={pending} className="g-btn-primary">
          {pending ? t("sending") : t("send")}
          <ArrowRight className={rtl ? "h-4 w-4 -scale-x-100" : "h-4 w-4"} aria-hidden />
        </button>
        <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="g-btn-secondary">
          {t("askWhatsapp")}
        </a>
      </div>
    </form>
  );
}
