"use client";

import { useTransition } from "react";
import { useTranslations } from "next-intl";

import { usePathname, useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { cn } from "@/lib/utils";

// One button that names the OTHER language in its own script ("عربي" on the
// English site, "English" on the Arabic one) and switches to it on the same page.
export function LanguageSwitcher({ currentLocale }: { currentLocale: Locale }) {
  const t = useTranslations("LanguageSwitcher");
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();
  const other: Locale = currentLocale === "ar" ? "en" : "ar";

  return (
    <button
      type="button"
      lang={other}
      disabled={isPending}
      onClick={() => startTransition(() => router.replace(pathname, { locale: other }))}
      aria-label={other === "ar" ? t("switchToArabic") : t("switchToEnglish")}
      className={cn(
        "inline-flex min-h-10 items-center rounded-lg border border-line bg-white px-3 text-sm font-semibold text-navy transition-colors hover:bg-canvas disabled:opacity-60 max-md:min-h-11",
        other === "ar" && "font-arabic",
      )}
    >
      {other === "ar" ? "عربي" : "English"}
    </button>
  );
}
