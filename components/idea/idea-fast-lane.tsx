"use client";

// "Need it now? 10 QAR" on the waiting screen (migration 0119). The client
// sends the money by Fawran with the page's reference and presses the button;
// the owner checks Fawran and presses "Payment received" on the lead, and the
// page is built at once. Nothing here handles money or bank details beyond
// showing our public Fawran alias.

import { useState, useTransition } from "react";

import { IDEA_COPY } from "./idea-copy";

export function IdeaFastLane({
  token,
  locale,
  alias,
  mobile,
  payRef,
  claimed: initiallyClaimed,
  action,
}: {
  token: string;
  locale: "en" | "ar";
  alias: string;
  mobile: string | null;
  payRef: string;
  claimed: boolean;
  action: (token: string) => Promise<boolean>;
}) {
  const c = IDEA_COPY[locale];
  const [claimed, setClaimed] = useState(initiallyClaimed);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();
  return (
    <section className="g-card flex flex-col gap-3 p-6" data-testid="idea-fast-lane">
      <h2 className="g-h3">{c.fastTitle}</h2>
      <p className="text-steel">{c.fastBody}</p>
      {claimed ? (
        <p role="status" className="font-medium text-navy">
          {c.fastClaimed}
        </p>
      ) : (
        <>
          <ol className="list-decimal flex flex-col gap-1 ps-5 text-navy">
            {c.fastSteps(alias, mobile, payRef).map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <p className="font-mono text-[1.125rem] font-semibold text-navy" dir="ltr">
            {payRef}
          </p>
          <div>
            <button
              type="button"
              className="g-btn-primary"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const ok = await action(token).catch(() => false);
                  setFailed(!ok);
                  setClaimed(ok);
                })
              }
            >
              {c.fastButton}
            </button>
          </div>
          {failed && <p role="alert" className="text-[0.875rem] text-red-700">{c.fastFailed}</p>}
        </>
      )}
    </section>
  );
}
