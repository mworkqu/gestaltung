"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, ArrowRight, Loader2 } from "lucide-react";

import { PhoneInput } from "@/components/phone-input";
import { Turnstile, turnstileActive } from "@/components/turnstile";
import { track } from "@/lib/analytics";
import {
  EMPTY_ANSWERS,
  EMPTY_UNDERSTANDING,
  LIMITS,
  PLACES,
  PURPOSES,
  STAGES,
  TIMINGS,
  UNDERSTOOD_FIELDS,
  USERS,
  cleanAnswers,
  cleanUnderstanding,
  type BriefAnswers,
  type Understanding,
  type UnderstoodField,
} from "@/lib/brief/brief";
import { QUOTE_BUCKET } from "@/lib/design/constants";
import type { ProjectFile } from "@/lib/leads/project-files";
import { isValidPhone } from "@/lib/phone";
import { safeFileName } from "@/lib/storage/paths";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

import { BriefDone } from "./brief-done";
import { BriefFiles, type PickedFile } from "./brief-files";
import { BriefStepList } from "./brief-step-list";
import { UnderstoodPanel, type AiState } from "./understood-panel";

// "Start a project" (/projects/new): the problem-first project brief. Seven
// short steps, one question per screen; the client never designs anything.
// Answers live in state and in sessionStorage (a reload keeps them; files and
// the phone number are not stored). "What we understood" asks
// /api/brief-understand for a plain restatement after Next and after a pause
// in typing; the brief works fully without it. On send: files go straight from
// the browser to the private quote-uploads bucket (a failed file never blocks
// the brief), then the brief is posted to /api/store-lead as "project_brief".

const STEPS = ["stepProblem", "stepUsers", "stepSuccess", "stepStage", "stepRefs", "stepTiming", "stepContact"] as const;
const LAST = STEPS.length - 1;
const STORE_KEY = "g360.brief.v1";
/** Free-text steps: the summary refreshes after a pause in typing. */
const TEXT_STEPS = new Set([0, 2]);
const PAUSE_MS = 1500;

type Contact = { name: string; email: string };
type Saved = { answers: BriefAnswers; step: number; reached: number; contact: Contact; understanding: Understanding };

function readSaved(): Saved | null {
  try {
    const raw = window.sessionStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as Partial<Saved>;
    const step = Math.min(Math.max(Number(o.step) || 0, 0), LAST);
    const reached = Math.min(Math.max(Number(o.reached) || 0, step), LAST);
    const c = (o.contact ?? {}) as Partial<Contact>;
    return {
      answers: cleanAnswers(o.answers),
      step,
      reached,
      contact: { name: String(c.name ?? "").slice(0, 120), email: String(c.email ?? "").slice(0, 160) },
      understanding: cleanUnderstanding(o.understanding),
    };
  } catch {
    return null;
  }
}

function writeSaved(s: Saved | null) {
  try {
    if (s) window.sessionStorage.setItem(STORE_KEY, JSON.stringify(s));
    else window.sessionStorage.removeItem(STORE_KEY);
  } catch {
    // Private mode or storage full: the brief still works, it just is not kept.
  }
}

function nextLabel(busy: "idle" | "uploading" | "sending", step: number) {
  if (busy !== "idle") return busy;
  return step === LAST ? "send" : "next";
}

/** The part of the brief the summary is about (no contact, files, budget or timing). */
function aiAnswers(a: BriefAnswers) {
  const { problem, why, users, places, success, tried, must, stage, purposes } = a;
  return { problem, why, users, places, success, tried, must, stage, purposes };
}

export function BriefWizard({ turnstileEnabled = false }: { turnstileEnabled?: boolean }) {
  const t = useTranslations("R.brief");
  const tCheck = useTranslations("Turnstile");
  const locale = useLocale();
  const isRtl = locale === "ar";

  const [answers, setAnswers] = useState<BriefAnswers>(EMPTY_ANSWERS);
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [contact, setContact] = useState<Contact>({ name: "", email: "" });
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [understanding, setUnderstanding] = useState<Understanding>(EMPTY_UNDERSTANDING);
  const [ask, setAsk] = useState("");
  const [ai, setAi] = useState<AiState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"idle" | "uploading" | "sending">("idle");
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);
  const [done, setDone] = useState<{ name: string; failed: number; ideaToken: string | null } | null>(null);
  const [restored, setRestored] = useState(false);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const contactRef = useRef<HTMLDivElement>(null);
  /** Set by a step change the visitor made (not by the restore on load). */
  const wantFocus = useRef(false);

  // Restore after mount (never during render: the server has no sessionStorage).
  useEffect(() => {
    const saved = readSaved();
    if (saved) {
      setAnswers(saved.answers);
      setStep(saved.step);
      setReached(saved.reached);
      setContact(saved.contact);
      setUnderstanding(saved.understanding);
    }
    setRestored(true);
  }, []);

  useEffect(() => {
    if (!restored || done) return;
    writeSaved({ answers, step, reached, contact, understanding });
  }, [restored, done, answers, step, reached, contact, understanding]);

  // A new step (or the confirmation) moves focus to its heading.
  useEffect(() => {
    if (!wantFocus.current) return;
    wantFocus.current = false;
    headingRef.current?.focus();
  }, [step, done]);

  // ── "What we understood" ────────────────────────────────────────────────
  const answersRef = useRef(answers);
  const understandingRef = useRef(understanding);
  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);
  useEffect(() => {
    understandingRef.current = understanding;
  }, [understanding]);
  const lastSent = useRef("");
  const seq = useRef(0);
  const aiOff = useRef(false);
  const pause = useRef<ReturnType<typeof setTimeout> | null>(null);

  const understand = useCallback(async () => {
    if (pause.current) clearTimeout(pause.current);
    pause.current = null;
    const a = answersRef.current;
    if (aiOff.current || !a.problem.trim()) return;
    const u = understandingRef.current;
    const own: Partial<Record<UnderstoodField, string>> = {};
    for (const f of UNDERSTOOD_FIELDS) if (u[f].own && u[f].text) own[f] = u[f].text;
    const body = JSON.stringify({ locale, answers: aiAnswers(a), own });
    if (body === lastSent.current) return;
    lastSent.current = body;
    const mine = ++seq.current;
    setAi("loading");
    try {
      const res = await fetch("/api/brief-understand", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      const data = (await res.json().catch(() => null)) as
        | { available?: boolean; understanding?: (Record<UnderstoodField, string> & { ask?: string }) | null }
        | null;
      if (mine !== seq.current) return;
      if (!res.ok || !data?.available) {
        aiOff.current = true;
        setAi("off");
        return;
      }
      const got = data.understanding;
      if (got) {
        setUnderstanding((cur) => {
          const next = { ...cur };
          for (const f of UNDERSTOOD_FIELDS) {
            // A line the client edited is theirs: the AI never overwrites it.
            if (!cur[f].own && typeof got[f] === "string" && got[f]) next[f] = { text: got[f], own: false };
          }
          return next;
        });
        setAsk(typeof got.ask === "string" ? got.ask : "");
      }
      setAi("ready");
    } catch {
      if (mine !== seq.current) return;
      aiOff.current = true;
      setAi("off");
    }
  }, [locale]);

  useEffect(
    () => () => {
      if (pause.current) clearTimeout(pause.current);
    },
    [],
  );

  function set<K extends keyof BriefAnswers>(key: K, value: BriefAnswers[K]) {
    setAnswers((cur) => ({ ...cur, [key]: value }));
    if (error) setError(null);
    if (TEXT_STEPS.has(step)) {
      if (pause.current) clearTimeout(pause.current);
      pause.current = setTimeout(() => void understand(), PAUSE_MS);
    }
  }

  function toggle(key: "users" | "places" | "purposes", id: string) {
    const cur = answers[key];
    set(key, cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  }

  function editUnderstanding(field: UnderstoodField, text: string) {
    setUnderstanding((cur) => ({ ...cur, [field]: { text, own: Boolean(text) } }));
  }

  // ── Navigation ──────────────────────────────────────────────────────────
  function go(to: number) {
    wantFocus.current = true;
    if (to > 0 && !answers.problem.trim()) {
      setStep(0);
      setError(t("errorProblem"));
      return;
    }
    setError(null);
    setStep(to);
    setReached((r) => Math.max(r, to));
    void understand();
  }

  function phoneValue(): string {
    return contactRef.current?.querySelector<HTMLInputElement>('input[name="phone"]')?.value.trim() ?? "";
  }

  async function uploadAll(): Promise<{ sent: ProjectFile[]; failed: number }> {
    const sent: ProjectFile[] = [];
    let failed = 0;
    if (!files.length) return { sent, failed };
    let supabase: ReturnType<typeof createClient> | null = null;
    try {
      supabase = createClient();
    } catch {
      return { sent, failed: files.length };
    }
    for (const { file } of files) {
      const path = `${crypto.randomUUID()}/${safeFileName(file.name)}`;
      try {
        const { error: upErr } = await supabase.storage.from(QUOTE_BUCKET).upload(path, file, { upsert: false });
        if (upErr) failed += 1;
        else sent.push({ path, name: file.name, size: file.size });
      } catch {
        failed += 1;
      }
    }
    return { sent, failed };
  }

  async function send() {
    const name = contact.name.trim();
    const phone = phoneValue();
    if (!answers.problem.trim()) {
      wantFocus.current = true;
      setStep(0);
      setError(t("errorProblem"));
      return;
    }
    if (!name) {
      setError(t("errorName"));
      return;
    }
    if (!isValidPhone(phone)) {
      setError(t("errorPhone"));
      return;
    }
    if (turnstileActive(turnstileEnabled) && !captcha) {
      setError(tCheck("required"));
      return;
    }
    setError(null);
    try {
      setBusy(files.length ? "uploading" : "sending");
      const { sent, failed } = await uploadAll();
      setBusy("sending");
      const res = await fetch("/api/store-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "project_brief",
          name,
          phone,
          email: contact.email.trim(),
          brief: answers,
          understanding,
          files: sent,
          locale,
          ...(captcha ? { turnstileToken: captcha } : {}),
        }),
      });
      if (res.status === 403) {
        setError(tCheck("captchaFailed"));
        return;
      }
      if (!res.ok) throw new Error("bad status");
      const sentLead = (await res.json().catch(() => null)) as { ideaToken?: unknown } | null;
      const ideaToken = typeof sentLead?.ideaToken === "string" ? sentLead.ideaToken : null;
      track("project_created", { method: "form" });
      track("phone_captured", { where: "order" });
      writeSaved(null);
      setFiles([]);
      wantFocus.current = true;
      setDone({ name, failed, ideaToken });
    } catch {
      setError(t("errorSubmit"));
    } finally {
      setBusy("idle");
      // The token is single-use: get a fresh one for any next attempt.
      if (captcha) setCaptchaReset((k) => k + 1);
    }
  }

  function next() {
    if (step === LAST) void send();
    else go(step + 1);
  }

  const working = busy !== "idle";
  const arrow = cn("h-4 w-4", isRtl && "-scale-x-100");
  const pct = Math.round(((done ? STEPS.length : step + 1) / STEPS.length) * 100);
  const stepLabel = t("stepOf", { n: step + 1, total: STEPS.length });

  // ── Pieces ──────────────────────────────────────────────────────────────
  const heading = (title: string, sub: string) => (
    <div className="flex flex-col gap-3">
      <h1
        ref={headingRef}
        tabIndex={-1}
        className="text-[1.75rem] font-bold leading-[1.15] tracking-[-0.02em] text-navy focus:outline-none sm:text-[2.25rem] rtl:leading-[1.3] rtl:tracking-normal"
      >
        {title}
      </h1>
      <p className="g-lead">{sub}</p>
    </div>
  );

  const textArea = (id: string, key: "problem" | "why" | "success" | "tried" | "must", rows: number, max: number) => (
    <div>
      <label htmlFor={id} className="g-label">
        {t(`${key}Label`)}
      </label>
      <textarea
        id={id}
        rows={rows}
        maxLength={max}
        value={answers[key]}
        placeholder={t(`${key}Ph`)}
        onChange={(e) => set(key, e.target.value)}
        onBlur={() => void understand()}
        aria-invalid={key === "problem" && error === t("errorProblem") ? true : undefined}
        aria-describedby={key === "problem" && error ? "brief-error" : undefined}
        className="g-input resize-y"
      />
    </div>
  );

  const choices = (
    labelId: string,
    label: string,
    ids: readonly string[],
    prefix: string,
    selected: (id: string) => boolean,
    onPick: (id: string) => void,
    cols = "sm:grid-cols-2",
    hint?: (id: string) => string | null,
  ) => (
    <div role="group" aria-labelledby={labelId} className="flex flex-col gap-2">
      <span id={labelId} className="g-label mb-0">
        {label}
      </span>
      <div className={cn("grid grid-cols-1 gap-2.5", cols)}>
        {ids.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={selected(id)}
            onClick={() => onPick(id)}
            className="g-chip w-full flex-col items-start justify-center gap-0.5 px-4 py-3.5 text-start text-base"
          >
            <span className="font-semibold">{t(`${prefix}_${id}`)}</span>
            {hint?.(id) && <span className="text-sm font-normal text-steel">{hint(id)}</span>}
          </button>
        ))}
      </div>
    </div>
  );

  // ── Layout ──────────────────────────────────────────────────────────────
  return (
    <div className="g-container py-8 sm:py-10">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[200px_minmax(0,1fr)_280px] lg:gap-8">
        <BriefStepList steps={STEPS} step={step} reached={reached} done={Boolean(done)} disabled={working} onGo={go} />

        <section className="g-card flex min-w-0 flex-col gap-7 p-5 sm:p-8">
          <div className="flex flex-col gap-2">
            {!done && (
              <p className="text-sm font-semibold text-steel lg:hidden">
                {stepLabel} · {t(STEPS[step])}
              </p>
            )}
            <div
              className="g-progress"
              role="progressbar"
              aria-label={t("progressAria")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              aria-valuetext={done ? undefined : stepLabel}
            >
              <span style={{ width: `${pct}%` }} />
            </div>
          </div>

          {done ? (
            <BriefDone heading={heading(t("doneTitle"), t("doneBody"))} name={done.name} failed={done.failed} ideaToken={done.ideaToken} />
          ) : (
            <>
              {step === 0 && (
                <div className="flex flex-col gap-5">
                  {heading(t("s1Title"), t("s1Sub"))}
                  {textArea("brief-problem", "problem", 4, LIMITS.problem)}
                  {textArea("brief-why", "why", 2, LIMITS.why)}
                </div>
              )}

              {step === 1 && (
                <div className="flex flex-col gap-5">
                  {heading(t("s2Title"), t("s2Sub"))}
                  {choices("brief-users", t("usersLabel"), USERS, "user", (id) => answers.users.includes(id), (id) => toggle("users", id))}
                  {choices("brief-places", t("placesLabel"), PLACES, "place", (id) => answers.places.includes(id), (id) => toggle("places", id))}
                </div>
              )}

              {step === 2 && (
                <div className="flex flex-col gap-5">
                  {heading(t("s3Title"), t("s3Sub"))}
                  {textArea("brief-success", "success", 3, LIMITS.success)}
                  {textArea("brief-tried", "tried", 2, LIMITS.tried)}
                  {textArea("brief-must", "must", 2, LIMITS.must)}
                </div>
              )}

              {step === 3 && (
                <div className="flex flex-col gap-5">
                  {heading(t("s4Title"), t("s4Sub"))}
                  {choices(
                    "brief-stage",
                    t("stageLabel"),
                    STAGES,
                    "stage",
                    (id) => answers.stage === id,
                    (id) => set("stage", answers.stage === id ? "" : id),
                  )}
                  {choices(
                    "brief-purpose",
                    t("purposeLabel"),
                    PURPOSES,
                    "purpose",
                    (id) => answers.purposes.includes(id),
                    (id) => toggle("purposes", id),
                  )}
                </div>
              )}

              {step === 4 && (
                <div className="flex flex-col gap-5">
                  {heading(t("s5Title"), t("s5Sub"))}
                  <BriefFiles files={files} onChange={setFiles} disabled={working} />
                  <div>
                    <label htmlFor="brief-links" className="g-label">
                      {t("linksLabel")}
                    </label>
                    <textarea
                      id="brief-links"
                      rows={2}
                      maxLength={500}
                      dir="ltr"
                      value={answers.links}
                      placeholder={t("linksPh")}
                      onChange={(e) => set("links", e.target.value)}
                      className="g-input resize-y"
                    />
                  </div>
                </div>
              )}

              {step === 5 && (
                <div className="flex flex-col gap-5">
                  {heading(t("s6Title"), t("s6Sub"))}
                  {choices(
                    "brief-timing",
                    t("timingLabel"),
                    TIMINGS,
                    "timing",
                    (id) => answers.timing === id,
                    (id) => set("timing", answers.timing === id ? "" : id),
                    "sm:grid-cols-3",
                    (id) => (id === "deadline" ? t("timing_deadlineHint") : null),
                  )}
                  {answers.timing === "deadline" && (
                    <div className="max-w-xs">
                      <label htmlFor="brief-deadline" className="g-label">
                        {t("deadlineLabel")}
                      </label>
                      <input
                        id="brief-deadline"
                        type="date"
                        value={answers.deadline}
                        onChange={(e) => set("deadline", e.target.value)}
                        className="g-input"
                      />
                    </div>
                  )}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="brief-qty" className="g-label">
                        {t("qtyLabel")}
                      </label>
                      <input
                        id="brief-qty"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={1000000}
                        dir="ltr"
                        placeholder="1"
                        value={answers.qty}
                        onChange={(e) => set("qty", e.target.value.replace(/[^\d]/g, "").slice(0, 7))}
                        className="g-input"
                      />
                    </div>
                    <div>
                      <label htmlFor="brief-budget" className="g-label">
                        {t("budgetLabel")}
                      </label>
                      <input
                        id="brief-budget"
                        type="text"
                        maxLength={60}
                        value={answers.budget}
                        placeholder={t("budgetPh")}
                        onChange={(e) => set("budget", e.target.value)}
                        className="g-input"
                      />
                    </div>
                  </div>
                </div>
              )}

              {step === LAST && heading(t("s7Title"), t("s7Sub"))}
              {/* Always mounted: PhoneInput keeps its own state, so the number survives Back / Next. */}
              <div ref={contactRef} className={cn("flex-col gap-5", step === LAST ? "flex" : "hidden")}>
                <div>
                  <label htmlFor="brief-name" className="g-label">
                    {t("nameLabel")}
                  </label>
                  <input
                    id="brief-name"
                    type="text"
                    required
                    maxLength={120}
                    autoComplete="name"
                    value={contact.name}
                    onChange={(e) => {
                      setContact((c) => ({ ...c, name: e.target.value }));
                      if (error) setError(null);
                    }}
                    className="g-input"
                  />
                </div>
                <div>
                  <label htmlFor="brief-company" className="g-label">
                    {t("companyLabel")}
                  </label>
                  <input
                    id="brief-company"
                    type="text"
                    maxLength={120}
                    autoComplete="organization"
                    value={answers.company}
                    onChange={(e) => set("company", e.target.value)}
                    className="g-input"
                  />
                </div>
                <div>
                  <label htmlFor="brief-phone" className="g-label">
                    {t("whatsappLabel")}
                  </label>
                  <PhoneInput
                    id="brief-phone"
                    name="phone"
                    codeAriaLabel={t("countryCode")}
                    className="rounded-[10px] border-line bg-white text-base text-navy shadow-none focus-within:border-signal focus-within:ring-signal/25"
                  />
                </div>
                <div>
                  <label htmlFor="brief-email" className="g-label">
                    {t("emailLabel")}
                  </label>
                  <input
                    id="brief-email"
                    type="email"
                    dir="ltr"
                    maxLength={160}
                    autoComplete="email"
                    value={contact.email}
                    onChange={(e) => setContact((c) => ({ ...c, email: e.target.value }))}
                    className={cn("g-input", isRtl && "text-right")}
                  />
                </div>
              </div>
              {step === LAST && (
                <Turnstile enabled={turnstileEnabled} onToken={setCaptcha} resetKey={captchaReset} action="project" />
              )}

              {error && (
                <p id="brief-error" role="alert" className="text-[0.9375rem] font-medium text-red-700">
                  {error}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                {step > 0 ? (
                  <button type="button" onClick={() => go(step - 1)} disabled={working} className="g-btn-secondary">
                    <ArrowLeft className={arrow} aria-hidden />
                    {t("back")}
                  </button>
                ) : (
                  <span />
                )}
                <button type="button" onClick={next} disabled={working} className="g-btn-primary">
                  {working && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                  {t(nextLabel(busy, step))}
                  {!working && <ArrowRight className={arrow} aria-hidden />}
                </button>
              </div>
            </>
          )}
        </section>

        {!done && <UnderstoodPanel state={ai} understanding={understanding} ask={ask} onEdit={editUnderstanding} />}

        <p className="g-card p-4 text-sm text-steel lg:hidden">{t("asideNote")}</p>
      </div>
    </div>
  );
}
