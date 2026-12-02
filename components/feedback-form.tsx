"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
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

// The customer survey. Answers go to /api/feedback, which stores them in the
// owner's Google Form (lib/feedback/form.ts holds the questions).
export function FeedbackForm({ turnstileEnabled = false }: { turnstileEnabled?: boolean }) {
  const t = useTranslations("Feedback");
  const tCheck = useTranslations("Turnstile");
  const isRtl = useLocale() === "ar";
  const [answers, setAnswers] = useState<Answers>({});
  const [missing, setMissing] = useState<ReadonlySet<FeedbackKey>>(new Set());
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const doneRef = useRef<HTMLDivElement>(null);

  // The long form collapses into the short thank-you box, which would leave
  // the reader looking at the footer.
  useEffect(() => {
    if (submitted) doneRef.current?.scrollIntoView({ block: "center" });
  }, [submitted]);

  // English gets the monospace / uppercase Swiss treatment; Arabic stays clean.
  const mono = (extra = "") => cn(isRtl ? "font-sans" : "font-mono uppercase tracking-[0.18em]", extra);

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
      setError(t("errorMissing"));
      document.getElementById(`feedback-${unanswered[0]}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (turnstileActive(turnstileEnabled) && !captcha) {
      setError(tCheck("required"));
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
        setError(tCheck("captchaFailed"));
        return;
      }
      if (!res.ok) throw new Error("bad status");
      setSubmitted(true);
    } catch {
      setError(t("errorSubmit"));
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
        <div className="space-y-1">
          <p className="text-base font-bold text-heading">{t("successTitle")}</p>
          <p className="text-sm leading-relaxed text-body">{t("successBody")}</p>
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
          <>
            {t(`q_${q.key}`)}
            {q.required ? (
              <span aria-hidden className="ms-1 text-cobalt">
                *
              </span>
            ) : (
              <span className="ms-2 font-normal text-faint">{t("optional")}</span>
            )}
          </>
        );
        const labelClass = cn("block text-sm font-semibold", isMissing ? "text-destructive" : "text-heading");

        if (q.kind === "text" || q.kind === "textarea") {
          const shared = {
            id,
            name: q.key,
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
                      aria-label={t("ratingAria", { n })}
                    />
                    <Star
                      aria-hidden
                      strokeWidth={1.5}
                      className={cn("h-8 w-8 transition", n <= rating ? "fill-cobalt text-cobalt" : "text-faint")}
                    />
                  </label>
                ))}
              </div>
              <p className={mono("text-[10px] text-mutedtext")}>{rating ? t(`rating_${rating}`) : t("ratingHint")}</p>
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
                  <span className="inline-flex min-h-11 items-center rounded-full bg-panel px-4 text-sm text-body shadow-neu-sm transition hover:text-cobalt peer-checked:bg-cobalt peer-checked:font-semibold peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-cobalt/60 peer-focus-visible:ring-offset-2">
                    {t(`opt_${q.key}_${o.id}`)}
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
          {error}
        </p>
      )}

      <Button type="submit" size="lg" disabled={loading} className="w-full rounded-full sm:w-auto sm:px-8">
        {loading && <Loader2 className="animate-spin" />}
        {t("submit")}
      </Button>
    </form>
  );
}
