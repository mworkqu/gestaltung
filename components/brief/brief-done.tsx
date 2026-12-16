"use client";

import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, Check } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { useContactPhone } from "@/components/contact-phone-provider";
import { whatsappLink } from "@/lib/contact-phone";
import { cn } from "@/lib/utils";

const NEXT = ["doneNext1", "doneNext2", "doneNext3"] as const;

// The project page box (0118). Kept here, not in messages, like the idea page's own copy (components/idea/idea-copy.ts).
const IDEA_DONE = {
  en: {
    title: "Your project page is ready for you",
    body: "Answer a few short questions there, and we prepare your concept page with a 3D model. If you gave us your email, the link is there too.",
    button: "Open my project page",
  },
  ar: {
    title: "صفحة مشروعك جاهزة",
    body: "أجب هناك عن بعض الأسئلة القصيرة، ونجهّز لك صفحة المفهوم مع نموذج ثلاثي الأبعاد. إذا أعطيتنا بريدك الإلكتروني فستجد الرابط هناك أيضاً.",
    button: "افتح صفحة مشروعي",
  },
} as const;

/**
 * The brief was sent: what happens next, and the client's own project page
 * (/idea/<token>, migration 0118: their questions, then their concept page),
 * or the example concept page when no link could be made. When a file did not
 * upload, a WhatsApp button so the visitor can send it there.
 */
export function BriefDone({
  heading,
  name,
  failed,
  ideaToken = null,
}: {
  heading: React.ReactNode;
  name: string;
  failed: number;
  ideaToken?: string | null;
}) {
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
      {ideaToken && (
        <div className="g-card flex w-full flex-col gap-3 p-5" data-testid="brief-idea-link">
          <p className="font-semibold text-navy">{isRtl ? IDEA_DONE.ar.title : IDEA_DONE.en.title}</p>
          <p className="text-[0.9375rem] text-steel">{isRtl ? IDEA_DONE.ar.body : IDEA_DONE.en.body}</p>
          <div>
            <Link href={`/idea/${ideaToken}`} className="g-btn-primary">
              {isRtl ? IDEA_DONE.ar.button : IDEA_DONE.en.button}
              <ArrowRight className={cn("h-4 w-4", isRtl && "-scale-x-100")} aria-hidden />
            </Link>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <Link href="/concept/example" className={ideaToken ? "g-btn-secondary" : "g-btn-primary"}>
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
