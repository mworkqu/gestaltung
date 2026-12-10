import { getTranslations, setRequestLocale } from "next-intl/server";

import { parseStoreParams } from "@/lib/store/catalog";
import { pageMetadata } from "@/lib/seo";
import { StoreListing } from "./store-listing";

// /store: the shop page, the shared listing (store-listing.tsx, also rendered by ./search). Static / ISR: it
// never reads searchParams. A URL with ?q / ?category / ?material / ?stock /
// ?sort / ?page is rewritten (next.config.mjs) to ./search/page.tsx, which
// renders the same listing dynamically from cached data.
export const revalidate = 86400; // = STOREFRONT_REVALIDATE (lib/cache/storefront.ts); the daily sync purges by tag

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Meta" });
  return pageMetadata({ locale, path: "/store", title: t("storeTitle"), description: t("storeDescription") });
}

export default async function StorePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  // Heading, search, category chips, cards, paging and the seasonal banner.
  return <StoreListing locale={locale} state={parseStoreParams({})} />;
}
