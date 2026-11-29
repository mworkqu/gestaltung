import { getTranslations, setRequestLocale } from "next-intl/server";
import { MessageCircle } from "lucide-react";

import { MessagesScope } from "@/components/i18n/messages-scope";
import { ProjectRequestForm } from "@/components/project-request-form";
import { getContactPhone } from "@/lib/contact-phone-server";
import { pageMetadata } from "@/lib/seo";
import { turnstileEnabledForPages } from "@/lib/turnstile-server";
import { cn } from "@/lib/utils";

// "Order a project": the short link we send to anyone who writes to us on
// WhatsApp with an idea (gestaltung360.com/order), and the target of the home
// hero's second button. Static / ISR like every public page: nothing here reads
// cookies, headers or searchParams; the form is a client component.
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "ProjectRequest" });
  return pageMetadata({ locale, path: "/order", title: t("metaTitle"), description: t("metaDescription") });
}

export default async function OrderProjectPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations("ProjectRequest");
  const phone = await getContactPhone();
  // Cached public read (tag "store-settings"): the page stays static / ISR.
  const turnstileEnabled = await turnstileEnabledForPages();
  const isRtl = locale === "ar";
  const mono = (extra = "") => cn(isRtl ? "font-sans" : "font-mono uppercase tracking-[0.18em]", extra);
  const steps = [t("step1"), t("step2"), t("step3")];

  return (
    <MessagesScope scope="projectRequest">
      <div className="container space-y-6 py-6">
        <section className="animate-fade-up flex flex-col gap-5 px-1">
          <span className="inline-flex w-fit items-center gap-2 rounded-full bg-panel px-3 py-1.5 shadow-neu-sm">
            <span className="h-2 w-2 rounded-full bg-cobalt" />
            <span className={mono("text-[10px] text-mutedtext")}>{t("kicker")}</span>
          </span>
          <h1 className="text-[2.25rem] font-extrabold leading-[1.05] tracking-tight text-heading sm:text-5xl lg:text-[3rem]">
            {t("heading")}
          </h1>
          <p className="max-w-2xl text-base leading-relaxed text-body sm:text-lg">{t("intro")}</p>
        </section>

        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="neu animate-fade-up delay-1 flex min-w-0 flex-col gap-6 p-6 sm:p-10 lg:col-span-7">
            <span className={mono("flex items-center gap-1.5 text-[10px] font-semibold text-mutedtext")}>
              <span className="h-1.5 w-1.5 rounded-full bg-cobalt" />
              {t("formTag")}
            </span>
            <ProjectRequestForm turnstileEnabled={turnstileEnabled} />
          </div>

          <div className="neu animate-fade-up delay-2 flex min-w-0 flex-col gap-6 p-6 sm:p-8 lg:col-span-5">
            <h2 className={mono("text-[10px] text-cobalt")}>{t("stepsTitle")}</h2>
            <ol className="space-y-3">
              {steps.map((step, i) => (
                <li key={step} className="flex items-start gap-3 rounded-2xl bg-panel p-4 shadow-neu-sm">
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-surface text-sm font-bold text-cobalt shadow-neu-sm"
                    aria-hidden="true"
                  >
                    {i + 1}
                  </span>
                  <span className="pt-1 text-sm leading-relaxed text-body">{step}</span>
                </li>
              ))}
            </ol>

            <div className="mt-auto space-y-3">
              <h2 className={mono("text-[10px] text-cobalt")}>{t("reachTitle")}</h2>
              <div className="flex items-center gap-3 rounded-2xl bg-panel p-4 shadow-neu-sm">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface shadow-neu-sm">
                  <MessageCircle className="h-5 w-5 text-cobalt" strokeWidth={1.5} />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="text-[11px] text-mutedtext">{t("whatsappLine")}</span>
                  <a
                    href={phone.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    dir="ltr"
                    className="inline-flex min-h-11 items-center justify-start text-sm text-body transition-colors hover:text-cobalt"
                  >
                    {phone.display}
                  </a>
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </MessagesScope>
  );
}
