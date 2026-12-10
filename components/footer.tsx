import { getLocale, getTranslations } from "next-intl/server";

import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { COMPANY, COMPANY_ADDRESS } from "@/lib/company";
import { ccPath } from "@/lib/cad-champions/routes";
import { getContactPhone } from "@/lib/contact-phone-server";
import { LEGAL_KEYS, LEGAL_SLUGS } from "@/lib/legal/content";
import { asLocale } from "@/lib/locale";

// Site footer (redesign, Dec 2026). Row 1 is the approved board: the registered
// company and address, then Education · About · Help · WhatsApp. Row 2 keeps
// what the old footer and header carried and a visitor or reviewer still needs:
// the policies, the C.R. number, payment methods, and the links that left the
// header (CAD Champions) and the long info column.
export async function Footer() {
  const locale = asLocale(await getLocale());
  const t = await getTranslations("R.chrome");
  const tOld = await getTranslations("Footer");
  const tLegal = await getTranslations("Legal");
  const tPay = await getTranslations("PayMethods");
  const phone = await getContactPhone();
  const legalName = locale === "ar" ? COMPANY.legalNameAr : COMPANY.legalNameEn;

  const link = "inline-flex min-h-11 items-center text-steel transition-colors hover:text-navy";
  const main = [
    { href: "/schools", label: t("education") },
    { href: "/about", label: t("about") },
    { href: "/contact", label: t("help") },
  ];
  const more = [
    { href: "/how-it-works", label: t("howItWorks") },
    { href: "/trust", label: t("trust") },
    { href: "/connect", label: t("connect") },
    ...LEGAL_SLUGS.map((slug) => ({ href: `/${slug}`, label: tLegal(`${LEGAL_KEYS[slug]}Footer`) })),
  ];
  const pay = (["cash_on_delivery", "fawran", "bank_transfer"] as const).map((m) => tPay(`${m}_title`)).join(" · ");

  return (
    <footer className="mt-10 border-t border-line bg-white text-sm text-steel">
      <div className="g-container flex flex-wrap items-center justify-between gap-x-8 gap-y-1 pt-5">
        <span>
          {legalName} · {COMPANY_ADDRESS[locale]}
        </span>
        <nav aria-label={t("footerNav")} className="flex flex-wrap gap-x-5">
          {main.map((l) => (
            <Link key={l.href} href={l.href} className={link}>
              {l.label}
            </Link>
          ))}
          <a href={phone.whatsappUrl} target="_blank" rel="noopener noreferrer" className={link}>
            WhatsApp
          </a>
        </nav>
      </div>
      <div className="g-container flex flex-wrap items-center justify-between gap-x-8 gap-y-1 border-t border-line/70 pb-6 pt-2 text-[13px]">
        <nav aria-label={t("moreNav")} className="flex flex-wrap gap-x-5">
          {more.map((l) => (
            <Link key={l.href} href={l.href} className={link}>
              {l.label}
            </Link>
          ))}
          {/* A plain <a>: CAD Champions URLs carry their own locale segment. */}
          <a href={ccPath(locale as Locale)} className={link}>
            {t("cadChampions")}
          </a>
        </nav>
        <p className="py-2">
          {tOld("crLine", { number: COMPANY.crNumber })} · {t("payLine", { methods: pay })}
        </p>
      </div>
    </footer>
  );
}
