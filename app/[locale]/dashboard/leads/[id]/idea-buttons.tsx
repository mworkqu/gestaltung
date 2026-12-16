"use client";

import { useState, useTransition } from "react";

import { ideaPaymentSwitch, leadIdeaAction } from "./actions";

const btn = "inline-flex min-h-11 items-center rounded-full px-5 text-sm font-semibold";
const primary = `${btn} bg-cobalt text-white hover:bg-cobalt-hover`;
const secondary = `${btn} border border-line bg-white text-heading hover:border-heading`;

export function IdeaButtons(p: {
  leadId: string;
  locale: string;
  url: string | null;
  previewUrl: string | null;
  canSend: boolean;
  canOff: boolean;
  canOn: boolean;
  canRegenerate: boolean;
  canMarkPaid: boolean;
  payRef: string | null;
  paymentOn: boolean;
}) {
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const flip = () =>
    start(async () => {
      const r = await ideaPaymentSwitch({ locale: p.locale, leadId: p.leadId, enabled: !p.paymentOn });
      setMsg(r.message ?? (r.ok ? "Done." : "Failed."));
    });
  const run = (action: "send" | "regenerate" | "off" | "on" | "paid", confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    start(async () => {
      const r = await leadIdeaAction({ leadId: p.leadId, locale: p.locale, action });
      setMsg(r.message ?? (r.ok ? "Done." : "Failed."));
    });
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {p.previewUrl && (
          <a href={p.previewUrl} target="_blank" rel="noopener noreferrer" className={secondary}>
            Open idea page
          </a>
        )}
        {p.url && (
          <button type="button" className={secondary} onClick={() => navigator.clipboard?.writeText(p.url!).then(() => setMsg("Client link copied."), () => setMsg(p.url))}>
            Copy client link
          </button>
        )}
        {p.canMarkPaid && (
          <button type="button" disabled={pending} className={primary} onClick={() => run("paid", `Did 10 QAR with reference ${p.payRef ?? ""} arrive in Fawran? The page will be built at once.`)}>
            Payment received
          </button>
        )}
        {p.canSend && (
          <button type="button" disabled={pending} className={primary} onClick={() => run("send")}>
            Send to client
          </button>
        )}
        {p.canRegenerate && (
          <button type="button" disabled={pending} className={secondary} onClick={() => run("regenerate", "Build this idea page again? The client stops seeing the current page until the new one is ready.")}>
            Regenerate
          </button>
        )}
        {p.canOff && (
          <button type="button" disabled={pending} className={secondary} onClick={() => run("off", "Turn off this idea page? The client link will show \"not found\".")}>
            Turn off
          </button>
        )}
        {p.canOn && (
          <button type="button" disabled={pending} className={secondary} onClick={() => run("on")}>
            Turn back on
          </button>
        )}
      </div>
      <label className="flex min-h-11 items-center gap-3 text-sm text-heading">
        <input type="checkbox" className="h-5 w-5" checked={p.paymentOn} disabled={pending} onChange={flip} />
        Charge 10 QAR for an immediate page (free pages wait 24 hours). Turn off for events: every page is built at once. Applies to all leads.
      </label>
      {msg && (
        <p role="status" className="text-sm text-heading">
          {msg}
        </p>
      )}
    </div>
  );
}
