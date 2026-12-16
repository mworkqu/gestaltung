import { loadLeadIdea, ideaPageUrl } from "@/lib/idea/server";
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

export async function IdeaCard({ leadId, locale, supabase, dateFmt }: { leadId: string; locale: string; supabase: DbClient; dateFmt: Intl.DateTimeFormat }) {
  const r = await loadLeadIdea(supabase, leadId);
  if (r.state === "missing") {
    return (
      <p className="neu p-5 text-sm font-semibold text-heading" data-testid="lead-idea-missing">
        Idea pages: run migration 0118 first.
      </p>
    );
  }
  const row = r.row;
  const url = row ? ideaPageUrl(row.token, row.locale) : null;
  const when = (v: string | null) => (v ? dateFmt.format(new Date(v)) : null);
  const status = row ? (row.status === "ready" ? (row.visible ? "Concept page ready: the client can see it" : "Concept page ready: waiting for you to send it") : STATUS[row.status] ?? row.status) : "No idea page for this lead";
  const questions = (row?.questions as { en?: string }[] | null) ?? [];
  const answers = (row?.answers as string[] | null) ?? [];

  return (
    <section className="neu flex flex-col gap-4 p-5" data-testid="lead-idea">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold text-heading">Idea page</h2>
        <p className="text-sm font-semibold text-heading" data-testid="lead-idea-status">{status}</p>
        {row?.title_en && <p className="text-sm text-mutedtext">{row.title_en}</p>}
        {row?.error && <p className="text-sm text-red-700">{row.error}</p>}
      </div>
      {row && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
          {[
            ["Created", when(row.created_at)],
            ["Questions written", when(row.questions_at)],
            ["Answered", when(row.answered_at)],
            ["Page built", when(row.generated_at)],
            ["Emailed to client", when(row.sent_at)],
            ["Quote asked", when(row.quote_requested_at)],
          ]
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-mutedtext">{k}</dt>
                <dd className="text-heading">{v}</dd>
              </div>
            ))}
        </dl>
      )}
      {answers.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-semibold text-heading">The client&apos;s answers</summary>
          <ol className="mt-2 flex flex-col gap-2">
            {questions.map((q, i) => (
              <li key={i}>
                <span className="font-medium text-heading">{q.en}</span>
                <br />
                <span className="text-mutedtext">{answers[i] || "(no answer)"}</span>
              </li>
            ))}
          </ol>
        </details>
      )}
      <IdeaButtons
        leadId={leadId}
        locale={locale}
        url={url}
        previewUrl={row?.has_html ? `/api/idea-page/${row.token}?preview=1&lang=${row.locale}` : null}
        canSend={!!row && row.status === "ready" && !row.visible}
        canOff={!!row && row.status !== "off"}
        canOn={!!row && row.status === "off"}
        canRegenerate={!row || !["questions_pending", "generating"].includes(row.status)}
      />
    </section>
  );
}
