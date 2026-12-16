"use client";

// The client's questions on /idea/<token>: tap a choice, or type in "Other",
// then one Send button. Both languages are shown for every question so a
// colleague who reads the other language can help (migration 0118).

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import type { IdeaAnswersResult } from "@/app/[locale]/idea/[token]/actions";
import type { IdeaQuestion } from "@/lib/idea/questions";
import { cn } from "@/lib/utils";

import { IDEA_COPY } from "./idea-copy";

export function IdeaQuestions({
  token,
  questions,
  locale,
  action,
}: {
  token: string;
  questions: IdeaQuestion[];
  locale: "en" | "ar";
  action: (token: string, answers: string[]) => Promise<IdeaAnswersResult>;
}) {
  const c = IDEA_COPY[locale];
  const other = locale === "ar" ? "en" : "ar";
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>(() => questions.map(() => ""));
  const [typed, setTyped] = useState<string[]>(() => questions.map(() => ""));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const answer = (i: number) => [picked[i], typed[i]?.trim()].filter(Boolean).join(" - ");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const answers = questions.map((_, i) => answer(i));
    if (!answers.some(Boolean)) {
      setError(c.needOne);
      return;
    }
    setError(null);
    start(async () => {
      const r = await action(token, answers).catch(() => ({ ok: false as const, error: "failed" }));
      if (r.ok || r.error === "already") router.refresh();
      else setError(c.sendFailed);
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" data-testid="idea-questions">
      <ol className="flex flex-col gap-4">
        {questions.map((q, i) => {
          const opts = locale === "ar" ? q.options_ar : q.options_en;
          return (
            <li key={i} className="g-card flex flex-col gap-3 p-5">
              <div className="flex items-start gap-3">
                <span className="g-num shrink-0" aria-hidden>
                  {i + 1}
                </span>
                <div className="flex flex-col gap-1 pt-1">
                  <p id={`idea-q-${i}`} className="font-semibold text-navy">
                    {q[locale]}
                  </p>
                  <p className="text-[0.875rem] text-steel" dir={other === "ar" ? "rtl" : "ltr"} lang={other}>
                    {q[other]}
                  </p>
                </div>
              </div>
              {opts.length > 0 && (
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby={`idea-q-${i}`}>
                  {opts.map((o) => {
                    const on = picked[i] === o;
                    return (
                      <button
                        key={o}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setPicked((p) => p.map((v, j) => (j === i ? (on ? "" : o) : v)))}
                        className={cn(
                          "min-h-11 rounded-full border px-4 text-[0.9375rem] transition-colors",
                          on ? "border-navy bg-navy text-white" : "border-line bg-white text-navy hover:border-navy",
                        )}
                      >
                        {o}
                      </button>
                    );
                  })}
                </div>
              )}
              <label className="flex flex-col gap-1">
                <span className="text-[0.8125rem] text-steel">{c.other}</span>
                <textarea
                  id={`idea-a-${i}`}
                  rows={opts.length ? 1 : 2}
                  maxLength={500}
                  value={typed[i]}
                  onChange={(e) => setTyped((t) => t.map((v, j) => (j === i ? e.target.value : v)))}
                  className="w-full rounded-[10px] border border-line bg-white px-3 py-2 text-base text-navy"
                />
              </label>
            </li>
          );
        })}
      </ol>
      {error && (
        <p role="alert" className="font-medium text-red-700">
          {error}
        </p>
      )}
      <div>
        <button type="submit" className="g-btn-primary" disabled={pending}>
          {pending ? c.sending : c.send}
        </button>
      </div>
    </form>
  );
}
