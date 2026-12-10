import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight, MessageCircle } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { NextSteps } from "@/components/design/next-steps";
import { getContactPhone } from "@/lib/contact-phone-server";
import { formatQar } from "@/lib/pricing/plans";
import { pageMetadata } from "@/lib/seo";
import { getServicePrices } from "@/lib/store/public-catalog";
import { cn } from "@/lib/utils";

// Drawing help: no design file, send a sketch or a photo. Prices come from
// store_settings.service_prices (plain QAR). Static, no client components.
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "R.part" });
  return pageMetadata({ locale, path: "/design/drawing", title: t("dMetaTitle"), description: t("dMetaDescription") });
}

export default async function DrawingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("R.part");
  const [phone, prices] = await Promise.all([getContactPhone(), getServicePrices()]);
  const arrow = cn("h-4 w-4", locale === "ar" && "-scale-x-100");

  const tiers = [
    { name: t("dTier1"), text: t("dTier1Text"), price: t("dPrice", { n: formatQar(prices.drawing_simple) }) },
    { name: t("dTier2"), text: t("dTier2Text"), price: t("dPrice", { n: formatQar(prices.drawing_assembly) }) },
    { name: t("dTier3"), text: t("dTier3Text"), price: t("dPriceFrom", { n: formatQar(prices.drawing_complex_from) }) },
  ];

  return (
    <main className="g-container flex flex-wrap items-start gap-8 py-10 sm:py-14">
      <div className="flex min-w-0 flex-[2_1_420px] flex-col gap-6">
        <h1 className="g-h1">{t("dTitle")}</h1>
        <p className="g-lead">{t("dSub")}</p>

        <div className="flex flex-wrap gap-3">
          <Link href={{ pathname: "/projects/new", query: { for: "drawing" } }} className="g-btn-primary">
            {t("dCta")}
            <ArrowRight className={arrow} aria-hidden />
          </Link>
          <a href={phone.whatsappUrl} target="_blank" rel="noopener noreferrer" className="g-btn-secondary">
            <MessageCircle className="h-4 w-4" aria-hidden />
            {t("dWhatsApp")}
          </a>
        </div>

        <section aria-labelledby="draw-prices" className="flex flex-col gap-3 pt-2">
          <h2 id="draw-prices" className="g-h3">
            {t("dPricesTitle")}
          </h2>
          <ul className="flex flex-col gap-3">
            {tiers.map((tier) => (
              <li key={tier.name} className="g-card flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-4">
                <div className="min-w-0">
                  <p className="font-semibold text-navy">{tier.name}</p>
                  <p className="g-muted">{tier.text}</p>
                </div>
                <p className="font-semibold tabular-nums text-navy" dir="ltr">
                  {tier.price}
                </p>
              </li>
            ))}
          </ul>
        </section>

        <Link href="/design" className="g-link inline-flex min-h-11 items-center gap-1.5 self-start">
          {t("dHaveFile")}
          <ArrowRight className={arrow} aria-hidden />
        </Link>
      </div>
      <div className="min-w-0 flex-[1_1_300px]">
        <NextSteps
          title={t("dStepsTitle")}
          steps={[1, 2, 3].map((n) => ({ title: t(`dStep${n}Title`), text: t(`dStep${n}Text`) }))}
          note={t("privacy")}
        />
      </div>
    </main>
  );
}
