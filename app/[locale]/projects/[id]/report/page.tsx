import { notFound, redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ReportOffer } from "@/components/intake/report-offer";
import { signInHref } from "@/lib/auth/next-path";
import { getContactPhone } from "@/lib/contact-phone-server";
import { evaluationSettings, loadSummary } from "@/lib/intake/server";
import { pageMetadata } from "@/lib/seo";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/uuid";

// The full report's offer page: what it holds and its price, before anything
// is charged. Round 2 puts the payment and the report itself here; until then
// it says paying is not set up yet. Private, like the summary.

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "IdeaSummary" });
  return pageMetadata({ locale, path: "/projects", title: t("offerMetaTitle"), noindex: true });
}

export default async function ReportPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  if (!UUID_RE.test(id)) notFound();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(signInHref(locale, `/${locale}/projects/${id}/report`));

  const loaded = await loadSummary(supabase, user, id);
  if (!loaded.ok) notFound();
  // No card yet, or no contact yet: the summary page handles both.
  if (!loaded.summary || !loaded.unlocked) redirect(`/${locale}/projects/${id}/summary`);

  const [settings, phone] = await Promise.all([evaluationSettings(supabase), getContactPhone()]);
  return (
    <ReportOffer
      locale={locale}
      name={loaded.summary.name}
      size={loaded.summary.size}
      priceQar={loaded.summary.reportQar}
      creditDays={settings.order_credit_days}
      backHref={`/projects/${id}/summary`}
      phone={phone}
    />
  );
}
