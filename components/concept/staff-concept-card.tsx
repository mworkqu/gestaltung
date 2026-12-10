"use client";

// Dashboard → lead → "Concept" (migration 0117): every concept field in
// English and Arabic as simple inputs and one-item-per-line textareas
// (lib/concept/lines.ts), Save draft / Publish, copy the client link, and the
// client's answers once they arrive. The save action is passed in.

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";

import type { SaveConceptResult } from "@/app/[locale]/dashboard/leads/[id]/actions";
import type { ConceptForm, ConceptFormField } from "@/lib/concept/form";
import { cn } from "@/lib/utils";

export type SaveConceptAction = (input: { leadId: string; locale: string; form: ConceptForm; publish: boolean }) => Promise<SaveConceptResult>;

const inputCls =
  "neu-inset w-full rounded-xl px-3 py-2.5 text-sm text-heading outline-none focus-visible:ring-2 focus-visible:ring-azure aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-[#b91c1c]";

export function CopyLinkButton({ url, label, done }: { url: string; label: string; done: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 2000);
        } catch {
          window.prompt(label, url);
        }
      }}
      className="inline-flex min-h-11 items-center rounded-full border border-borderstrong px-4 text-sm font-semibold text-body hover:border-azure/40 hover:text-azure"
    >
      {copied ? done : label}
    </button>
  );
}

type FieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  invalid: boolean;
  rows?: number;
  dir?: "ltr" | "rtl";
  hint?: string;
};

function ConceptField({ id, label, value, onChange, invalid, rows, dir, hint }: FieldProps) {
  const common = {
    id,
    value,
    onChange,
    dir,
    "aria-invalid": invalid,
    "aria-describedby": hint ? `${id}-hint` : undefined,
    className: inputCls,
  };
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium text-heading">
        {label}
      </label>
      {rows ? <textarea rows={rows} {...common} /> : <input {...common} />}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-faint">
          {hint}
        </p>
      )}
    </div>
  );
}

/** Draft: Publish + Save draft. Published: Save (stays published) + Back to draft. */
function SaveButtons({
  pending,
  onSave,
  labels,
}: {
  pending: boolean;
  onSave: (publish: boolean) => void;
  labels: { primary: string; secondary: string };
}) {
  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() => onSave(true)}
        className="inline-flex min-h-11 items-center rounded-full bg-cobalt px-5 text-sm font-semibold text-white hover:bg-cobalt-hover disabled:opacity-60"
      >
        {labels.primary}
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() => onSave(false)}
        className="inline-flex min-h-11 items-center rounded-full border border-borderstrong px-4 text-sm font-semibold text-body hover:border-azure/40 disabled:opacity-60"
      >
        {labels.secondary}
      </button>
    </>
  );
}

function AnswersList({ answers }: { answers: { questions: string[]; answers: string[]; answeredOn: string } | null }) {
  const t = useTranslations("LeadConcept");
  return (
    <div className="space-y-2 border-t border-border pt-4" data-testid="lead-concept-answers">
      <h3 className="text-sm font-bold text-heading">{t("answersTitle")}</h3>
      {answers ? (
        <>
          <p className="text-xs text-faint">{t("answeredOn", { date: answers.answeredOn })}</p>
          <ol className="space-y-2 text-sm">
            {answers.questions.map((q, i) => (
              <li key={i}>
                <p className="font-semibold text-heading">
                  {i + 1}. {q}
                </p>
                <p className="whitespace-pre-line text-body">{answers.answers[i]?.trim() || t("noAnswer")}</p>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p className="text-sm text-mutedtext">{t("noAnswers")}</p>
      )}
    </div>
  );
}

export function StaffConceptCard({
  leadId,
  locale,
  initialForm,
  initialStatus,
  token,
  linkBase,
  answers,
  action,
}: {
  leadId: string;
  locale: string;
  initialForm: ConceptForm;
  initialStatus: "draft" | "published" | null;
  token: string | null;
  /** "https://gestaltung360.com/ar/concept/" (the lead's language). */
  linkBase: string;
  answers: { questions: string[]; answers: string[]; answeredOn: string } | null;
  action: SaveConceptAction;
}) {
  const t = useTranslations("LeadConcept");
  const [form, setForm] = useState<ConceptForm>(initialForm);
  const [status, setStatus] = useState(initialStatus);
  const [tok, setTok] = useState(token);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<SaveConceptResult | null>(null);

  const bad = new Set<ConceptFormField>(result && !result.ok && result.error !== "not_ready" ? (result.bad ?? []) : []);
  const set = (k: ConceptFormField) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    if (result) setResult(null);
  };

  function save(publish: boolean) {
    start(async () => {
      try {
        const r = await action({ leadId, locale, form, publish });
        setResult(r);
        if (r.ok) {
          setStatus(r.status);
          setTok(r.token);
        }
      } catch {
        setResult({ ok: false, error: "failed" });
      }
    });
  }

  const field = (k: ConceptFormField, opts: Omit<FieldProps, "id" | "value" | "onChange" | "invalid" | "label"> & { label?: string } = {}) => (
    <ConceptField id={`concept-${k}`} value={form[k]} onChange={set(k)} invalid={bad.has(k)} label={opts.label ?? t(k)} {...opts} />
  );

  const link = tok && status === "published" ? `${linkBase}${tok}` : null;
  const err = result && !result.ok ? result : null;

  return (
    <section className="neu space-y-5 p-5 sm:p-6" data-testid="lead-concept">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="title-section">{t("conceptTitle")}</h2>
          <p className="text-sm text-mutedtext">{t("conceptIntro")}</p>
        </div>
        {status && (
          <span
            className={cn(
              "rounded-full px-3 py-1 text-xs font-semibold",
              status === "published" ? "bg-buy/10 text-buy" : "bg-panel text-mutedtext",
            )}
          >
            {t(`status_${status}`)}
          </span>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {field("titleEn", { dir: "ltr" })}
        {field("titleAr", { dir: "rtl" })}
        {field("problemEn", { dir: "ltr", rows: 2 })}
        {field("problemAr", { dir: "rtl", rows: 2 })}
        {field("whoEn", { dir: "ltr", rows: 2 })}
        {field("whoAr", { dir: "rtl", rows: 2 })}
        {field("successEn", { dir: "ltr", rows: 2 })}
        {field("successAr", { dir: "rtl", rows: 2 })}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {field("deliverables", { rows: 6, hint: t("biHint") })}
        {field("plan", { rows: 6, hint: t("planHint") })}
        {field("questions", { rows: 6, hint: t("biHint") })}
        {field("flow", { rows: 6, hint: t("flowHint") })}
      </div>

      {field("blocks", { rows: 7, hint: t("blocksHint") })}

      <div className="grid gap-4 lg:grid-cols-3">
        {field("partsBody", { rows: 6, hint: t("partsHint") })}
        {field("partsElectronics", { rows: 6, hint: t("partsHint") })}
        {field("partsSoftware", { rows: 6, hint: t("partsHint") })}
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-heading">{t("dims")}</legend>
        <div className="grid max-w-md grid-cols-3 gap-3">
          {field("lengthCm", { dir: "ltr", label: t("length") })}
          {field("widthCm", { dir: "ltr", label: t("width") })}
          {field("heightCm", { dir: "ltr", label: t("height") })}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="concept-model" className="text-sm font-medium text-heading">
            {t("model")}
          </label>
          <select id="concept-model" value={form.model} onChange={set("model")} className={inputCls}>
            <option value="">{t("modelNone")}</option>
            <option value="robot">{t("modelRobot")}</option>
          </select>
        </div>
        {field("imageUrl", { dir: "ltr" })}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SaveButtons
          pending={pending}
          onSave={save}
          labels={{ primary: pending ? t("saving") : t(status === "published" ? "save" : "publish"), secondary: t(status === "published" ? "unpublish" : "saveDraft") }}
        />
        {link && <CopyLinkButton url={link} label={t("copyLink")} done={t("copied")} />}
      </div>

      <div role="status" className="text-sm" data-testid="lead-concept-status">
        {result?.ok && <p className="font-semibold text-buy">{result.status === "published" ? t("publishedOk") : t("saved")}</p>}
        {err && err.error === "not_ready" && (
          <div className="font-semibold text-[#b91c1c]">
            <p>{t("notReady")}</p>
            <ul className="ms-5 list-disc font-normal">
              {err.problems.map((p) => (
                <li key={p}>{t(`problem_${p}`)}</li>
              ))}
            </ul>
          </div>
        )}
        {err && err.error !== "not_ready" && <p className="font-semibold text-[#b91c1c]">{t(`err_${err.error}`)}</p>}
      </div>

      {link && (
        <p className="break-all text-xs text-faint">
          {t("linkLabel")}: <span dir="ltr">{link}</span>
        </p>
      )}

      <AnswersList answers={answers} />
    </section>
  );
}
