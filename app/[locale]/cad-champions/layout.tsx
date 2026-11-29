import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import localFont from "next/font/local";

import { CcDeniedToast } from "@/components/cad-champions/auth/denied-toast";
import { CcContentOverridesProvider } from "@/components/cad-champions/content/content-overrides";
import { CcFooter } from "@/components/cad-champions/shell/cc-footer";
import { CcHeader } from "@/components/cad-champions/shell/cc-header";
import { CcSessionProvider } from "@/components/cad-champions/shell/session-context";
import { ToastProvider } from "@/components/cad-champions/ui";
import { applyMessageOverrides, clientOverrides } from "@/lib/cad-champions/content/overrides";
import { loadContentOverrides } from "@/lib/cad-champions/content/overrides-server";
import { ccLayoutMetadata } from "@/lib/cad-champions/metadata";
import { isCcLocale } from "@/lib/cad-champions/routes";
import { pickMessages } from "@/lib/i18n/pick-messages";
import { BASE_MESSAGES } from "@/lib/i18n/scopes";
import { cn } from "@/lib/utils";

// CAD Champions shell. Public URL /cad-champions/{en,ar}/… is rewritten by
// middleware.ts to this internal route, so the site's [locale] layout above
// sets <html lang dir> (ar -> lang="ar" dir="rtl") and the site's Header,
// TrustBlock and Footer are hidden by their gates (lib/cad-champions/cc-routing.ts
// isCcPath). Fonts: IBM Plex Sans for English text, loaded only here (the main
// site's fonts are unchanged); Arabic uses the site's --font-sans-ar.
const ccSans = localFont({
  // Local, not next/font/google: a build should not need the network. See the
  // note in app/[locale]/layout.tsx.
  src: [
    { path: "../../fonts/ibm-plex-sans-400.woff2", weight: "400", style: "normal" },
    { path: "../../fonts/ibm-plex-sans-500.woff2", weight: "500", style: "normal" },
    { path: "../../fonts/ibm-plex-sans-600.woff2", weight: "600", style: "normal" },
    { path: "../../fonts/ibm-plex-sans-700.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-cc-sans",
  display: "swap",
  adjustFontFallback: "Arial",
});

const FONT_STACK = {
  en: "var(--font-cc-sans), ui-sans-serif, system-ui, sans-serif",
  ar: "var(--font-sans-ar), var(--font-cc-sans), ui-sans-serif, system-ui, sans-serif",
} as const;

// No force-dynamic and no session read here: the header account menu loads the
// session in the browser (components/cad-champions/shell/session-context.tsx),
// so public CC pages can be prerendered. Signed-in pages are dynamic on their
// own (requireCcUser / requireCcStaff read cookies) and each enforces auth
// itself; this layout enforces none.

type Params = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { locale } = await params;
  if (!isCcLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: "CC.shell" });
  return ccLayoutMetadata({ locale, brand: t("brand"), description: t("meta.description") });
}

export default async function CadChampionsLayout({ children, params }: Params & { children: React.ReactNode }) {
  const { locale } = await params;
  if (!isCcLocale(locale)) notFound();
  setRequestLocale(locale);

  // A nested provider REPLACES the locale layout's messages, so keep the site
  // chrome's base set (cookie notice etc. live outside this subtree, but any
  // site client component rendered here still finds them) and add all CC text.
  // CC client components only read "CC.*" (lib/cad-champions/messages.test.ts).
  const all = await getMessages();
  // "Turnstile": the site's bot-check widget is reused on the CC auth forms.
  // Admin-edited copy (cc_content_overrides, 0085) replaces message-file
  // leaves for this locale; the message files stay the fallback.
  const overrides = await loadContentOverrides(locale);
  const messages = {
    ...pickMessages(all, [...BASE_MESSAGES, "Turnstile"]),
    CC: applyMessageOverrides((all.CC ?? {}) as Record<string, unknown>, overrides),
  };
  const t = await getTranslations({ locale, namespace: "CC.shell" });

  return (
    <NextIntlClientProvider messages={messages}>
      <div
        data-cc=""
        className={cn(
          ccSans.variable,
          "flex min-h-[100dvh] flex-col bg-background text-body",
          // Site components inside CC that carry `font-sans` keep the CC face.
          "[&_.font-sans]:[font-family:inherit]",
          locale === "ar" ? "leading-[1.7]" : "leading-[1.5]",
        )}
        style={{ fontFamily: FONT_STACK[locale] }}
      >
        <CcContentOverridesProvider value={clientOverrides(overrides)}>
        <CcSessionProvider>
        <ToastProvider>
          <a
            href="#cc-main"
            className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-accent focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:text-accent-foreground"
          >
            {t("skipToContent")}
          </a>
          <CcHeader locale={locale} />
          <Suspense fallback={null}>
            <CcDeniedToast />
          </Suspense>
          <div id="cc-main" tabIndex={-1} className="flex-1 focus:outline-none">
            {children}
          </div>
          <CcFooter locale={locale} />
        </ToastProvider>
        </CcSessionProvider>
        </CcContentOverridesProvider>
      </div>
    </NextIntlClientProvider>
  );
}
