import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { pageMetadata } from "@/lib/seo";
import { cn } from "@/lib/utils";

// /schools: the teacher's entry point. Static, no client components. Class
// prices are not confirmed yet, so the page says they are quoted per class.
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "R.education" });
  return pageMetadata({ locale, path: "/schools", title: t("metaTitle"), description: t("metaDescription") });
}

export default async function SchoolsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("R.education");
  const arrow = cn("h-4 w-4", locale === "ar" && "-scale-x-100");

  return (
    <main className="g-container flex flex-col gap-7 py-10 sm:py-14">
      <div className="flex max-w-[720px] flex-col gap-3">
        <span className="g-pill self-start">{t("kicker")}</span>
        <h1 className="g-h1">{t("title")}</h1>
        <p className="g-lead">{t("sub")}</p>
      </div>

      <ol className="grid gap-4 sm:grid-cols-3">
        {[1, 2, 3].map((n) => (
          <li key={n} className="g-card flex flex-col gap-3 p-6">
            <span className="g-num">{n}</span>
            <h2 className="g-h3">{t(`step${n}Title`)}</h2>
            <p className="g-muted">{t(`step${n}Text`)}</p>
          </li>
        ))}
      </ol>

      <p className="g-muted max-w-[720px]">{t("priceNote")}</p>

      <div className="flex flex-wrap gap-3">
        <Link href="/schools/classes" className="g-btn-primary">
          {t("ctaCreate")}
          <ArrowRight className={arrow} aria-hidden />
        </Link>
        <Link href="/contact?kind=school" className="g-btn-secondary">
          {t("ctaTalk")}
        </Link>
      </div>
    </main>
  );
}
