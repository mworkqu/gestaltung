"use client";

import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, Check } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { useContactPhone } from "@/components/contact-phone-provider";
import { whatsappLink } from "@/lib/contact-phone";
import { cn } from "@/lib/utils";

const NEXT = ["doneNext1", "doneNext2", "doneNext3"] as const;

/**
 * The brief was sent: what happens next, and an example concept page. When a
 * file did not upload, a WhatsApp button so the visitor can send it there.
 */
export function BriefDone({ heading, name, failed }: { heading: React.ReactNode; name: string; failed: number }) {
  const t = useTranslations("R.brief");
  const isRtl = useLocale() === "ar";
  const contact = useContactPhone();
  return (
    <div className="flex flex-col items-start gap-5" role="status">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-tint">
        <Check className="h-7 w-7 text-signal" strokeWidth={2.5} aria-hidden />
      </span>
      {heading}
      {failed > 0 && <p className="text-[0.9375rem] font-medium text-red-700">{t("doneFilesFailed", { count: failed })}</p>}
      <div className="flex w-full flex-col gap-3">
        <h2 className="g-h3">{t("doneNextTitle")}</h2>
        <ol className="flex flex-col gap-3">
          {NEXT.map((k, i) => (
            <li key={k} className="flex items-start gap-3">
              <span className="g-num" aria-hidden>
                {i + 1}
              </span>
              <span className="pt-1 text-[0.9375rem] text-navy">{t(k)}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className="flex flex-wrap gap-3">
        <Link href="/concept/example" className="g-btn-primary">
          {t("doneExample")}
          <ArrowRight className={cn("h-4 w-4", isRtl && "-scale-x-100")} aria-hidden />
        </Link>
        {failed > 0 && (
          <a
            href={whatsappLink(contact, t("whatsappText", { name }))}
            target="_blank"
            rel="noopener noreferrer"
            className="g-btn-secondary"
          >
            {t("doneWhatsapp")}
          </a>
        )}
      </div>
    </div>
  );
}
