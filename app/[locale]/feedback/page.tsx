import { getMessages, setRequestLocale } from "next-intl/server";

import { Bilingual, FeedbackForm, type FeedbackCopy } from "@/components/feedback-form";
import { MessagesScope } from "@/components/i18n/messages-scope";
import { metaFor } from "@/lib/meta";
import { turnstileEnabledForPages } from "@/lib/turnstile-server";

export const generateMetadata = metaFor("feedback");

// The customer survey after a design / printing job. The link is sent to
// customers; the answers are stored in the owner's Google Form (lib/feedback).
// Owner decision 2026-12-02: the survey shows Arabic and English together, on
// both /ar/feedback and /en/feedback, so one link works for every customer.
export default async function FeedbackPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  const [arAll, enAll] = await Promise.all([getMessages({ locale: "ar" }), getMessages({ locale: "en" })]);
  const copy: FeedbackCopy = {
    ar: (arAll as unknown as { Feedback: Record<string, string> }).Feedback,
    en: (enAll as unknown as { Feedback: Record<string, string> }).Feedback,
  };
  const both = (key: string) => ({ ar: copy.ar[key] ?? "", en: copy.en[key] ?? "" });
  // Cached public read (tag "store-settings"): the page stays static / ISR.
  const turnstileEnabled = await turnstileEnabledForPages();

  return (
    <MessagesScope scope="feedback">
      <div className="container max-w-3xl space-y-6 py-6">
        <section className="animate-fade-up flex flex-col gap-5 px-1">
          <span className="inline-flex w-fit items-center gap-2 rounded-full bg-panel px-3 py-1.5 shadow-neu-sm">
            <span className="h-2 w-2 rounded-full bg-cobalt" />
            <span className="text-[11px] text-mutedtext">
              <span lang="ar" dir="rtl">
                {copy.ar.kicker}
              </span>
              {" · "}
              <span lang="en" dir="ltr">
                {copy.en.kicker}
              </span>
            </span>
          </span>
          <h1 className="text-[2.25rem] font-extrabold leading-[1.1] tracking-tight text-heading sm:text-5xl">
            <Bilingual {...both("heading")} enClassName="mt-2 text-2xl font-bold text-body sm:text-3xl" />
          </h1>
          <p className="max-w-2xl space-y-2 text-base leading-relaxed text-body">
            <Bilingual {...both("intro")} enClassName="mt-2 text-sm text-mutedtext" />
          </p>
        </section>

        <section className="neu animate-fade-up delay-1 flex flex-col gap-6 p-6 sm:p-10">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-mutedtext">
            <span className="h-1.5 w-1.5 rounded-full bg-cobalt" />
            <span lang="ar" dir="rtl">
              {copy.ar.formTag}
            </span>
            {" · "}
            <span lang="en" dir="ltr">
              {copy.en.formTag}
            </span>
          </div>
          <FeedbackForm copy={copy} turnstileEnabled={turnstileEnabled} />
        </section>
      </div>
    </MessagesScope>
  );
}
