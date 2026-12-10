import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { MessagesScope } from "@/components/i18n/messages-scope";
import { QuoteView } from "@/components/quote/quote-view";
import { getContactPhone } from "@/lib/contact-phone-server";
import { whatsappLink } from "@/lib/contact-phone";
import { TOKEN_RE } from "@/lib/concept/schema";
import { asLocale } from "@/lib/locale";
import { quoteByToken } from "@/lib/quote/server";
import { quoteState } from "@/lib/quote/totals";

import { acceptQuoteAction } from "./actions";

// The client's own quote (migration 0117): a private link, never indexed. The
// token is the authorisation; the page reads one quote through
// quote_by_token(). Unknown, never sent, or before 0117 runs: 404.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "R.quote" });
  return { title: t("metaTitleOwn"), robots: { index: false, follow: false } };
}

export default async function QuotePage({ params }: { params: Promise<{ locale: string; token: string }> }) {
  const { locale: raw, token } = await params;
  setRequestLocale(raw);
  const locale = asLocale(raw);
  if (!TOKEN_RE.test(token)) notFound();
  const quote = await quoteByToken(token);
  if (!quote) notFound();

  const t = await getTranslations({ locale, namespace: "R.quote" });
  const contact = await getContactPhone();
  const other = locale === "ar" ? "en" : "ar";
  const pick = (en: string, ar: string) => ({ en, ar })[locale].trim() || ({ en, ar })[other].trim();
  const state = quoteState({ status: quote.status, validUntil: quote.valid_until }, Date.now());

  return (
    <MessagesScope scope="quote">
      <QuoteView
        locale={locale}
        state={state}
        number={quote.number}
        title={pick(quote.title_en, quote.title_ar)}
        lines={quote.lines.map((l) => ({ item: pick(l.item_en, l.item_ar), qty: l.qty, unit: l.unit_qar }))}
        delivery={pick(quote.delivery_en, quote.delivery_ar)}
        sentAt={quote.sent_at}
        validUntil={quote.valid_until}
        acceptedAt={quote.accepted_at}
        acceptedName={quote.accepted_name}
        whatsappUrl={whatsappLink(contact, t("whatsappText", { number: quote.number }))}
        token={token}
        acceptAction={acceptQuoteAction}
      />
    </MessagesScope>
  );
}
