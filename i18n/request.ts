import { getRequestConfig } from "next-intl/server";
import { routing, type Locale } from "./routing";

// CAD Champions strings live in their own files (messages/cad-champions/{locale}/*.json)
// and are merged under the "CC" namespace. Server-only: the client receives only
// what a layout passes to NextIntlClientProvider, so the site's pages ship no CC text.
const CC_MESSAGE_FILES = [
  "shell", "pages", "errors", "ui", "gallery", "dashboard", "onboarding", "account", "auth", "landing", "get-ready", "help", "upload", "test", "results", "training", "payments", "admin", "review",
] as const;

async function loadCcMessages(locale: Locale) {
  const entries = await Promise.all(
    CC_MESSAGE_FILES.map(async (file) => [
      file,
      (await import(`../messages/cad-champions/${locale}/${file}.json`)).default,
    ]),
  );
  return Object.fromEntries(entries);
}

// Redesign (Dec 2026) strings: one file per page under messages/redesign/{locale}/,
// merged under the "R" namespace (R.home, R.brief, ...). Client components get
// them through a scope entry such as "R.brief" (lib/i18n/scopes.ts).
const R_MESSAGE_FILES = [
  "chrome", "home", "brief", "concept", "quote", "part", "shop", "prices", "education", "limit",
] as const;

async function loadRedesignMessages(locale: Locale) {
  const entries = await Promise.all(
    R_MESSAGE_FILES.map(async (file) => [
      file,
      (await import(`../messages/redesign/${locale}/${file}.json`)).default,
    ]),
  );
  return Object.fromEntries(entries);
}

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale: Locale =
    requested && routing.locales.includes(requested as Locale)
      ? (requested as Locale)
      : routing.defaultLocale;

  const [site, cc, r] = await Promise.all([
    import(`../messages/${locale}.json`).then((m) => m.default),
    loadCcMessages(locale),
    loadRedesignMessages(locale),
  ]);

  return { locale, messages: { ...site, CC: cc, R: r } };
});
