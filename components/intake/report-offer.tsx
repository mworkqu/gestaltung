import { getTranslations } from "next-intl/server";
import { ArrowLeft, Check, MessageCircle } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { whatsappLink, type ContactPhone } from "@/lib/contact-phone";
import type { SizeId } from "@/lib/evaluation/settings";
import { formatQar } from "@/lib/format/money";

const INCLUDED = ["look", "parts", "wiring", "code", "case", "cost", "open"] as const;

// What the paid full report holds and what it costs, shown before anything is
// charged. `pay` renders the pay step around `fallback` — the "paying is not
// set up yet" lines with the WhatsApp link, which is what the visitor sees
// until migration 0117 has run (the same "not set up yet" behaviour the repo
// uses for every feature waiting on a migration).
export async function ReportOffer({
  locale,
  name,
  size,
  priceQar,
  creditDays,
  backHref,
  phone,
  pay,
}: {
  locale: string;
  name: string;
  size: SizeId;
  priceQar: number;
  creditDays: number;
  backHref: string;
  phone: ContactPhone;
  /** The pay step, given the not-set-up fallback to show when paying is not available. */
  pay?: (fallback: React.ReactNode) => React.ReactNode;
}) {
  const t = await getTranslations({ locale, namespace: "IdeaSummary" });
  const price = formatQar(priceQar, locale, { decimals: 0 });

  const fallback = (
    <>
      <p className="mt-6 max-w-xl text-sm leading-relaxed text-white/80" data-testid="report-pay-not-ready">
        {t("offerNotReady")}
      </p>
      <a
        href={whatsappLink(phone, t("offerWhatsappText", { name }))}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-4 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-cobalt px-6 py-3 text-sm font-semibold text-white transition hover:bg-cobalt-hover active:scale-[0.98]"
      >
        <MessageCircle className="h-4 w-4" strokeWidth={1.75} aria-hidden />
        {t("offerWhatsappCta")}
      </a>
    </>
  );

  return (
    <div className="container max-w-3xl page-stack" data-testid="report-offer-page" data-size={size}>
      <Link href={backHref} className="inline-flex min-h-[44px] items-center gap-1 px-1 text-sm font-medium text-mutedtext hover:text-cobalt">
        <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden />
        {t("offerBack")}
      </Link>

      <header className="neu hero-pad space-y-3">
        <p className="kicker text-mutedtext">{t("offerKicker", { size: t(`size_${size}`) })}</p>
        <h1 className="title-page">{t("offerTitle", { name })}</h1>
        <p className="text-base leading-relaxed text-body sm:text-lg">{t("offerIntro")}</p>
      </header>

      <section className="neu card-pad space-y-5">
        <h2 className="kicker text-cobalt">{t("offerIncludesTitle")}</h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {INCLUDED.map((k) => (
            <li key={k} className="tile flex items-start gap-3 p-4 text-sm leading-relaxed text-heading">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-cobalt" strokeWidth={1.75} aria-hidden />
              <span>{t(`offerIncludes_${k}`)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-[28px] bg-ink p-8 text-white sm:p-12">
        <p className="kicker text-white/70">{t("offerPriceLabel")}</p>
        <p className="mt-2 text-4xl font-extrabold tracking-tight" data-testid="report-price">
          {price}
        </p>
        <p className="mt-3 max-w-xl text-base leading-relaxed text-white/80">{t("offerCredit", { days: creditDays })}</p>
        {pay ? pay(fallback) : fallback}
      </section>
    </div>
  );
}
