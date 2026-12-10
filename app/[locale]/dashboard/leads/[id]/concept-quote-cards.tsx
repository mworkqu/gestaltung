import { getTranslations } from "next-intl/server";

import { StaffConceptCard } from "@/components/concept/staff-concept-card";
import { StaffQuoteCard } from "@/components/quote/staff-quote-card";
import { formFromConcept } from "@/lib/concept/form";
import { EMPTY_CONCEPT } from "@/lib/concept/schema";
import { loadLeadConcept } from "@/lib/concept/server";
import { defaultSiteUrl } from "@/lib/email/brand-layout";
import { asLocale } from "@/lib/locale";
import { formFromQuote, type QuoteForm } from "@/lib/quote/form";
import { loadLeadQuote, type QuoteRow } from "@/lib/quote/server";
import type { StaffQuoteInfo } from "@/components/quote/staff-quote-card";
import type { DbClient } from "@/lib/supabase/db";
import type { Inquiry } from "@/lib/supabase/types";

import { saveLeadConcept, saveLeadQuoteDraft, sendLeadQuote } from "./actions";

// The redesign's "Concept" and line-item "Quote" cards on one lead (0117).
// Before 0117 runs: one "Run migration 0117 first" line instead of both.
// The client links use the lead's own language.

function quoteInfo(q: QuoteRow | null): StaffQuoteInfo | null {
  if (!q) return null;
  return {
    status: q.status === "accepted" || q.status === "sent" ? q.status : "draft",
    number: q.number,
    validUntil: q.valid_until,
    acceptedAt: q.accepted_at,
    acceptedName: q.accepted_name,
  };
}

export async function ConceptQuoteCards({
  lead,
  locale,
  supabase,
  dateFmt,
}: {
  lead: Inquiry;
  locale: string;
  supabase: DbClient;
  dateFmt: Intl.DateTimeFormat;
}) {
  const [conceptState, quoteState] = await Promise.all([loadLeadConcept(supabase, lead.id), loadLeadQuote(supabase, lead.id)]);
  const t = await getTranslations("LeadConcept");

  if (conceptState.state === "missing" || quoteState.state === "missing") {
    return (
      <p className="neu p-5 text-sm font-semibold text-heading" data-testid="lead-run-migration-0117">
        {t("runMigration")}
      </p>
    );
  }
  if (conceptState.state === "error" || quoteState.state === "error") {
    return <p className="neu p-5 text-sm text-mutedtext">{t("loadError")}</p>;
  }

  const concept = conceptState.concept;
  const quote = quoteState.quote;
  const site = defaultSiteUrl();
  const clientLocale = asLocale(lead.locale);
  const answers =
    concept?.answered_at && concept.answerList
      ? {
          questions: concept.parsed.questions.map((q) => q.en || q.ar),
          answers: concept.answerList,
          answeredOn: dateFmt.format(new Date(concept.answered_at)),
        }
      : null;
  const quoteForm: QuoteForm = quote
    ? formFromQuote({ ...quote, lines: quote.parsedLines })
    : { titleEn: concept?.title_en ?? "", titleAr: concept?.title_ar ?? "", deliveryEn: "", deliveryAr: "", lines: [] };

  return (
    <>
      <StaffConceptCard
        leadId={lead.id}
        locale={locale}
        initialForm={formFromConcept(concept ? { en: concept.title_en, ar: concept.title_ar } : { en: lead.name, ar: "" }, concept?.parsed ?? EMPTY_CONCEPT)}
        initialStatus={concept ? (concept.status === "published" ? "published" : "draft") : null}
        token={concept?.token ?? null}
        linkBase={`${site}/${clientLocale}/concept/`}
        answers={answers}
        action={saveLeadConcept}
      />
      <StaffQuoteCard
        leadId={lead.id}
        locale={locale}
        initialForm={quoteForm}
        initialInfo={quoteInfo(quote)}
        token={quote?.token ?? null}
        linkBase={`${site}/${clientLocale}/quote/`}
        saveAction={saveLeadQuoteDraft}
        sendAction={sendLeadQuote}
      />
    </>
  );
}
