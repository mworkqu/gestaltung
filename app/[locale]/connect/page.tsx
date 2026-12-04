import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight, MessageCircle, Sparkles } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { AddToClaude } from "@/components/connect/add-to-claude";
import { AssistantPicker } from "@/components/connect/assistant-picker";
import { FirstChat } from "@/components/connect/first-chat";
import { BlueprintDecor, V2_TITLE } from "@/components/marketing/v2";
import { MessagesScope } from "@/components/i18n/messages-scope";
import { getContactPhone } from "@/lib/contact-phone-server";
import { metaFor } from "@/lib/meta";
import { SITE_URL } from "@/lib/seo";
import { cn } from "@/lib/utils";

// /connect — how to use Gestaltung360 from inside the visitor's own AI
// assistant. Static: the assistant picker is client-side state, never a
// query parameter, so this page stays ISR like every other public page.
//
// The plan table is the point of the page as much as the steps are. What an
// assistant allows is set by the vendor, not by us, and today the three differ
// sharply: Claude works on every plan, ChatGPT needs a Business or Enterprise
// workspace for the tools that write, and Gemini's custom apps are US-only.
// Sending someone through four steps before telling them their plan cannot do
// it would waste their time and look like our fault.
export const generateMetadata = metaFor("connect");

const MCP_URL = `${SITE_URL}/api/mcp`;

// Rows of the "what works where" table. `tone` only picks the dot colour.
const MATRIX: { key: string; tone: "ok" | "limited" | "no" }[] = [
  { key: "claudeFree", tone: "ok" },
  { key: "claudePaid", tone: "ok" },
  { key: "chatgptFree", tone: "no" },
  { key: "chatgptPro", tone: "limited" },
  { key: "chatgptBusiness", tone: "ok" },
  { key: "geminiPersonal", tone: "no" },
  { key: "geminiEnterprise", tone: "limited" },
];

const DOT: Record<"ok" | "limited" | "no", string> = {
  ok: "bg-cobalt",
  limited: "bg-amber-500",
  no: "bg-rose-500",
};

export default async function ConnectPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations("Connect");
  const phone = await getContactPhone();
  const isRtl = locale === "ar";
  const arrow = cn("h-4 w-4", isRtl && "-scale-x-100");

  return (
    <MessagesScope scope="connect">
      <div className="container page-stack">
        {/* Hero */}
        <section className="neu animate-fade-up relative overflow-hidden px-5 py-10 sm:px-12 sm:py-14 lg:px-16 lg:py-16">
          <BlueprintDecor />
          <div className="relative max-w-4xl space-y-5 sm:space-y-7">
            <span className="kicker block text-mutedtext">{t("kicker")}</span>
            <h1 className={V2_TITLE}>{t("heading")}</h1>
            <p className="max-w-2xl text-base leading-relaxed text-body sm:text-xl">{t("intro")}</p>
            <p className="max-w-2xl text-sm leading-relaxed text-mutedtext">{t("introSecond")}</p>
          </div>
        </section>

        {/* What works where — before the steps, deliberately. */}
        <section className="neu animate-fade-up space-y-5 card-pad">
          <div className="space-y-2">
            <h2 className="title-section">{t("matrixHeading")}</h2>
            <p className="max-w-3xl text-sm leading-relaxed text-body">{t("matrixIntro")}</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] border-collapse text-start text-sm">
              <thead>
                <tr className="border-b border-hairline">
                  <th scope="col" className="py-3 pe-4 text-start kicker text-mutedtext">
                    {t("matrixAssistant")}
                  </th>
                  <th scope="col" className="py-3 pe-4 text-start kicker text-mutedtext">
                    {t("matrixPlan")}
                  </th>
                  <th scope="col" className="py-3 text-start kicker text-mutedtext">
                    {t("matrixWorks")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {MATRIX.map(({ key, tone }) => (
                  <tr key={key} className="border-b border-hairline last:border-0">
                    <th scope="row" className="py-3 pe-4 text-start font-semibold text-heading">
                      {t(`${key}Assistant`)}
                    </th>
                    <td className="py-3 pe-4 text-mutedtext">{t(`${key}Plan`)}</td>
                    <td className="py-3 text-body">
                      <span className="flex items-start gap-2">
                        <span
                          aria-hidden
                          className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", DOT[tone])}
                        />
                        <span className="min-w-0">{t(`${key}Works`)}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs leading-relaxed text-faint">{t("matrixFootnote")}</p>
        </section>

        {/* The steps. The one-click link comes first: a Claude user never has
            to read the steps below, and the picker is the fallback for
            everyone else (and for Claude, if the dialog does not open). */}
        <section className="neu animate-fade-up space-y-6 card-pad">
          <div className="space-y-2">
            <h2 className="title-section">{t("stepsHeading")}</h2>
            <p className="max-w-3xl text-sm leading-relaxed text-body">{t("stepsIntro")}</p>
          </div>
          <AddToClaude />
          <AssistantPicker mcpUrl={MCP_URL} />
        </section>

        {/* Adding it is half the job; this is the other half. Deliberately
            before "what it can do": that section is a list of abilities, this
            one is the conversation a first-time visitor actually has. */}
        <section className="neu animate-fade-up space-y-6 card-pad">
          <div className="space-y-2">
            <h2 className="title-section">{t("firstHeading")}</h2>
            <p className="max-w-3xl text-sm leading-relaxed text-body">{t("firstIntro")}</p>
          </div>
          <FirstChat />
        </section>

        {/* What it can do once connected */}
        <section className="neu animate-fade-up space-y-5 card-pad">
          <h2 className="title-section">{t("abilitiesHeading")}</h2>
          <ul className="grid gap-4 sm:grid-cols-2">
            {[1, 2, 3, 4].map((n) => (
              <li key={n} className="tile flex items-start gap-3">
                <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-cobalt" strokeWidth={1.5} aria-hidden />
                <div className="min-w-0 space-y-1">
                  <h3 className="title-card">{t(`ability${n}Title`)}</h3>
                  <p className="text-sm leading-relaxed text-mutedtext">{t(`ability${n}Copy`)}</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="text-sm leading-relaxed text-mutedtext">{t("abilitiesPrivacy")}</p>
        </section>

        {/* The two ways forward */}
        <section className="grid gap-5 lg:grid-cols-2">
          <div className="neu animate-fade-up space-y-4 card-pad">
            <h2 className="title-section">{t("selfTitle")}</h2>
            <p className="text-sm leading-relaxed text-body">{t("selfCopy")}</p>
            <Button asChild size="lg" variant="secondary" className="rounded-full">
              <Link href="/how-it-works">
                {t("selfCta")}
                <ArrowRight className={cn("ms-1", arrow)} aria-hidden />
              </Link>
            </Button>
          </div>
          <div className="neu animate-fade-up space-y-4 card-pad">
            <h2 className="title-section">{t("helpTitle")}</h2>
            <p className="text-sm leading-relaxed text-body">{t("helpCopy")}</p>
            <Button asChild size="lg" className="rounded-full">
              <Link href="/contact">
                {t("helpCta")}
                <ArrowRight className={cn("ms-1", arrow)} aria-hidden />
              </Link>
            </Button>
          </div>
        </section>

        {/* Closing band */}
        <section className="animate-fade-up overflow-hidden rounded-[1.75rem] bg-ink p-8 sm:p-12">
          <div className="relative flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
            <div aria-hidden className="bg-blueprint-grid pointer-events-none absolute inset-0 opacity-[0.04]" />
            <p className="relative max-w-xl text-base leading-relaxed text-white/90">{t("bandCopy")}</p>
            <Button
              asChild
              size="lg"
              variant="secondary"
              className="relative h-auto whitespace-normal rounded-full px-7 py-3 text-start"
            >
              <a href={phone.whatsappUrl} target="_blank" rel="noopener noreferrer">
                <MessageCircle className="h-4 w-4 shrink-0" />
                {t("bandCta")}
              </a>
            </Button>
          </div>
        </section>
      </div>
    </MessagesScope>
  );
}
