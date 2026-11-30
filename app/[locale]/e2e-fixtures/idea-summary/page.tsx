import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { MessagesScope } from "@/components/i18n/messages-scope";
import { IdeaSummaryView } from "@/components/intake/idea-summary";
import { ReportOffer } from "@/components/intake/report-offer";
import { SummaryGate } from "@/components/intake/summary-gate";
import { DEFAULT_CONTACT_PHONE } from "@/lib/contact-phone";
import { DEFAULT_EVALUATION_SETTINGS } from "@/lib/evaluation/settings";
import { e2eFixturesEnabled } from "@/lib/e2e-fixtures";
import { ideaSummary } from "@/lib/intake/summary";
import { clampSpec } from "@/lib/studio/schema";

// TEST-ONLY (lib/e2e-fixtures.ts): the idea summary, its contact gate and the
// report offer, rendered from a canned idea card by the SAME components as
// /[locale]/projects/[id]/summary and /report. ?view=gate | offer, ?sell=1
// (a product to be sold), ?big=1 (a larger build). No Supabase. 404 elsewhere.

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

function card(locale: string, big: boolean) {
  const ar = locale === "ar";
  return clampSpec({
    name: ar ? "ساقي النبتة" : "Plant minder",
    oneLine: ar ? "يسقي النبتة عندما تجف التربة" : "Waters a plant when the soil is dry",
    use: "desk",
    power: "usb",
    environment: "indoor",
    features: ar
      ? ["يسقي النبتة تلقائياً", "يضيء عندما يفرغ خزان الماء"]
      : ["Waters the plant by itself", "Lights up when the water tank is empty"],
    inputs: [],
    outputs: ["led"],
    sizeHint: "palm",
    style: "rounded",
    quantity: 1,
    understanding: {
      goal: ar ? "إبقاء نبتة واحدة مروية دون تدخل" : "Keep one plant watered without anyone remembering",
      howItWorks: ar
        ? "حساس يقرأ رطوبة التربة، ومضخة صغيرة تعمل عندما تجف، وضوء ينبه عند فراغ الخزان."
        : "A sensor reads the soil. A small pump runs when it is dry. A light warns when the tank is empty.",
      controller: "Arduino Uno",
      sensors: [{ name: "Soil moisture sensor", count: big ? 5 : 1 }],
      actuators: [{ name: "Water pump", count: 1, kind: "pump" }],
      outputs: [{ name: "LED", count: 1 }],
    },
  });
}

export default async function IdeaSummaryFixturePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ view?: string; sell?: string; big?: string }>;
}) {
  if (!e2eFixturesEnabled()) notFound();
  const { locale } = await params;
  const q = await searchParams;
  setRequestLocale(locale);

  const self = "/e2e-fixtures/idea-summary";
  const summary = ideaSummary(card(locale, q.big === "1"), { forSale: q.sell === "1", path: "product" }, DEFAULT_EVALUATION_SETTINGS)!;

  if (q.view === "gate") {
    return (
      <MessagesScope scope="ideaSummary">
        <SummaryGate projectId="00000000-0000-4000-8000-000000000000" />
      </MessagesScope>
    );
  }
  if (q.view === "offer") {
    return (
      <ReportOffer
        locale={locale}
        name={summary.name}
        size={summary.size}
        priceQar={summary.reportQar}
        creditDays={DEFAULT_EVALUATION_SETTINGS.order_credit_days}
        backHref={self}
        phone={DEFAULT_CONTACT_PHONE}
      />
    );
  }
  return <IdeaSummaryView locale={locale} summary={summary} reportHref={`${self}?view=offer`} editHref={self} />;
}
