"use client";

// The front door (/projects/new, 2026-11-30): one question per screen.
//   1. describe   the idea in the visitor's words, plus optional files
//   2. confirm    "what we understood" in one sentence (lib/intake/route.ts
//                 suggests, the visitor confirms or picks another)
//   3. by path    parts   -> the store search
//                 make    -> name + WhatsApp, the files go to the engineer
//                 circuit -> the project is created, the idea chat opens
//                 product -> "will you sell it?", then as circuit
// Nothing is charged anywhere here and no AI is called on this page: the idea
// chat in the Design Studio asks the follow-up questions. Nothing is saved
// before the visitor confirms a path.
//
// `onDone` exists for the e2e fixture, which has no database: when it is set,
// the door reports what it WOULD do instead of writing.

import { MakeStartNote, PrintEstimateNote, usePrintEstimate } from "@/components/intake/print-estimate-note";
import type { PrintEstimate } from "@/lib/intake/print-estimate";
import type { QuoteRule } from "@/lib/studio/request-summary";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, CheckCircle2, FileText, Loader2, Paperclip, X } from "lucide-react";

import { Link, useRouter } from "@/i18n/navigation";
import { PhoneInput } from "@/components/phone-input";
import { ChatConsent } from "@/components/prototyping/chat-thread";
import { Turnstile, turnstileActive } from "@/components/turnstile";
import { track } from "@/lib/analytics";
import { QUOTE_BUCKET } from "@/lib/design/constants";
import { formatFileSize } from "@/lib/format-bytes";
import { newIntake } from "@/lib/intake/intake";
import { INTAKE_PATHS, suggestPath, type IntakePath, type IntakeSuggestion } from "@/lib/intake/route";
import {
  PROJECT_MAX_FILES,
  PROJECT_MAX_FILE_BYTES,
  projectFileProblem,
  type ProjectFile,
} from "@/lib/leads/project-files";
import { isValidPhone } from "@/lib/phone";
import { buildHandoff, chatStorageKey, isProjectLimitError, newProjectInsert } from "@/lib/projects/create-from-chat";
import { safeFileName } from "@/lib/storage/paths";
import { createClient } from "@/lib/supabase/client";
import { ensureSession, getCurrentUser } from "@/lib/supabase/guest";
import { cn } from "@/lib/utils";

const MAX_MB = PROJECT_MAX_FILE_BYTES / (1024 * 1024);
const SEARCH_MAX = 64;

const fieldClass =
  "w-full rounded-xl border border-white/60 bg-panel px-4 py-3 text-sm text-heading shadow-neu-inset transition placeholder:text-faint focus:outline-none focus:ring-2 focus:ring-cobalt/60";
const primaryClass =
  "inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-cobalt px-6 py-3 text-sm font-semibold text-white transition hover:bg-cobalt-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50";
const softClass =
  "inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-panel px-5 py-3 text-start text-sm font-semibold text-heading shadow-neu-sm transition hover:text-cobalt disabled:opacity-50";

type Picked = { id: string; file: File };
type Screen = "describe" | "confirm" | "pick" | "sell" | "make" | "made";

/** The picked files: the same limits as "Order a project", uploaded to the private bucket on demand. */
function useIntakeFiles() {
  const t = useTranslations("Intake");
  const [files, setFiles] = useState<Picked[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);

  function addFiles(list: FileList | null) {
    if (!list?.length) return;
    const next = [...files];
    let problem: string | null = null;
    for (const file of Array.from(list)) {
      if (next.some((p) => p.file.name === file.name && p.file.size === file.size)) continue;
      const why = projectFileProblem(file, next.length);
      if (why === "too_many") {
        problem = t("errorTooMany", { count: PROJECT_MAX_FILES });
        break;
      }
      if (why === "too_large") {
        problem = t("errorTooLarge", { name: file.name, size: MAX_MB });
        continue;
      }
      if (why === "empty") {
        problem = t("errorEmpty", { name: file.name });
        continue;
      }
      next.push({ id: crypto.randomUUID(), file });
    }
    setFiles(next);
    setFileError(problem);
  }

  /** Upload every picked file to the private bucket; the ones that fail are counted, never fatal. */
  async function uploadAll(): Promise<{ sent: ProjectFile[]; failed: number }> {
    const sent: ProjectFile[] = [];
    let bad = 0;
    if (!files.length) return { sent, failed: 0 };
    let supabase: ReturnType<typeof createClient>;
    try {
      supabase = createClient();
    } catch {
      return { sent, failed: files.length };
    }
    for (const { file } of files) {
      const key = `${crypto.randomUUID()}/${safeFileName(file.name)}`;
      try {
        const { error: upErr } = await supabase.storage.from(QUOTE_BUCKET).upload(key, file, { upsert: false });
        if (upErr) bad += 1;
        else sent.push({ path: key, name: file.name, size: file.size });
      } catch {
        bad += 1;
      }
    }
    return { sent, failed: bad };
  }

  function removeFile(id: string) {
    setFiles((cur) => cur.filter((x) => x.id !== id));
    setFileError(null);
  }

  return { files, fileError, addFiles, removeFile, uploadAll };
}

/** One projects insert: the brief, the AI consent and what the door learned. Then the first message is left for the idea chat. */
async function insertProject(input: {
  userId: string;
  text: string;
  destination: string;
  intake: Omit<Parameters<typeof newIntake>[0], "now">;
}): Promise<string> {
  const now = new Date();
  const { data, error } = await createClient()
    .from("projects")
    .insert(
      newProjectInsert({
        userId: input.userId,
        text: input.text,
        destination: input.destination,
        now,
        intake: newIntake({ ...input.intake, now }),
      }),
    )
    .select("id")
    .single();
  if (error) throw error;
  const projectId = data.id as string;
  track("project_created", { method: "chat" });
  try {
    sessionStorage.setItem(
      chatStorageKey(projectId),
      JSON.stringify(buildHandoff({ text: input.text, reply: null, addition: null, done: false, error: null })),
    );
  } catch {
    // Storage blocked: the Studio opens with the brief in the input instead.
  }
  return projectId;
}

export type DoorOutcome =
  | { path: "parts"; query: string }
  | { path: "make"; files: number }
  | { path: "circuit" | "product"; forSale: boolean; files: number };

/** The lead text for "make my file", with the print estimate the customer saw (when an STL gave one). */
function makeMessage(text: string, quote: PrintEstimate | null): string {
  const shown = quote ? `\nPrint estimate shown to the customer: QAR ${quote.qar} (${quote.grams} g, solid PLA). Confirm the real price.` : "";
  return `Make my file.\n${text.trim() || "(no description)"}${shown}`;
}

// `printRule` is the owner's 3D-print rule: with it, an attached STL gets its estimate at once.
type DoorProps = {
  printRule?: QuoteRule;
  makeStart?: { cnc: number; laser: number };
  destination: string;
  turnstileEnabled?: boolean;
  /** Fixture only: report the outcome instead of writing anything. */
  onDone?: (outcome: DoorOutcome) => void;
};

export function IntakeDoor({ printRule, makeStart, destination, turnstileEnabled = false, onDone }: DoorProps) {
  const t = useTranslations("Intake");
  const tPhone = useTranslations("Phone");
  const tCheck = useTranslations("Turnstile");
  const locale = useLocale();
  const router = useRouter();

  const [screen, setScreen] = useState<Screen>("describe");
  const [text, setText] = useState("");
  const { files, fileError, addFiles, removeFile, uploadAll } = useIntakeFiles();
  const printQuote = usePrintEstimate(useMemo(() => files.map((f) => f.file), [files]), printRule);
  const [suggestion, setSuggestion] = useState<IntakeSuggestion | null>(null);
  const [path, setPath] = useState<IntakePath>("product");
  const [chosen, setChosen] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState<null | "uploading" | "sending">(null);
  const [error, setError] = useState<string | null>(null);
  const [limit, setLimit] = useState(false);
  const [failed, setFailed] = useState(0);
  const [needsCheck, setNeedsCheck] = useState(false);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);

  useEffect(() => {
    if (!turnstileActive(turnstileEnabled)) return;
    void getCurrentUser().then((u) => setNeedsCheck(!u));
  }, [turnstileEnabled]);

  function understand() {
    if (!text.trim() && !files.length) return;
    const s = suggestPath({ text, fileNames: files.map((f) => f.file.name) });
    setSuggestion(s);
    setPath(s.path);
    setChosen(false);
    setError(null);
    setScreen("confirm");
  }

  /** The visitor agreed to `p`: go where that path leads. */
  function go(p: IntakePath) {
    setPath(p);
    setError(null);
    if (p === "parts") {
      const query = text.trim().replace(/\s+/g, " ").slice(0, SEARCH_MAX);
      if (onDone) return onDone({ path: "parts", query });
      router.push(query ? `/store/search?q=${encodeURIComponent(query)}` : "/store");
      return;
    }
    if (p === "make") return setScreen("make");
    if (p === "product") return setScreen("sell");
    void startProject(p, false);
  }

  /** circuit / product: one projects insert (brief + consent + intake), then the idea chat. */
  async function startProject(p: "circuit" | "product", forSale: boolean) {
    if (busy) return;
    if (onDone) return onDone({ path: p, forSale, files: files.length });
    setBusy(files.length ? "uploading" : "sending");
    setLimit(false);
    try {
      const { sent } = await uploadAll();
      setBusy("sending");
      let user: Awaited<ReturnType<typeof ensureSession>>;
      try {
        user = await ensureSession({ captchaToken: captcha });
      } finally {
        if (captcha) setCaptchaReset((k) => k + 1);
      }
      const projectId = await insertProject({
        userId: user.id,
        text: text.trim() || files.map((f) => f.file.name).join(", "),
        destination,
        intake: { path: p, reason: chosen ? "chosen" : (suggestion?.reason ?? "chosen"), forSale, files: sent },
      });
      router.replace(`/projects/${projectId}/studio?start=chat`);
      router.refresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : ((err as { message?: string })?.message ?? String(err));
      if (isProjectLimitError(message)) setLimit(true);
      else setError(t("errorSubmit"));
      setBusy(null);
    }
  }

  /** make: the files and the words go to the engineer as a project request. */
  async function sendMake(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const phone = String(data.get("phone") ?? "").trim();
    if (!name) return setError(t("errorName"));
    if (!isValidPhone(phone)) return setError(tPhone("invalid"));
    if (turnstileActive(turnstileEnabled) && !captcha) return setError(tCheck("required"));
    setError(null);
    if (onDone) return onDone({ path: "make", files: files.length });
    try {
      setBusy(files.length ? "uploading" : "sending");
      const up = await uploadAll();
      setBusy("sending");
      const res = await fetch("/api/store-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "project_request",
          name,
          phone,
          message: makeMessage(text, printQuote),
          files: up.sent,
          locale,
          ...(captcha ? { turnstileToken: captcha } : {}),
        }),
      });
      if (res.status === 403) return setError(tCheck("captchaFailed"));
      if (!res.ok) throw new Error("bad status");
      track("phone_captured", { where: "intake_make" });
      setFailed(up.failed);
      setScreen("made");
    } catch {
      setError(t("errorSubmit"));
    } finally {
      setBusy(null);
      if (captcha) setCaptchaReset((k) => k + 1);
    }
  }

  const back = (to: Screen) => (
    <BackButton
      disabled={!!busy}
      onClick={() => {
        setError(null);
        setScreen(to);
      }}
    />
  );
  const problems = <Problems limit={limit} error={error} />;

  const check = needsCheck || (screen === "make" && turnstileActive(turnstileEnabled)) ? (
    <Turnstile enabled={turnstileEnabled} onToken={setCaptcha} resetKey={captchaReset} action="new_project" />
  ) : null;

  if (screen === "made") return <MadeScreen failed={failed} />;

  if (screen === "make") {
    return (
      <MakeScreen onSubmit={sendMake} busy={busy} back={back("confirm")}>
        <PrintEstimateNote estimate={printQuote} />
        <MakeStartNote start={makeStart} />
        {check}
        {problems}
      </MakeScreen>
    );
  }

  if (screen === "sell") {
    return (
      <SellScreen back={back("confirm")} ready={consent && !busy} busy={!!busy} onAnswer={(forSale) => void startProject("product", forSale)}>
        <ChatConsent destination={destination} checked={consent} onChange={setConsent} disabled={!!busy} withHint id="intake-consent" />
        {check}
        {problems}
      </SellScreen>
    );
  }

  if (screen === "pick") {
    return (
      <PickScreen
        back={back("confirm")}
        suggested={suggestion?.path ?? null}
        onPick={(p) => {
          setChosen(true);
          setPath(p);
          setScreen("confirm");
        }}
      />
    );
  }

  if (screen === "confirm") {
    const circuit = path === "circuit";
    return (
      <ConfirmScreen
        back={back("describe")}
        path={path}
        busy={busy}
        canConfirm={!busy && (!circuit || consent)}
        onYes={() => go(path)}
        onNo={chosen ? null : () => setScreen("pick")}
      >
        {circuit && (
          <ChatConsent destination={destination} checked={consent} onChange={setConsent} disabled={!!busy} withHint id="intake-consent" />
        )}
        {circuit && check}
        {problems}
      </ConfirmScreen>
    );
  }

  return (
    <DescribeScreen
      text={text}
      onText={setText}
      files={files}
      fileError={fileError}
      onAdd={addFiles}
      onRemove={removeFile}
      onContinue={understand}
    />
  );
}

function DescribeScreen({
  text,
  onText,
  files,
  fileError,
  onAdd,
  onRemove,
  onContinue,
}: {
  text: string;
  onText: (v: string) => void;
  files: Picked[];
  fileError: string | null;
  onAdd: (list: FileList | null) => void;
  onRemove: (id: string) => void;
  onContinue: () => void;
}) {
  const t = useTranslations("Intake");
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="neu space-y-5 p-6 sm:p-8" data-testid="intake-describe">
      <div className="space-y-2">
        <label htmlFor="intake-idea" className="block text-xs font-semibold text-mutedtext">
          {t("ideaLabel")}
        </label>
        <textarea
          id="intake-idea"
          rows={5}
          maxLength={4000}
          value={text}
          onChange={(e) => onText(e.target.value)}
          placeholder={t("ideaPlaceholder")}
          className={cn(fieldClass, "resize-y")}
          autoFocus
        />
      </div>

      <div className="space-y-2">
        <input
          ref={inputRef}
          type="file"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            onAdd(e.target.files);
            e.target.value = "";
          }}
        />
        <button type="button" onClick={() => inputRef.current?.click()} className={cn(softClass, "justify-start")}>
          <Paperclip className="h-4 w-4 shrink-0" aria-hidden />
          {t("filesAdd")}
        </button>
        <p className="text-xs leading-relaxed text-mutedtext">{t("filesHint", { count: PROJECT_MAX_FILES, size: MAX_MB })}</p>
        {files.length > 0 && (
          <ul className="space-y-2">
            {files.map((p) => (
              <li key={p.id} className="flex items-center gap-2 rounded-xl bg-panel px-3 py-2 text-sm text-heading shadow-neu-sm">
                <FileText className="h-4 w-4 shrink-0 text-mutedtext" aria-hidden />
                <span className="min-w-0 flex-1 truncate" dir="ltr">
                  {p.file.name}
                </span>
                <span className="shrink-0 text-xs text-mutedtext">{formatFileSize(p.file.size)}</span>
                <button
                  type="button"
                  aria-label={t("fileRemove", { name: p.file.name })}
                  onClick={() => onRemove(p.id)}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-mutedtext hover:text-destructive"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        {fileError && <p className="text-sm font-medium text-destructive">{fileError}</p>}
      </div>

      <button type="button" disabled={!text.trim() && !files.length} onClick={onContinue} className={primaryClass}>
        {t("continue")}
      </button>
    </div>
  );
}

function MadeScreen({ failed }: { failed: number }) {
  const t = useTranslations("Intake");
  return (
    <div className="neu space-y-3 p-6 sm:p-8" data-testid="intake-made" role="status">
      <CheckCircle2 className="h-7 w-7 text-buy" aria-hidden />
      <h2 className="title-card">{t("makeDone")}</h2>
      <p className="text-sm leading-relaxed text-body">{t("makeDoneBody")}</p>
      {failed > 0 && <p className="text-sm font-medium text-destructive">{t("makeDoneFailed", { count: failed })}</p>}
    </div>
  );
}

function MakeScreen({
  onSubmit,
  busy,
  back,
  children,
}: {
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  busy: null | "uploading" | "sending";
  back: React.ReactNode;
  children: React.ReactNode;
}) {
  const t = useTranslations("Intake");
  return (
    <form onSubmit={onSubmit} className="neu space-y-5 p-6 sm:p-8" data-testid="intake-make">
      {back}
      <div className="space-y-2">
        <h2 className="title-card">{t("makeTitle")}</h2>
        <p className="text-sm leading-relaxed text-body">{t("makeBody")}</p>
      </div>
      <div className="space-y-2">
        <label htmlFor="intake-name" className="block text-xs font-semibold text-mutedtext">
          {t("nameLabel")}
        </label>
        <input id="intake-name" name="name" required maxLength={120} autoComplete="name" className={fieldClass} />
      </div>
      <div className="space-y-2">
        <label htmlFor="intake-phone" className="block text-xs font-semibold text-mutedtext">
          {t("phoneLabel")}
        </label>
        <PhoneInput id="intake-phone" name="phone" />
      </div>
      {children}
      <button type="submit" disabled={!!busy} className={primaryClass}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
        {busy === "uploading" ? t("uploading") : busy === "sending" ? t("sending") : t("makeSend")}
      </button>
    </form>
  );
}

function SellScreen({
  back,
  ready,
  busy,
  onAnswer,
  children,
}: {
  back: React.ReactNode;
  ready: boolean;
  busy: boolean;
  onAnswer: (forSale: boolean) => void;
  children: React.ReactNode;
}) {
  const t = useTranslations("Intake");
  return (
    <div className="neu space-y-5 p-6 sm:p-8" data-testid="intake-sell">
      {back}
      <h2 className="title-card">{t("sellQuestion")}</h2>
      {children}
      <div className="space-y-3">
        <button type="button" disabled={!ready} onClick={() => onAnswer(false)} className={softClass}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {t("sellNo")}
        </button>
        <button type="button" disabled={!ready} onClick={() => onAnswer(true)} className={softClass}>
          {t("sellYes")}
        </button>
      </div>
    </div>
  );
}

function PickScreen({
  back,
  suggested,
  onPick,
}: {
  back: React.ReactNode;
  suggested: IntakePath | null;
  onPick: (p: IntakePath) => void;
}) {
  const t = useTranslations("Intake");
  return (
    <div className="neu space-y-5 p-6 sm:p-8" data-testid="intake-pick">
      {back}
      <h2 className="title-card">{t("pickTitle")}</h2>
      <div className="space-y-3">
        {INTAKE_PATHS.filter((p) => p !== suggested).map((p) => (
          <button key={p} type="button" className={softClass} data-path={p} onClick={() => onPick(p)}>
            {t(`pick_${p}`)}
          </button>
        ))}
      </div>
    </div>
  );
}

function ConfirmScreen({
  back,
  path,
  busy,
  canConfirm,
  onYes,
  onNo,
  children,
}: {
  back: React.ReactNode;
  path: IntakePath;
  busy: null | "uploading" | "sending";
  canConfirm: boolean;
  onYes: () => void;
  /** null once the visitor picked the path themselves: there is nothing left to correct. */
  onNo: (() => void) | null;
  children: React.ReactNode;
}) {
  const t = useTranslations("Intake");
  return (
    <div className="neu space-y-5 p-6 sm:p-8" data-testid="intake-confirm" data-path={path}>
      {back}
      <div className="space-y-2">
        <p className="kicker text-cobalt">{t("understoodKicker")}</p>
        <p className="text-xl font-extrabold leading-snug tracking-tight text-heading">{t(`say_${path}`)}</p>
      </div>
      {children}
      <div className="space-y-3">
        <button type="button" disabled={!canConfirm} onClick={onYes} className={primaryClass}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {busy === "uploading" ? t("uploading") : busy === "sending" ? t("sending") : t("yes")}
        </button>
        {onNo && (
          <button type="button" disabled={!!busy} onClick={onNo} className={softClass}>
            {t("no")}
          </button>
        )}
      </div>
    </div>
  );
}

function BackButton({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  const t = useTranslations("Intake");
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex min-h-[44px] items-center gap-1 text-sm font-medium text-mutedtext hover:text-cobalt"
    >
      <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden />
      {t("back")}
    </button>
  );
}

function Problems({ limit, error }: { limit: boolean; error: string | null }) {
  const tp = useTranslations("Projects");
  return (
    <>
      {limit && (
        <p className="text-sm font-medium text-destructive">
          {tp("limitReached")}{" "}
          <Link href="/projects" className="font-semibold text-cobalt underline-offset-2 hover:underline">
            {tp("limitArchiveLink")}
          </Link>
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </>
  );
}
