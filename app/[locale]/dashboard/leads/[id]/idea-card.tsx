import type { QuotePack } from "@/lib/idea/pack";
import { ideaPaymentOn, loadLeadIdea, ideaPageUrl } from "@/lib/idea/server";
import type { DbClient } from "@/lib/supabase/db";

import { IdeaButtons } from "./idea-buttons";

// The automatic idea page of one lead (migration 0118): where it is in its
// journey, the client link, and the owner's buttons. Staff-only, English.

const STATUS: Record<string, string> = {
  questions_pending: "Writing the client's questions",
  questions_ready: "Waiting for the client's answers",
  answers_in: "Answers in: concept page queued",
  generating: "Building the concept page",
  ready: "Concept page ready",
  failed: "Failed",
  off: "Turned off (link shows not found)",
  skipped: "Skipped (spam rule)",
};

type CardRow = NonNullable<
  Extract<Awaited<ReturnType<typeof loadLeadIdea>>, { state: "ok" }>["row"]
>;

function statusLine(row: CardRow | null): string {
  if (!row) return "No idea page for this lead";
  if (row.status !== "ready") return STATUS[row.status] ?? row.status;
  return row.visible
    ? "Concept page ready: the client can see it"
    : "Concept page ready: waiting for you to send it";
}

/** The dated steps of one idea page, only those that happened. */
function facts(
  row: CardRow,
  when: (v: string | null) => string | null,
): [string, string][] {
  const list: [string, string | null][] = [
    ["Created", when(row.created_at)],
    ["Questions written", when(row.questions_at)],
    ["Answered", when(row.answered_at)],
    [
      "Says they paid (Fawran)",
      row.pay_claimed_at
        ? `${when(row.pay_claimed_at)} · ref ${row.pay_ref}`
        : null,
    ],
    ["Payment received", when(row.paid_at)],
    ["Retry after", row.status === "answers_in" ? when(row.retry_at) : null],
    ["Page built", when(row.generated_at)],
    ["Emailed to client", when(row.sent_at)],
    ["Quote asked", when(row.quote_requested_at)],
  ];
  return list.filter((f): f is [string, string] => !!f[1]);
}

/** Which owner buttons apply to this page's state. */
function buttonState(row: CardRow | null) {
  return {
    previewUrl: row?.has_html
      ? `/api/idea-page/${row.token}?preview=1&lang=${row.locale}`
      : null,
    canSend: !!row && row.status === "ready" && !row.visible,
    canOff: !!row && row.status !== "off",
    canOn: !!row && row.status === "off",
    canRegenerate:
      !row || !["questions_pending", "generating"].includes(row.status),
    canMarkPaid:
      !!row &&
      !row.paid_at &&
      ["questions_ready", "answers_in"].includes(row.status),
    payRef: row?.pay_ref ?? null,
  };
}

export async function IdeaCard({
  leadId,
  locale,
  supabase,
  dateFmt,
}: {
  leadId: string;
  locale: string;
  supabase: DbClient;
  dateFmt: Intl.DateTimeFormat;
}) {
  const r = await loadLeadIdea(supabase, leadId);
  if (r.state === "missing") {
    return (
      <p
        className="neu p-5 text-sm font-semibold text-heading"
        data-testid="lead-idea-missing"
      >
        Idea pages: run migration 0118 first.
      </p>
    );
  }
  const row = r.row;
  const url = row ? ideaPageUrl(row.token, row.locale) : null;
  const when = (v: string | null) => (v ? dateFmt.format(new Date(v)) : null);
  const status = statusLine(row);
  const paymentOn = await ideaPaymentOn();
  const pack = (row?.pack as QuotePack | null) ?? null;
  const questions = (row?.questions as { en?: string }[] | null) ?? [];
  const answers = (row?.answers as string[] | null) ?? [];

  return (
    <section className="neu flex flex-col gap-4 p-5" data-testid="lead-idea">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold text-heading">Idea page</h2>
        <p
          className="text-sm font-semibold text-heading"
          data-testid="lead-idea-status"
        >
          {status}
        </p>
        {row?.title_en && (
          <p className="text-sm text-mutedtext">{row.title_en}</p>
        )}
        {row?.error && <p className="text-sm text-red-700">{row.error}</p>}
      </div>
      {row && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
          {facts(row, when).map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-mutedtext">{k}</dt>
              <dd className="text-heading">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {answers.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-semibold text-heading">
            The client&apos;s answers
          </summary>
          <ol className="mt-2 flex flex-col gap-2">
            {questions.map((q, i) => (
              <li key={i}>
                <span className="font-medium text-heading">{q.en}</span>
                <br />
                <span className="text-mutedtext">
                  {answers[i] || "(no answer)"}
                </span>
              </li>
            ))}
          </ol>
        </details>
      )}
      {pack && <PackView pack={pack} />}
      <IdeaButtons
        leadId={leadId}
        locale={locale}
        url={url}
        paymentOn={paymentOn}
        {...buttonState(row)}
      />
    </section>
  );
}

/** The internal quote pack (0119): for the owner only. */
function PackView({ pack }: { pack: QuotePack }) {
  return (
    <details className="text-sm" data-testid="lead-idea-pack" open>
      <summary className="cursor-pointer font-semibold text-heading">
        Quote pack (internal) · parts {pack.totals.parts_qar} QAR ·{" "}
        {pack.hours.total} h
      </summary>
      <div className="mt-2 flex flex-col gap-3">
        {pack.summary && <p className="text-heading">{pack.summary}</p>}
        {pack.store_parts.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-start">
              <thead>
                <tr className="text-mutedtext">
                  <th className="text-start font-medium">Store part</th>
                  <th className="text-end font-medium">Qty</th>
                  <th className="text-end font-medium">QAR</th>
                </tr>
              </thead>
              <tbody>
                {pack.store_parts.map((p) => (
                  <tr key={p.sku}>
                    <td className="text-heading">
                      {p.name}{" "}
                      <span className="text-mutedtext">
                        ({p.sku}
                        {p.stock !== "in_stock" ? `, ${p.stock}` : ""})
                      </span>
                    </td>
                    <td className="text-end">{p.qty}</td>
                    <td className="text-end">{p.line_qar}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pack.buy_elsewhere.length > 0 && (
          <p className="text-heading">
            Buy elsewhere:{" "}
            {pack.buy_elsewhere
              .map((b) => `${b.qty} × ${b.name} (~${b.est_unit_qar} QAR)`)
              .join("; ")}
          </p>
        )}
        {pack.made_parts.length > 0 && (
          <p className="text-heading">
            Made in house:{" "}
            {pack.made_parts
              .map(
                (m) =>
                  `${m.name} (${m.method}${m.est_grams ? `, ~${m.est_grams} g` : ""}${m.est_print_hours ? `, ~${m.est_print_hours} h print` : ""})`,
              )
              .join("; ")}
          </p>
        )}
        <p className="text-heading">
          Hours: design {pack.hours.design}, build {pack.hours.build}, assembly
          and test {pack.hours.assembly_test}, software {pack.hours.software}.
        </p>
        {pack.ask_on_whatsapp.length > 0 && (
          <p className="text-heading">
            Ask on WhatsApp: {pack.ask_on_whatsapp.join(" / ")}
          </p>
        )}
        {pack.risks.length > 0 && (
          <p className="text-mutedtext">Risks: {pack.risks.join("; ")}</p>
        )}
        {pack.quote_notes && (
          <p className="text-mutedtext">{pack.quote_notes}</p>
        )}
        {pack.unknown_skus.length > 0 && (
          <p className="text-mutedtext">
            Not found in the store: {pack.unknown_skus.join(", ")}
          </p>
        )}
      </div>
    </details>
  );
}
