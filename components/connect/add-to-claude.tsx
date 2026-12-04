import { getTranslations } from "next-intl/server";
import { ArrowUpRight, Plug } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { claudeInstallLink } from "@/lib/plugin/install-link";
import { SITE_URL } from "@/lib/seo";
import { cn } from "@/lib/utils";

// The one-click way in. Anthropic publishes a link that opens Claude's own
// "Add custom connector" dialog with our name and address already in it, so the
// visitor confirms rather than copying anything. A server component on purpose:
// it is one anchor, so it adds no JavaScript to a page and works on the static
// public pages.
//
// There is no equivalent for ChatGPT — OpenAI publishes none — so the second
// line always points at /connect, which carries the manual steps for every
// assistant. Never show a "one click" promise for ChatGPT.

const CONNECTOR_NAME = "Gestaltung360";

export async function AddToClaude({
  compact = false,
  className,
}: {
  /** Compact drops the explanatory paragraph: for a band on a busy page. */
  compact?: boolean;
  className?: string;
}) {
  const t = await getTranslations("Connect");
  const href = claudeInstallLink({ name: CONNECTOR_NAME, mcpUrl: `${SITE_URL}/api/mcp` });

  // Without a usable address there is nothing to offer but the manual steps.
  if (!href) {
    return (
      <div className={cn("tile", className)}>
        <p className="title-card">{t("addTitle")}</p>
        <p className="mt-1 text-sm leading-relaxed text-body">{t("addFallback")}</p>
        <Link href="/connect" className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-cobalt">
          {t("addManual")}
          <ArrowUpRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>
    );
  }

  return (
    <div className={cn("tile space-y-3", className)}>
      <div className="space-y-1">
        <p className="title-card">{t("addTitle")}</p>
        {!compact && <p className="text-sm leading-relaxed text-body">{t("addBody")}</p>}
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-2 rounded-full bg-cobalt px-5 text-sm font-semibold text-white shadow-neu-sm hover:opacity-90"
        >
          <Plug className="h-4 w-4" strokeWidth={1.75} aria-hidden />
          {t("addCta")}
        </a>
        <Link href="/connect" className="inline-flex items-center gap-1.5 text-sm font-semibold text-cobalt">
          {t("addOther")}
          <ArrowUpRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>

      {/* Claude shows its own confirmation and says the values came from a link.
          Saying so here means the dialog is expected rather than alarming. */}
      <p className="text-xs leading-relaxed text-mutedtext">{t("addConfirmNote")}</p>
    </div>
  );
}
