"use client";

// Why an AI step is blocked, with the way out. Signed out: sign in (W1 return
// path). Allowance used up (402 no_credits): the calm DesignLimitNote, our
// engineer continues from here (owner, Dec 2026: no balances, prices or buy
// buttons on customer screens). The limit itself is enforced on the server.

import { useTranslations } from "next-intl";

import { AuthReturnLink } from "@/components/auth/auth-return-link";
import { DesignLimitNote } from "@/components/design-limit-note";
import { Warn } from "@/components/prototyping/ui";

export function AccessNote({
  reason,
  step,
  projectName,
}: {
  reason: string | null | undefined;
  step: "wiring" | "cad";
  /** Prefills the WhatsApp message to the team. */
  projectName?: string | null;
}) {
  const t = useTranslations("Credits");
  const tl = useTranslations("R.limit");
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
        {step === "wiring" ? tl("signInWiring") : t("blockedSignInCad")}
      </Warn>
    );
  if (reason === "no_credits") return <DesignLimitNote projectName={projectName} />;
  return null;
}
