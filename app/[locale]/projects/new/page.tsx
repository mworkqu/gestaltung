import { getTranslations, setRequestLocale } from "next-intl/server";
import { pageMetadata } from "@/lib/seo";

import { MyProjectsLink } from "@/components/projects/my-projects-link";
import { NewProjectForm } from "@/components/projects/new-project-form";
import { cn } from "@/lib/utils";
import { MessagesScope } from "@/components/i18n/messages-scope";
import { BriefPage } from "@/components/brief/brief-page";
import { TurnstileChallenge } from "@/components/turnstile-challenge";
import { turnstileEnabledForPages } from "@/lib/turnstile-server";
import { getServicePrices } from "@/lib/store/public-catalog";
import { drawingTiers } from "@/lib/pricing/service-tiers";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ for?: string }>;
}) {
  const { locale } = await params;
  const forDrawing = (await searchParams).for === "drawing";
  if (!forDrawing) {
    const r = await getTranslations({ locale, namespace: "R.brief" });
    return pageMetadata({ locale, path: "/projects/new", title: r("metaTitle"), description: r("metaDescription") });
  }
  const t = await getTranslations({ locale, namespace: "Projects" });
  return pageMetadata({
    locale,
    path: "/projects/new",
    title: t("drawingPageTitle"),
    description: t("drawingIntro"),
  });
}

// No sign-in wall. Plain /projects/new is "Start a project" (redesign, Dec
// 2026): the seven-step, problem-first project brief (components/brief). It
// is sent as a lead (/api/store-lead, source project_brief); no project is
// created. `/order` redirects here (next.config.mjs).
// `?for=drawing` is the drawing-request form (unchanged): "drawing request"
// wording, and of the three explanation lines only "why your number" applies.
export default async function NewProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ for?: string }>;
}) {
  const { locale } = await params;
  const forDrawing = (await searchParams).for === "drawing";
  setRequestLocale(locale);

  if (!forDrawing) return <BriefPage />;

  const t = await getTranslations("Projects");
  const isRtl = locale === "ar";
  const mono = (extra = "") =>
    cn(isRtl ? "font-sans" : "font-mono uppercase tracking-[0.18em]", extra);

  const turnstileEnabled = await turnstileEnabledForPages();
  const tiers = forDrawing ? drawingTiers(await getServicePrices()) : [];
  const explain = forDrawing ? ["explainWhy"] : ["explainNext", "explainFree", "explainWhy"];

  return (
    <MessagesScope scope="projects">
    <div className="container max-w-xl space-y-6 py-12">
      <header className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <p className={mono("text-[10px] text-azure")}>{t("kicker")}</p>
          <MyProjectsLink />
        </div>
        <h1 className="text-3xl font-extrabold tracking-tight text-heading">
          {forDrawing ? t("drawingHeading") : t("newHeading")}
        </h1>
        <p className="text-base leading-relaxed text-body">{forDrawing ? t("drawingIntro") : t("newIntro")}</p>
      </header>

      <ul className="space-y-2 text-sm leading-relaxed text-body">
        {explain.map((k) => (
          <li key={k} className="flex gap-2">
            <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-cobalt" />
            <span>{t(k)}</span>
          </li>
        ))}
      </ul>

      <NewProjectForm forDrawing={forDrawing} turnstileEnabled={turnstileEnabled} tiers={tiers} />
      <TurnstileChallenge enabled={turnstileEnabled} />
    </div>
    </MessagesScope>
  );
}
