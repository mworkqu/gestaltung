"use client";

// The one calm state shown when the server refuses an AI step because the
// self-service allowance is used up (402 no_credits / no_tokens). Owner, Dec
// 2026: no balances, no prices, no buy button. A short line that our engineer
// continues from here and ONE action: a WhatsApp message to the team,
// prefilled with the project name. The spend/limit logic itself is unchanged
// (lib/credits, lib/studio/server/tokens); only what the customer sees is.

import { MessageCircle } from "lucide-react";
import { useTranslations } from "next-intl";

import { useContactPhone } from "@/components/contact-phone-provider";

export function DesignLimitNote({ projectName }: { projectName?: string | null }) {
  const t = useTranslations("R.limit");
  const phone = useContactPhone();
  const name = projectName?.trim();
  const text = name ? t("whatsapp", { name }) : t("whatsappNoName");
  return (
    <div role="status" className="g-card space-y-3 p-4" data-testid="design-limit-note">
      <p className="text-sm leading-relaxed text-navy">
        <span className="block font-semibold">{t("title")}</span>
        <span className="block text-steel">{t("text")}</span>
      </p>
      <a
        href={`${phone.whatsappUrl}?text=${encodeURIComponent(text)}`}
        target="_blank"
        rel="noopener noreferrer"
        className="g-btn-secondary"
        data-testid="design-limit-contact"
      >
        <MessageCircle className="h-4 w-4" aria-hidden />
        {t("contact")}
      </a>
    </div>
  );
}
