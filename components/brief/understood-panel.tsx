"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Loader2, Pencil } from "lucide-react";

import { LIMITS, UNDERSTOOD_FIELDS, type Understanding, type UnderstoodField } from "@/lib/brief/brief";

export type AiState = "idle" | "loading" | "ready" | "off";

const FIELD_KEY: Record<UnderstoodField, "aiProblem" | "aiWhoWhere" | "aiSuccess"> = {
  problem: "aiProblem",
  who_where: "aiWhoWhere",
  success: "aiSuccess",
};

/**
 * "What we understood": the AI's plain-language restatement of the brief so
 * far, one line per field. Each line can be edited; an edited line is the
 * client's own wording and the AI no longer overwrites it. With the AI off
 * (no key, limit reached, an error) it shows a short static note instead.
 */
export function UnderstoodPanel({
  state,
  understanding,
  ask,
  onEdit,
}: {
  state: AiState;
  understanding: Understanding;
  ask: string;
  onEdit: (field: UnderstoodField, text: string) => void;
}) {
  const t = useTranslations("R.brief");
  const [editing, setEditing] = useState<UnderstoodField | null>(null);
  const [draft, setDraft] = useState("");
  const hasAny = UNDERSTOOD_FIELDS.some((f) => understanding[f].text);
  const offline = state === "off" && !hasAny;

  function save(field: UnderstoodField) {
    onEdit(field, draft.replace(/\s+/g, " ").trim().slice(0, LIMITS.understood));
    setEditing(null);
  }

  return (
    <aside aria-labelledby="brief-ai-title" className="g-card flex min-w-0 flex-col gap-4 self-start p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 id="brief-ai-title" className="text-base font-semibold text-navy">
          {t("aiTitle")}
        </h2>
        {state === "loading" && (
          <Loader2 className="h-4 w-4 animate-spin text-steel" aria-hidden />
        )}
      </div>

      <p aria-live="polite" className="sr-only">
        {state === "loading" ? t("aiLoading") : ""}
      </p>

      {offline ? (
        <p className="text-[0.9375rem] text-steel">{t("aiOffline")}</p>
      ) : !hasAny ? (
        <p className="text-[0.9375rem] text-steel">{state === "loading" ? t("aiLoading") : t("aiEmpty")}</p>
      ) : (
        <>
          <p className="text-sm text-steel">{t("aiIntro")}</p>
          <dl className="flex flex-col gap-4">
            {UNDERSTOOD_FIELDS.map((f) => {
              const line = understanding[f];
              const label = t(FIELD_KEY[f]);
              const inputId = `brief-ai-${f}`;
              return (
                <div key={f} className="flex flex-col gap-1">
                  <dt className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-navy">
                      {editing === f ? <label htmlFor={inputId}>{label}</label> : label}
                    </span>
                    {editing !== f && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(f);
                          setDraft(line.text);
                        }}
                        aria-label={t("aiEdit", { field: label })}
                        className="-me-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-steel transition-colors hover:bg-canvas hover:text-signal"
                      >
                        <Pencil className="h-4 w-4" aria-hidden />
                      </button>
                    )}
                  </dt>
                  <dd className="flex flex-col gap-2">
                    {editing === f ? (
                      <>
                        <textarea
                          id={inputId}
                          rows={3}
                          maxLength={LIMITS.understood}
                          value={draft}
                          autoFocus
                          onChange={(e) => setDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") setEditing(null);
                          }}
                          className="g-input resize-y text-[0.9375rem]"
                        />
                        <button type="button" onClick={() => save(f)} className="g-btn-secondary self-start">
                          <Check className="h-4 w-4" aria-hidden />
                          {t("aiSave")}
                        </button>
                      </>
                    ) : (
                      <>
                        <p className={line.text ? "text-[0.9375rem] text-navy" : "text-[0.9375rem] text-steel"}>
                          {line.text || t("aiPending")}
                        </p>
                        {line.own && line.text && <span className="g-pill self-start">{t("aiOwn")}</span>}
                      </>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
          {ask && (
            <div className="rounded-[10px] bg-tint p-3.5">
              <p className="text-sm font-semibold text-signal">{t("aiAsk")}</p>
              <p className="text-[0.9375rem] text-navy">{ask}</p>
            </div>
          )}
          <p className="text-xs text-steel">{t("aiNote")}</p>
        </>
      )}
    </aside>
  );
}
