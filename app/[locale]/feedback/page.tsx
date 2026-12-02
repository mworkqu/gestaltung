import { getTranslations, setRequestLocale } from "next-intl/server";

import { FeedbackForm } from "@/components/feedback-form";
import { MessagesScope } from "@/components/i18n/messages-scope";
import { metaFor } from "@/lib/meta";
import { turnstileEnabledForPages } from "@/lib/turnstile-server";
import { cn } from "@/lib/utils";

export const generateMetadata = metaFor("feedback");

// The customer survey after a design / printing job. The link is sent to
// customers; the answers are stored in the owner's Google Form (lib/feedback).
export default async function FeedbackPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations("Feedback");
  // Cached public read (tag "store-settings"): the page stays static / ISR.
  const turnstileEnabled = await turnstileEnabledForPages();
  const isRtl = locale === "ar";

  // English gets the monospace / uppercase Swiss treatment; Arabic stays clean.
  const mono = (extra = "") => cn(isRtl ? "font-sans" : "font-mono uppercase tracking-[0.18em]", extra);

  return (
    <MessagesScope scope="feedback">
      <div className="container max-w-3xl space-y-6 py-6">
        <section className="animate-fade-up flex flex-col gap-5 px-1">
          <span className="inline-flex w-fit items-center gap-2 rounded-full bg-panel px-3 py-1.5 shadow-neu-sm">
            <span className="h-2 w-2 rounded-full bg-cobalt" />
            <span className={mono("text-[10px] text-mutedtext")}>{t("kicker")}</span>
          </span>
          <h1 className="text-[2.25rem] font-extrabold leading-[1.05] tracking-tight text-heading sm:text-5xl lg:text-[3rem]">
            {t("heading")}
          </h1>
          <p className="max-w-2xl text-base leading-relaxed text-body sm:text-lg">{t("intro")}</p>
        </section>

        <section className="neu animate-fade-up delay-1 flex flex-col gap-6 p-6 sm:p-10">
          <div className={mono("flex items-center gap-1.5 text-[10px] font-semibold text-mutedtext")}>
            <span className="h-1.5 w-1.5 rounded-full bg-cobalt" />
            {t("formTag")}
          </div>
          <FeedbackForm turnstileEnabled={turnstileEnabled} />
        </section>
      </div>
    </MessagesScope>
  );
}
