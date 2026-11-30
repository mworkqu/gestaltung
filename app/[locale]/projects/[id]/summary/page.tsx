import { notFound, redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { MessagesScope } from "@/components/i18n/messages-scope";
import { IdeaSummaryNotReady, IdeaSummaryView } from "@/components/intake/idea-summary";
import { SummaryGate } from "@/components/intake/summary-gate";
import { signInHref } from "@/lib/auth/next-path";
import { loadSummary } from "@/lib/intake/server";
import { pageMetadata } from "@/lib/seo";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/uuid";

// The free idea summary (2026-11-30): a page with its own link, nothing to
// download. Private — the project's owner (a guest session counts) or a
// super_admin; anyone else gets a 404. It opens once a WhatsApp number is on
// file, and ends with one button: the full report and its price.

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "IdeaSummary" });
  return pageMetadata({ locale, path: "/projects", title: t("metaTitle"), noindex: true });
}

export default async function IdeaSummaryPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  if (!UUID_RE.test(id)) notFound();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(signInHref(locale, `/${locale}/projects/${id}/summary`));

  const loaded = await loadSummary(supabase, user, id);
  if (!loaded.ok) notFound();

  const editHref = `/projects/${id}/studio`;
  if (!loaded.summary) return <IdeaSummaryNotReady locale={locale} editHref={editHref} />;
  if (!loaded.unlocked) {
    return (
      <MessagesScope scope="ideaSummary">
        <SummaryGate projectId={id} knownPhone={!!loaded.knownPhone} />
      </MessagesScope>
    );
  }
  return <IdeaSummaryView locale={locale} summary={loaded.summary} reportHref={`/projects/${id}/report`} editHref={editHref} />;
}
