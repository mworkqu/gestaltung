"use client";

// Why an AI step is blocked, with the way out.
//   sign_in     sign in and come back to this step.
//   no_credits  2026-12-01: nothing is sold per drawing any more. The wiring
//               and the case design come with the project's paid report
//               (`reportHref`), so the way out is that page. The case design
//               also offers WhatsApp: until migration 0118 has run, a customer
//               who already paid is opened by hand.
// (The reason code is still "no_credits": it is what the database answers.)

import { MessageCircle } from "lucide-react";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { AuthReturnLink } from "@/components/auth/auth-return-link";
import { Warn } from "@/components/prototyping/ui";
import { useContactPhone } from "@/components/contact-phone-provider";
import { CREDIT_QAR } from "@/lib/credits/constants";

const linkCls = "inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-cobalt hover:text-cobalt-hover";

export function AccessNote({
  reason,
  step,
  projectName,
  reportHref,
}: {
  reason: string | null | undefined;
  step: "wiring" | "cad";
  /** Prefills the WhatsApp message with the project name. */
  projectName?: string | null;
  /** The project's report page; without it the note offers WhatsApp only. */
  reportHref?: string | null;
}) {
  const t = useTranslations("Credits");
  const phone = useContactPhone();
  if (reason === "sign_in")
    return (
      <Warn
        blocking={false}
        action={
          // W1: back to this very step after signing in, with the guest's work.
          <AuthReturnLink className="inline-flex min-h-11 items-center text-xs font-semibold text-cobalt hover:text-cobalt-hover">
            {t("signInCta")}
          </AuthReturnLink>
        }
      >
        {t(step === "wiring" ? "blockedSignInWiring" : "blockedSignInCad")}
      </Warn>
    );
  if (reason === "no_credits") {
    const name = projectName?.trim();
    const text = name ? t("buyWhatsappText", { name }) : t("buyWhatsappTextNoName");
    return (
      <Warn blocking={false}>
        <span className="block font-semibold">{t(step === "wiring" ? "blockedNoWiring" : "blockedNoCad")}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-4">
          {reportHref ? (
            <Link href={reportHref} className={linkCls} data-testid="access-note-report">
              {t("seeReportLink")}
            </Link>
          ) : null}
          {step === "cad" || !reportHref ? (
            <a href={`${phone.whatsappUrl}?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer" className={linkCls}>
              <MessageCircle className="h-3.5 w-3.5" aria-hidden />
              {t("buyCreditsCta")}
            </a>
          ) : null}
        </span>
      </Warn>
    );
  }
  return null;
}

/** "1 credit (QAR 20)" / "Included" next to an AI button. Nothing for a free (bom/admin) step. */
export function CostLabel({ cost, regens }: { cost: string | null | undefined; regens?: number }) {
  const t = useTranslations("Credits");
  if (!cost || cost === "none") return null;
  return (
    <span className="rounded-full bg-cobalt/10 px-2 py-0.5 text-[10.5px] font-semibold text-cobalt">
      {cost === "included" ? t("costIncluded", { n: regens ?? 0 }) : t("costCredit", { qar: CREDIT_QAR })}
    </span>
  );
}
