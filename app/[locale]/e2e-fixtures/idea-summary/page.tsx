import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { MessagesScope } from "@/components/i18n/messages-scope";
import { FullReport } from "@/components/intake/full-report";
import { IdeaSummaryView } from "@/components/intake/idea-summary";
import { ReportPay } from "@/components/intake/report-pay";
import { ReportOffer } from "@/components/intake/report-offer";
import { SummaryGate } from "@/components/intake/summary-gate";
import { DEFAULT_CONTACT_PHONE } from "@/lib/contact-phone";
import { costLadder } from "@/lib/evaluation/ladder";
import type { ProjectReport } from "@/lib/evaluation/report-server";
import { DEFAULT_EVALUATION_SETTINGS } from "@/lib/evaluation/settings";
import { DEFAULT_QUOTE_RULE, type BreakdownComponent } from "@/lib/studio/request-summary";
import { e2eFixturesEnabled } from "@/lib/e2e-fixtures";
import { ideaSummary } from "@/lib/intake/summary";
import { clampSpec } from "@/lib/studio/schema";

// TEST-ONLY (lib/e2e-fixtures.ts): the idea summary, its contact gate and the
// report offer, rendered from a canned idea card by the SAME components as
// /[locale]/projects/[id]/summary and /report. ?view=gate | offer | pay |
// report, ?sell=1 (a product to be sold), ?big=1 (a larger build). ?view=pay
// adds the pay step (&guest=1, &waiting=1); ?view=report shows the paid report
// (&state=empty | parts | full) with canned store prices run through the real
// cost ladder. No Supabase. 404 elsewhere.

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

/** Canned store lines: the same numbers as the map's example (8 parts, 20 connections, a 120 g case). */
function report(state: string | undefined, circuitOnly: boolean): ProjectReport {
  const line = (id: string, en: string, ar: string, price: number | null, quantity = 1): BreakdownComponent => ({
    id,
    name: en,
    name_ar: ar,
    sku: price === null ? null : id,
    price_qar: price,
    quantity,
  });
  const parts =
    state === "empty"
      ? []
      : [
          line("uno", "Arduino Uno", "أردوينو أونو", 95),
          line("soil", "Soil moisture sensor", "حساس رطوبة التربة", 18.5),
          line("pump", "Water pump", "مضخة ماء", 22),
          line("relay", "Relay module", "وحدة مرحّل", 15),
          line("led", "LED", "ضوء LED", 2, 2),
          line("level", "Water level switch", "مفتاح مستوى الماء", null),
        ];
  const full = state === "full";
  const partsQar = parts.reduce((s, p) => s + (p.price_qar ?? 0) * p.quantity, 0);
  const grams = full ? 120 : 0;
  const ladder = costLadder({
    breakdown: {
      rule: DEFAULT_QUOTE_RULE,
      printed: [],
      printedGrams: grams,
      gramsQar: grams * DEFAULT_QUOTE_RULE.per_gram_qar,
      printQar: DEFAULT_QUOTE_RULE.base_qar + grams * DEFAULT_QUOTE_RULE.per_gram_qar,
      components: parts,
      partsQar,
      subtotalQar: partsQar,
      estimate: null,
    },
    caseMeasured: false,
    assembly: full ? { kind: "assembly", lines: [], total_qar: 180, days: 3, components: 8, connections: 20 } : null,
    engineerHourQar: DEFAULT_EVALUATION_SETTINGS.engineer_hour_qar,
    includeCase: !circuitOnly,
  });
  return { parts, ladder, circuitOnly, nets: full ? 12 : 0, hasCode: full };
}

export default async function IdeaSummaryFixturePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ view?: string; sell?: string; big?: string; state?: string; guest?: string; waiting?: string; circuit?: string }>;
}) {
  if (!e2eFixturesEnabled()) notFound();
  const { locale } = await params;
  const q = await searchParams;
  setRequestLocale(locale);

  const self = "/e2e-fixtures/idea-summary";
  const summary = ideaSummary(card(locale, q.big === "1"), { forSale: q.sell === "1", path: q.circuit === "1" ? "circuit" : "product" }, DEFAULT_EVALUATION_SETTINGS)!;

  if (q.view === "gate") {
    return (
      <MessagesScope scope="ideaSummary">
        <SummaryGate projectId="00000000-0000-4000-8000-000000000000" />
      </MessagesScope>
    );
  }
  if (q.view === "report") {
    return (
      <FullReport
        locale={locale}
        name={summary.name}
        size={summary.size}
        report={report(q.state, q.circuit === "1")}
        paidQar={summary.reportQar}
        creditDays={DEFAULT_EVALUATION_SETTINGS.order_credit_days}
        backHref={self}
        studioHref={self}
        phone={DEFAULT_CONTACT_PHONE}
      />
    );
  }
  if (q.view === "offer" || q.view === "pay") {
    const waiting = { id: "00000000-0000-4000-8000-000000000001", reference_code: "GT-TEST22", amount_qar: summary.reportQar, product: "report", status: "needs_review" };
    return (
      <ReportOffer
        locale={locale}
        name={summary.name}
        size={summary.size}
        priceQar={summary.reportQar}
        creditDays={DEFAULT_EVALUATION_SETTINGS.order_credit_days}
        backHref={self}
        phone={DEFAULT_CONTACT_PHONE}
        circuitOnly={q.circuit === "1"}
        engineerHourQar={DEFAULT_EVALUATION_SETTINGS.engineer_hour_qar}
        pay={
          q.view === "pay"
            ? (fallback) => (
                <MessagesScope scope="ideaSummary">
                  <ReportPay
                    projectId="00000000-0000-4000-8000-000000000000"
                    name={summary.name}
                    price={`QAR ${summary.reportQar}`}
                    signInHref={q.guest === "1" ? `/${locale}/sign-in` : null}
                    open={q.waiting === "1" ? waiting : null}
                  >
                    {fallback}
                  </ReportPay>
                </MessagesScope>
              )
            : undefined
        }
      />
    );
  }
  return <IdeaSummaryView locale={locale} summary={summary} reportHref={`${self}?view=offer`} editHref={self} />;
}
