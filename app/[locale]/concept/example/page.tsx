import { getTranslations, setRequestLocale } from "next-intl/server";

import { ConceptView } from "@/components/concept/concept-view";
import { ExampleQuestions } from "@/components/concept/example-questions";
import { getContactPhone } from "@/lib/contact-phone-server";
import { whatsappLink } from "@/lib/contact-phone";
import { EXAMPLE_CONCEPT, EXAMPLE_CONCEPT_TITLE } from "@/lib/concept/example";
import { localizeConcept } from "@/lib/concept/schema";
import { asLocale } from "@/lib/locale";
import { pageMetadata } from "@/lib/seo";

// The example engineering concept (redesign step 2 of 4): the small helper
// robot from the approved mockup, so a visitor sees what they get before
// starting. Static per locale. Nothing is sent from here.
export const revalidate = 86400;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "R.concept" });
  return pageMetadata({ locale, path: "/concept/example", title: t("metaTitle"), description: t("metaDescription") });
}

export default async function ConceptExamplePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  setRequestLocale(raw);
  const locale = asLocale(raw);
  const t = await getTranslations({ locale, namespace: "R.concept" });
  const data = localizeConcept(EXAMPLE_CONCEPT_TITLE, EXAMPLE_CONCEPT, locale);
  const contact = await getContactPhone();

  return (
    <ConceptView
      data={data}
      locale={locale}
      example
      questions={<ExampleQuestions questions={data.questions} locale={locale} whatsappUrl={whatsappLink(contact, t("whatsappText"))} />}
    />
  );
}
