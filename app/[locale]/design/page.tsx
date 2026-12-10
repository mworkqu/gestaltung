import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { DesignDropzone } from "@/components/design/design-dropzone";
import { NextSteps } from "@/components/design/next-steps";
import { MessagesScope } from "@/components/i18n/messages-scope";
import { pageMetadata } from "@/lib/seo";
import { cn } from "@/lib/utils";

// "Get a part made": upload first, then a numbered "what happens next". Static.
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "R.part" });
  return pageMetadata({ locale, path: "/design", title: t("metaTitle"), description: t("metaDescription") });
}

export default async function DesignHubPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("R.part");
  const arrow = cn("h-4 w-4", locale === "ar" && "-scale-x-100");

  return (
    <main className="g-container flex flex-wrap items-start gap-8 py-10 sm:py-14">
      <div className="flex min-w-0 flex-[2_1_420px] flex-col gap-5">
        <h1 className="g-h1">{t("title")}</h1>
        <p className="g-lead">{t("sub")}</p>
        <MessagesScope scope="design">
          <DesignDropzone />
        </MessagesScope>
        <Link href="/design/drawing" className="g-link inline-flex min-h-11 items-center gap-1.5">
          {t("noFile")}
          <ArrowRight className={arrow} aria-hidden />
        </Link>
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
