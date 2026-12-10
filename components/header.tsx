import { getTranslations } from "next-intl/server";

import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { LogoMark } from "@/components/logo-mark";
import { LanguageSwitcher } from "@/components/language-switcher";
import { HeaderNav } from "@/components/header-nav";
import { CartIcon } from "@/components/parts/cart-icon";

// Site header (redesign, Dec 2026): logo, four links, then the language
// switch, cart, Sign in and one dark "Start a project" button. The company
// registration line and the CAD Champions link live in the footer.
export async function Header({ locale }: { locale: Locale }) {
  const tBrand = await getTranslations("Brand");
  const isRtl = locale === "ar";

  return (
    <header className="sticky top-0 z-40 w-full border-b border-line bg-white">
      <div className="g-container relative flex min-h-16 items-center gap-2 py-2.5 sm:gap-4">
        <Link href="/" className="flex min-h-11 min-w-0 shrink-0 items-center gap-2.5 text-navy">
          <LogoMark title={tBrand("name")} className="h-[34px] w-[34px]" />
          {/* The wordmark is the Latin brand name in both languages. */}
          <span dir="ltr" className="text-lg font-bold tracking-[-0.01em] max-[419px]:hidden">
            Gestaltung360
          </span>
        </Link>

        <HeaderNav isRtl={isRtl}>
          <LanguageSwitcher currentLocale={locale} />
          <CartIcon />
        </HeaderNav>
      </div>
    </header>
  );
}
