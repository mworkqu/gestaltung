import { notFound, redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { MessagesScope } from "@/components/i18n/messages-scope";
import { FullReport } from "@/components/intake/full-report";
import { ReportOffer } from "@/components/intake/report-offer";
import { ReportPay } from "@/components/intake/report-pay";
import { loadReport, reportState } from "@/lib/evaluation/report-server";
import { formatQar } from "@/lib/format/money";
import { signInHref } from "@/lib/auth/next-path";
import { getContactPhone } from "@/lib/contact-phone-server";
import { evaluationSettings, loadSummary } from "@/lib/intake/server";
import { pageMetadata } from "@/lib/seo";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/uuid";

// The full report. Not paid yet: what it holds, its price and the pay step
// (Fawran; "paying is not set up yet" with the WhatsApp link until migration
// 0117 has run). Paid, or opened by a super_admin: the report itself.
// Private, like the summary.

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

  const [settings, phone, state] = await Promise.all([evaluationSettings(supabase), getContactPhone(), reportState(supabase, id)]);
  const summary = loaded.summary;
  const circuitOnly = loaded.intake?.path === "circuit";

  if (state.paid || loaded.isAdmin) {
    const report = await loadReport(supabase, id, { circuitOnly });
    if (!report) notFound();
    return (
      <FullReport
        locale={locale}
        name={summary.name}
        size={summary.size}
        report={report}
        paidQar={summary.reportQar}
        creditDays={settings.order_credit_days}
        backHref={`/projects/${id}/summary`}
        studioHref={`/projects/${id}/studio`}
        phone={phone}
      />
    );
  }

  const here = `/${locale}/projects/${id}/report`;
  return (
    <ReportOffer
      locale={locale}
      name={summary.name}
      size={summary.size}
      priceQar={summary.reportQar}
      creditDays={settings.order_credit_days}
      backHref={`/projects/${id}/summary`}
      phone={phone}
      circuitOnly={circuitOnly}
      engineerHourQar={settings.engineer_hour_qar}
      pay={(fallback) => (
        <MessagesScope scope="ideaSummary">
          <ReportPay
            projectId={id}
            name={summary.name}
            price={formatQar(summary.reportQar, locale, { decimals: 0 })}
            signInHref={user.is_anonymous ? signInHref(locale, here) : null}
            open={state.open}
          >
            {fallback}
          </ReportPay>
        </MessagesScope>
      )}
    />
  );
}
