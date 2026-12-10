// The questions on /concept/example. Nothing can be sent from an example, so
// the answer boxes are shown switched off, a line says it is an example, and
// the one primary button starts a real project instead. Server component.

import { getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";

import { Link } from "@/i18n/navigation";
import type { Locale } from "@/lib/locale";

export async function ExampleQuestions({ questions, locale, whatsappUrl }: { questions: string[]; locale: Locale; whatsappUrl: string }) {
  const t = await getTranslations({ locale, namespace: "R.concept" });
  return (
    <section className="flex flex-col gap-3.5" aria-labelledby="concept-questions">
      <h2 id="concept-questions" className="g-h2 text-[22px] sm:text-[22px]">
        {t("questionsTitle", { count: questions.length })}
      </h2>
      <ol className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr))]">
        {questions.map((q, i) => (
          <li key={i} className="g-card flex flex-col gap-2.5 p-4">
            <label htmlFor={`example-q${i}`} className="font-semibold text-navy">
              {i + 1}. {q}
            </label>
            <input id={`example-q${i}`} disabled placeholder={t("answerPlaceholder")} className="g-input cursor-not-allowed bg-canvas" />
          </li>
        ))}
      </ol>
      <p className="rounded-[10px] bg-tint px-4 py-3 text-[15px] text-navy" data-testid="concept-example-note">
        {t("exampleNote")}
      </p>
      <div className="flex flex-wrap gap-3">
        <Link href="/projects/new" className="g-btn-primary">
          {t("startProject")}
          <ArrowRight className={locale === "ar" ? "h-4 w-4 -scale-x-100" : "h-4 w-4"} aria-hidden />
        </Link>
        <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="g-btn-secondary">
          {t("askWhatsapp")}
        </a>
      </div>
    </section>
  );
}
