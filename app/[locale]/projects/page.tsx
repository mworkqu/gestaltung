import { getTranslations, setRequestLocale } from "next-intl/server";
import { pageMetadata } from "@/lib/seo";
import { Plus } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { AddToClaude } from "@/components/connect/add-to-claude";
import { ProjectList } from "@/components/projects/project-list";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MessagesScope } from "@/components/i18n/messages-scope";
import { studioCardFacts, type StudioCardFacts } from "@/lib/projects/studio-facts";
import { chosenPreviewPath, previewUrls } from "@/lib/studio/server/preview-url";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Projects" });
  return pageMetadata({ locale, path: "/projects", title: t("metaTitle"), description: t("metaDescription"), noindex: true });
}

// Reads the session to decide on the guest line, so it must not be
// prerendered: a static build would always see "no user".
export const dynamic = "force-dynamic";

// Public. A visitor can land here with no account at all and start building.
export default async function ProjectsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations("Projects");
  const isRtl = locale === "ar";
  const mono = (extra = "") =>
    cn(isRtl ? "font-sans" : "font-mono uppercase tracking-[0.18em]", extra);

  // "Start one without an account" is for visitors and guests only (audit #21).
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const hasAccount = !!user && user.is_anonymous !== true;

  // Chosen Studio design pictures (P5-16), signed with the visitor's own session.
  const previews: Record<string, string> = {};
  const facts: Record<string, StudioCardFacts> = {};
  if (user) {
    const { data } = await supabase
      .from("projects")
      .select("id, product:studio->product, components:studio->components, answers:studio->answers")
      .eq("user_id", user.id);
    type StudioRow = { id: string; product?: Parameters<typeof chosenPreviewPath>[0]; components?: unknown; answers?: unknown };
    const all = (data ?? []) as StudioRow[];
    // Only projects that have a Studio doc: the others keep the legacy part tallies.
    for (const r of all) if (Array.isArray(r.components)) facts[r.id] = studioCardFacts(r.components, r.answers);
    const rows = all.map((r) => ({ id: r.id, path: chosenPreviewPath(r.product) }));
    const urls = await previewUrls(supabase, rows.map((r) => r.path));
    for (const r of rows) if (r.path && urls.has(r.path)) previews[r.id] = urls.get(r.path)!;
  }
  const tp = await getTranslations("StudioPreview");

  return (
    <MessagesScope scope="projects">
    <div className="container space-y-8 py-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <p className={mono("text-[10px] text-azure")}>{t("kicker")}</p>
          <h1 className="text-3xl font-extrabold tracking-tight text-heading sm:text-4xl">
            {t("listHeading")}
          </h1>
          {!hasAccount && (
            <p className="max-w-xl text-base leading-relaxed text-body">{t("listIntro")}</p>
          )}
        </div>
        <Button asChild size="lg">
          <Link href="/projects/new">
            <Plus className="me-2 h-4 w-4" />
            {t("newProject")}
          </Link>
        </Button>
      </header>

      {/* Offered where someone is about to start: designing in their own
          assistant is an alternative to the Studio, not a step inside it. */}
      <AddToClaude compact />

      <ProjectList previews={previews} previewAlt={tp("alt")} facts={facts} />
    </div>
    </MessagesScope>
  );
}
