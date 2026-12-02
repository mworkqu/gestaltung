"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { CheckCircle2, Loader2, Star } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Turnstile, turnstileActive } from "@/components/turnstile";
import {
  FEEDBACK_NAME_MAX,
  FEEDBACK_NOTES_MAX,
  FEEDBACK_PRODUCT_MAX,
  FEEDBACK_QUESTIONS,
  FEEDBACK_RATINGS,
  type FeedbackKey,
} from "@/lib/feedback/form";
import { cn } from "@/lib/utils";

const fieldClass =
  "w-full rounded-xl border border-white/60 bg-panel px-4 py-3 text-sm text-heading shadow-neu-inset transition placeholder:text-faint focus:outline-none focus:ring-2 focus:ring-cobalt/60";

const MAX_LENGTH: Partial<Record<FeedbackKey, number>> = {
  name: FEEDBACK_NAME_MAX,
  product: FEEDBACK_PRODUCT_MAX,
  notes: FEEDBACK_NOTES_MAX,
};

type Answers = Partial<Record<FeedbackKey, string>>;

/** The Feedback messages of both languages (owner: one page, Arabic and English together). */
export type FeedbackCopy = { ar: Record<string, string>; en: Record<string, string> };

// Arabic first, English under it. The inner spans carry the direction so each
// line reads correctly but still lines up on the page's own start side.
export function Bilingual({
  ar,
  en,
  arMark,
  enMark,
  enClassName,
}: {
  ar: string;
  en: string;
  arMark?: React.ReactNode;
  enMark?: React.ReactNode;
  enClassName?: string;
}) {
  return (
    <>
      <span className="block">
        <span dir="rtl" lang="ar">
          {ar}
        </span>
        {arMark}
      </span>
      <span className={cn("block", enClassName)}>
        <span dir="ltr" lang="en">
          {en}
        </span>
        {enMark}
      </span>
    </>
  );
}

// The customer survey. Answers go to /api/feedback, which stores them in the
// owner's Google Form (lib/feedback/form.ts holds the questions). Every text is
// shown in Arabic and English at once, whatever the site language is, so the
// strings come in as a prop instead of through useTranslations.
export function FeedbackForm({ copy, turnstileEnabled = false }: { copy: FeedbackCopy; turnstileEnabled?: boolean }) {
  const tCheck = useTranslations("Turnstile");
  const [answers, setAnswers] = useState<Answers>({});
  const [missing, setMissing] = useState<ReadonlySet<FeedbackKey>>(new Set());
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  // A Feedback message key (shown in both languages) or a ready Turnstile text.
  const [error, setError] = useState<{ key: string } | { text: string } | null>(null);
  const doneRef = useRef<HTMLDivElement>(null);

  // The long form collapses into the short thank-you box, which would leave
  // the reader looking at the footer.
  useEffect(() => {
    if (submitted) doneRef.current?.scrollIntoView({ block: "center" });
  }, [submitted]);

  const both = (key: string) => ({ ar: copy.ar[key] ?? "", en: copy.en[key] ?? "" });
  const subClass = "text-xs font-normal text-mutedtext";

  function setAnswer(key: FeedbackKey, value: string) {
    setAnswers((a) => ({ ...a, [key]: value }));
    if (missing.has(key)) {
      setMissing((m) => {
        const next = new Set(m);
        next.delete(key);
        return next;
      });
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    const unanswered = FEEDBACK_QUESTIONS.filter((q) => q.required && !(answers[q.key] ?? "").trim()).map(
      (q) => q.key
    );
    if (unanswered.length > 0) {
      setMissing(new Set(unanswered));
      setError({ key: "errorMissing" });
      document.getElementById(`feedback-${unanswered[0]}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (turnstileActive(turnstileEnabled) && !captcha) {
      setError({ text: tCheck("required") });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...answers,
          rating: Number(answers.rating),
          ...(captcha ? { turnstileToken: captcha } : {}),
        }),
      });
      if (res.status === 403) {
        setError({ text: tCheck("captchaFailed") });
        return;
      }
      if (!res.ok) throw new Error("bad status");
      setSubmitted(true);
    } catch {
      setError({ key: "errorSubmit" });
    } finally {
      setLoading(false);
      // The token is single-use: get a fresh one for any next attempt.
      if (captcha) setCaptchaReset((k) => k + 1);
    }
  }

  if (submitted) {
    return (
      <div ref={doneRef} className="neu-inset flex items-start gap-4 p-6" role="status">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-cobalt shadow-neu-sm">
          <CheckCircle2 className="h-6 w-6 text-white" strokeWidth={1.5} />
        </span>
        <div className="space-y-2">
          <p className="text-base font-bold text-heading">
            <Bilingual {...both("successTitle")} />
          </p>
          <p className="text-sm leading-relaxed text-body">
            <Bilingual {...both("successBody")} />
          </p>
        </div>
      </div>
    );
  }

  const rating = Number(answers.rating ?? 0);

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-7">
      {FEEDBACK_QUESTIONS.map((q) => {
        const id = `feedback-${q.key}`;
        const isMissing = missing.has(q.key);
        const label = (
          <Bilingual
            {...both(`q_${q.key}`)}
            enClassName={cn(subClass, "mt-0.5")}
            arMark={
              q.required ? (
                <span aria-hidden className="ms-1 text-cobalt">
                  *
                </span>
              ) : (
                <span className="ms-2 font-normal text-faint">{copy.ar.optional}</span>
              )
            }
            enMark={q.required ? null : <span className="ms-2 text-faint">{copy.en.optional}</span>}
          />
        );
        const labelClass = cn("block text-sm font-semibold", isMissing ? "text-destructive" : "text-heading");

        if (q.kind === "text" || q.kind === "textarea") {
          const shared = {
            id,
            name: q.key,
            dir: "auto",
            value: answers[q.key] ?? "",
            maxLength: MAX_LENGTH[q.key],
            "aria-required": q.required,
            "aria-invalid": isMissing,
            onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setAnswer(q.key, e.target.value),
          };
          return (
            <div key={q.key} className="space-y-2">
              <label htmlFor={id} className={labelClass}>
                {label}
              </label>
              {q.kind === "text" ? (
                <input type="text" {...shared} className={fieldClass} />
              ) : (
                <textarea rows={4} {...shared} className={cn(fieldClass, "resize-y")} />
              )}
            </div>
          );
        }

        if (q.kind === "scale") {
          return (
            <fieldset key={q.key} id={id} className="space-y-3">
              <legend className={labelClass}>{label}</legend>
              <div className="flex items-center gap-1">
                {FEEDBACK_RATINGS.map((n) => (
                  <label
                    key={n}
                    className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-xl transition hover:bg-panel has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-cobalt/60"
                  >
                    <input
                      type="radio"
                      name={q.key}
                      value={n}
                      checked={rating === n}
                      onChange={() => setAnswer(q.key, String(n))}
                      className="sr-only"
                      aria-label={`${copy.ar.ratingAria ?? ""} / ${copy.en.ratingAria ?? ""}`.replaceAll("{n}", String(n))}
                    />
                    <Star
                      aria-hidden
                      strokeWidth={1.5}
                      className={cn("h-8 w-8 transition", n <= rating ? "fill-cobalt text-cobalt" : "text-faint")}
                    />
                  </label>
                ))}
              </div>
              <p className="text-xs text-mutedtext">
                <Bilingual {...both(rating ? `rating_${rating}` : "ratingHint")} />
              </p>
            </fieldset>
          );
        }

        return (
          <fieldset key={q.key} id={id} className="space-y-3">
            <legend className={labelClass}>{label}</legend>
            <div className="flex flex-wrap gap-2">
              {q.options.map((o) => (
                <label key={o.id} className="cursor-pointer">
                  <input
                    type="radio"
                    name={q.key}
                    value={o.id}
                    checked={answers[q.key] === o.id}
                    onChange={() => setAnswer(q.key, o.id)}
                    className="peer sr-only"
                  />
                  <span className="group flex min-h-14 flex-col items-center justify-center rounded-2xl bg-panel px-4 py-2 text-center text-sm text-body shadow-neu-sm transition hover:text-cobalt peer-checked:bg-cobalt peer-checked:font-semibold peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-cobalt/60 peer-focus-visible:ring-offset-2">
                    <Bilingual {...both(`opt_${q.key}_${o.id}`)} enClassName="text-xs font-normal opacity-75" />
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}

      <Turnstile enabled={turnstileEnabled} onToken={setCaptcha} resetKey={captchaReset} action="feedback" />

      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {"key" in error ? <Bilingual {...both(error.key)} /> : error.text}
        </p>
      )}

      <Button type="submit" size="lg" disabled={loading} className="h-auto min-h-12 w-full rounded-full py-2 sm:w-auto sm:px-8">
        {loading && <Loader2 className="animate-spin" />}
        <span className="flex flex-col items-center leading-tight">
          <Bilingual {...both("submit")} enClassName="text-xs font-normal opacity-80" />
        </span>
      </Button>
    </form>
  );
}
