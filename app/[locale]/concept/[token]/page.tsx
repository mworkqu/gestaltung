import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ConceptAnswered, ConceptAnswers } from "@/components/concept/concept-answers";
import { ConceptView } from "@/components/concept/concept-view";
import { MessagesScope } from "@/components/i18n/messages-scope";
import { getContactPhone } from "@/lib/contact-phone-server";
import { whatsappLink } from "@/lib/contact-phone";
import { localizeConcept, TOKEN_RE } from "@/lib/concept/schema";
import { conceptByToken } from "@/lib/concept/server";
import { asLocale } from "@/lib/locale";

import { sendConceptAnswers } from "./actions";

// The client's own engineering concept (migration 0117): a private link, never
// indexed. The token is the authorisation; the page reads one published
// concept through concept_by_token(). Unknown, unpublished, or before 0117
// runs: 404.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "R.concept" });
  return { title: t("metaTitleOwn"), robots: { index: false, follow: false } };
}

export default async function ConceptPage({ params }: { params: Promise<{ locale: string; token: string }> }) {
  const { locale: raw, token } = await params;
  setRequestLocale(raw);
  const locale = asLocale(raw);
  if (!TOKEN_RE.test(token)) notFound();
  const concept = await conceptByToken(token);
  if (!concept) notFound();

  const t = await getTranslations({ locale, namespace: "R.concept" });
  const data = localizeConcept(concept.title, concept.content, locale);
  const contact = await getContactPhone();
  const whatsappUrl = whatsappLink(contact, t("whatsappText"));

  return (
    <MessagesScope scope="concept">
      <ConceptView
        data={data}
        locale={locale}
        example={false}
        questions={
          concept.answeredAt ? (
            <ConceptAnswered questions={data.questions} answers={concept.answers ?? []} />
          ) : (
            <ConceptAnswers token={token} questions={data.questions} whatsappUrl={whatsappUrl} rtl={locale === "ar"} action={sendConceptAnswers} />
          )
        }
      />
    </MessagesScope>
  );
}
