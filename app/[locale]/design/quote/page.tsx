import { getTranslations, setRequestLocale } from "next-intl/server";

import { NextSteps } from "@/components/design/next-steps";
import { QuoteRequest } from "@/components/design/quote-request";
import { MessagesScope } from "@/components/i18n/messages-scope";
import { pageMetadata } from "@/lib/seo";
import { turnstileEnabledForPages } from "@/lib/turnstile-server";

// The step after choosing a file: contact details, then the request is sent
// (no sign-in). The file is stored and quoted by an engineer.
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "R.part" });
  return pageMetadata({ locale, path: "/design/quote", title: t("qMetaTitle"), description: t("qMetaDescription") });
}

export default async function DesignQuotePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("R.part");
  const turnstileEnabled = await turnstileEnabledForPages();

  return (
    <main className="g-container flex flex-wrap items-start gap-8 py-10 sm:py-14">
      <div className="flex min-w-0 flex-[2_1_420px] flex-col gap-5">
        <h1 className="g-h1">{t("qTitle")}</h1>
        <p className="g-lead">{t("qSub")}</p>
        <MessagesScope scope="designQuote">
          <QuoteRequest turnstileEnabled={turnstileEnabled} />
        </MessagesScope>
      </div>
      <div className="min-w-0 flex-[1_1_300px]">
        <NextSteps
          title={t("nextTitle")}
          steps={[1, 2, 3].map((n) => ({ title: t(`next${n}Title`), text: t(`next${n}Text`) }))}
          note={t("privacy")}
        />
      </div>
    </main>
  );
}
