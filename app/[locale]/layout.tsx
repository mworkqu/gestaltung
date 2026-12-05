import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import localFont from "next/font/local";

import { routing, type Locale } from "@/i18n/routing";
import { siteDefaults } from "@/lib/seo";
import { pickMessages } from "@/lib/i18n/pick-messages";
import { BASE_MESSAGES } from "@/lib/i18n/scopes";
import { Header } from "@/components/header";
import { PageOpened } from "@/components/page-opened";
import { HeaderGate } from "@/components/header-gate";
import { TrustBlock } from "@/components/trust-block";
import { TrustGate } from "@/components/trust-gate";
import { Footer } from "@/components/footer";
import { FooterGate } from "@/components/footer-gate";
import { DashboardFooter } from "@/components/dashboard-footer";
import { AuthProvider } from "@/components/auth/auth-provider";
import { GuestClaimNotice } from "@/components/auth/guest-claim-notice";
import { CookieNotice } from "@/components/cookie-notice";
import { WebVitals } from "@/components/web-vitals";
import { CartProvider } from "@/components/parts/cart-provider";
import { ContactPhoneProvider } from "@/components/contact-phone-provider";
import { getContactPhone } from "@/lib/contact-phone-server";
import "../globals.css";

// Fonts (Phase G). Usage audit: the site uses weights 400, 500, 600, 700 and 800
// (font-normal / medium / semibold / bold / extrabold) and never 300 or 900.
//
// - Outfit and JetBrains Mono are variable fonts, so with no weight option each
//   is ONE woff2 per script covering every weight (before: six @font-face weights
//   for Outfit, two for Mono; the same file, but six rules for the browser).
// - IBM Plex Sans Arabic is a static family (one file per weight). Only 400 and
//   700 are loaded; CSS maps 500 to 400 and 600/800 to 700, so medium text looks
//   regular and semibold looks bold in Arabic. That drops two ~33 KB files.
// The files are in app/fonts and loaded with next/font/local rather than
// next/font/google: a Google fetch at build time made every build need the
// network, and when it failed `next build` died with "An error occurred in
// next/font" — which is what broke CI and would eventually have failed a
// deploy. Same faces, same subsets, same weights, now in the repository.
//
// - Only Outfit (latin) is preloaded. Preloading is decided per layout, not per
//   locale, so the Arabic face cannot be preloaded on /ar without also preloading
//   it on /en; it loads as soon as the CSS is parsed instead (display: swap with
//   a size-adjusted fallback, so the swap does not move the layout).
const sans = localFont({
  src: [{ path: "../fonts/outfit-variable.woff2", weight: "100 900", style: "normal" }],
  variable: "--font-sans",
  display: "swap",
  adjustFontFallback: "Arial",
});

const mono = localFont({
  src: [{ path: "../fonts/jetbrains-mono-variable.woff2", weight: "100 800", style: "normal" }],
  variable: "--font-mono",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
});

const sansArabic = localFont({
  src: [
    { path: "../fonts/ibm-plex-sans-arabic-400.woff2", weight: "400", style: "normal" },
    { path: "../fonts/ibm-plex-sans-arabic-700.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-sans-ar",
  display: "swap",
  preload: false,
  adjustFontFallback: "Arial",
});

// Sitewide default title and description, in the visitor's language. Written
// for customers (shop parts, get a part made, plan a product); pages override
// it with their own generateMetadata.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Meta" });
  // Icons come from the file conventions in app/ (favicon.ico, apple-icon.png,
  // both built from the 1024 px brand master) and the web manifest from
  // app/manifest.ts, so nothing is listed here. There is no app/icon.png:
  // public/icon.png already serves that path for the branded e-mails, and a
  // page file of the same name is a build conflict.
  return siteDefaults({ locale, title: t("siteTitle"), description: t("siteDescription") });
}

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!routing.locales.includes(locale as Locale)) {
    notFound();
  }

  setRequestLocale(locale);
  // Only the site chrome's client messages go to the browser here; pages add
  // their own with <MessagesScope> (lib/i18n/scopes.ts explains the scheme).
  const messages = pickMessages(await getMessages(), BASE_MESSAGES);

  const dir: "rtl" | "ltr" = locale === "ar" ? "rtl" : "ltr";

  // GA4 (owner decision D7): the ID is only handed to <CookieNotice>, which adds
  // gtag.js after the visitor presses Accept. Nothing from Google is in the page
  // or requested before that. Unset locally / in previews = never loads.
  const gaId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
  const phone = await getContactPhone();
  const tNav = await getTranslations({ locale, namespace: "Nav" });

  return (
    <html
      lang={locale}
      dir={dir}
      className={`${sans.variable} ${mono.variable} ${sansArabic.variable}`}
    >
      <body className="min-h-screen bg-background font-sans text-body">
        {/*
          F-034: the first focusable element on every page, off-screen until it
          takes focus. A keyboard visitor would otherwise tab the whole header
          on every page before reaching the content.
        */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-50 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-xl focus:bg-panel focus:px-5 focus:text-sm focus:font-semibold focus:text-heading focus:shadow-neu-sm"
        >
          {tNav("skipToContent")}
        </a>
        {/*
          Every product photo is hotlinked from the Shopify CDN (lib/store/image-url.ts),
          so the first one pays a cold DNS + TCP + TLS handshake to a second host - about
          half a second on a phone on mobile data, before a single image byte arrives.
          Warming it costs nothing and is the cheapest win on a slow connection.
          React 19 hoists these into <head>.
        */}
        <link rel="preconnect" href="https://cdn.shopify.com" crossOrigin="" />
        <link rel="dns-prefetch" href="https://cdn.shopify.com" />
        {/* Tells our own access log a page was really shown (no cookie, no personal data). */}
        <PageOpened />
        <NextIntlClientProvider locale={locale} messages={messages}>
          <ContactPhoneProvider phone={phone}>
          <AuthProvider>
            <CartProvider>
              <div className="flex min-h-screen flex-col">
                <HeaderGate>
                  <Header locale={locale as Locale} />
                </HeaderGate>
                <main id="main-content" tabIndex={-1} className="flex-1">
                  {children}
                </main>
                {/* P1-04: trust block above the footer; hidden where the header is hidden and on /trust. */}
                <TrustGate>
                  <TrustBlock />
                </TrustGate>
                <FooterGate compact={<DashboardFooter />}>
                  <Footer />
                </FooterGate>
              </div>
            </CartProvider>
          </AuthProvider>
          </ContactPhoneProvider>
          <CookieNotice gaId={gaId} />
          <WebVitals />
          {/* W1: "Try again" when moving a guest's work to the account failed. */}
          <GuestClaimNotice />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
