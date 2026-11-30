"use client";

// The pay step on the report offer page. One button opens a Fawran payment
// (POST /api/billing/report — the server sets the amount), then the shared
// Fawran box takes the screenshot; once the payment is approved the page
// reloads as the report. `children` is the "paying is not set up" fallback
// (WhatsApp), shown when the server says the payment step is not there yet
// (before migration 0117, or without the service key).
//
// A second way to pay (card) slots in here as another button that ends in the
// same approved payment row; nothing else on the page knows the method.

import { useState } from "react";
import { useTranslations } from "next-intl";

import { FawranCheckout, type OpenPayment } from "@/components/payments/fawran-checkout";

type State = { kind: "idle" } | { kind: "busy" } | { kind: "open"; payment: OpenPayment } | { kind: "not_ready" } | { kind: "problem"; text: string };

export function ReportPay({
  projectId,
  name,
  price,
  signInHref,
  open,
  children,
}: {
  projectId: string;
  name: string;
  /** Already formatted, e.g. "QAR 25". */
  price: string;
  /** Set for a guest: paying needs an account. */
  signInHref: string | null;
  /** A payment already started for this report (its screenshot not yet confirmed). */
  open: (OpenPayment & { status: string }) | null;
  children: React.ReactNode;
}) {
  const t = useTranslations("IdeaSummary");
  const [state, setState] = useState<State>(open && open.status === "awaiting_proof" ? { kind: "open", payment: open } : { kind: "idle" });

  if (signInHref) {
    return (
      <div className="mt-6 space-y-3" data-testid="report-pay-sign-in">
        {/* signInHref already carries the locale, so a plain link (not the locale-aware one). */}
        <a href={signInHref} className={CTA}>
          {t("paySignIn")}
        </a>
        <p className="max-w-xl text-sm leading-relaxed text-white/80">{t("paySignInNote")}</p>
      </div>
    );
  }

  // The screenshot is in and waits for a person.
  if (open && open.status !== "awaiting_proof" && state.kind === "idle") {
    return (
      <p className="mt-6 max-w-xl text-sm leading-relaxed text-white/80" data-testid="report-pay-waiting">
        {t("payWaiting")}
      </p>
    );
  }

  async function start() {
    setState({ kind: "busy" });
    try {
      const res = await fetch("/api/billing/report", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId }) });
      const body = (await res.json().catch(() => ({}))) as { payment?: OpenPayment; error?: string };
      if (res.ok && body.payment) setState({ kind: "open", payment: body.payment });
      else if (body.error === "not_configured") setState({ kind: "not_ready" });
      else setState({ kind: "problem", text: body.error === "already_paid" ? t("payAlreadyPaid") : t("payFailed") });
    } catch {
      setState({ kind: "problem", text: t("payFailed") });
    }
  }

  if (state.kind === "not_ready") return <>{children}</>;

  if (state.kind === "open") {
    return (
      <div className="mt-6 text-start text-heading" data-testid="report-pay-open">
        <FawranCheckout
          payment={state.payment}
          productLabel={t("payLabel", { name })}
          onClose={() => setState({ kind: "idle" })}
          copy={{ step3: t("payStep3"), approved: t("payApproved"), notConfigured: t("offerNotReady") }}
        >
          <p className="text-xs text-mutedtext">{t("payAfter")}</p>
        </FawranCheckout>
      </div>
    );
  }

  return (
    <div className="mt-6 space-y-3">
      <button type="button" onClick={() => void start()} disabled={state.kind === "busy"} className={CTA} data-testid="report-pay">
        {state.kind === "busy" ? t("payBusy") : t("payCta", { price })}
      </button>
      {state.kind === "problem" ? (
        <p role="alert" className="text-sm text-white" data-testid="report-pay-problem">
          {state.text}
        </p>
      ) : null}
    </div>
  );
}

const CTA =
  "inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-cobalt px-6 py-3 text-sm font-semibold text-white transition hover:bg-cobalt-hover active:scale-[0.98] disabled:opacity-60";
