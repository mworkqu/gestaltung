import { getTranslations, setRequestLocale } from "next-intl/server";

import { MessagesScope } from "@/components/i18n/messages-scope";
import { QuoteView } from "@/components/quote/quote-view";
import { getContactPhone } from "@/lib/contact-phone-server";
import { whatsappLink } from "@/lib/contact-phone";
import { asLocale } from "@/lib/locale";
import { EXAMPLE_QUOTE_DELIVERY, EXAMPLE_QUOTE_LINES, EXAMPLE_QUOTE_NUMBER, EXAMPLE_QUOTE_TITLE } from "@/lib/quote/example";
import { pageMetadata } from "@/lib/seo";

// The example quote (redesign step 3 of 4), from the approved mockup. Prices
// are a dash: every project gets its own quote. "Start a project" takes the
// place of "Accept quote". Static per locale.
export const revalidate = 86400;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "R.quote" });
  return pageMetadata({ locale, path: "/quote/example", title: t("metaTitle"), description: t("metaDescription") });
}

export default async function QuoteExamplePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  setRequestLocale(raw);
  const locale = asLocale(raw);
  const t = await getTranslations({ locale, namespace: "R.quote" });
  const contact = await getContactPhone();

  return (
    <MessagesScope scope="quote">
      <QuoteView
        locale={locale}
        state="example"
        number={EXAMPLE_QUOTE_NUMBER}
        title={EXAMPLE_QUOTE_TITLE[locale]}
        lines={EXAMPLE_QUOTE_LINES.map((l) => ({ item: l.item[locale], qty: l.qty, unit: null }))}
        delivery={EXAMPLE_QUOTE_DELIVERY[locale]}
        whatsappUrl={whatsappLink(contact, t("whatsappText", { number: EXAMPLE_QUOTE_NUMBER }))}
      />
    </MessagesScope>
  );
}
