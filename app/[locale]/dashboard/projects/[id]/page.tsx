import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { ProjectView } from "@/components/admin/project-view";
import { loadProjectOverview } from "@/lib/admin/project-overview-server";
import { requireSuperAdmin } from "@/lib/auth/guards";
import { asLocale } from "@/lib/locale";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { UUID_RE } from "@/lib/uuid";

// One client's project on one page, for the owner (super_admin only: the
// layout and this page both check). One card per Studio step with what the
// client did there; a step they never reached is greyed out. Read-only: the
// "open" link on a card goes to the client's own Studio page at that step.

export const dynamic = "force-dynamic";

export default async function AdminProjectViewPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  await requireSuperAdmin(locale);
  setRequestLocale(locale);
  if (!UUID_RE.test(id)) notFound();

  const page = await loadProjectOverview(await createClient(), createServiceClient(), id, asLocale(locale));
  if (!page) notFound();
  return <ProjectView page={page} locale={locale} />;
}
