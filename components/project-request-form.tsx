"use client";

import { useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CheckCircle2, FileText, Loader2, MessageCircle, Paperclip, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PhoneInput } from "@/components/phone-input";
import { Turnstile, turnstileActive } from "@/components/turnstile";
import { useContactPhone } from "@/components/contact-phone-provider";
import { track } from "@/lib/analytics";
import { whatsappLink } from "@/lib/contact-phone";
import { QUOTE_BUCKET } from "@/lib/design/constants";
import { formatFileSize } from "@/lib/format-bytes";
import {
  PROJECT_MAX_FILES,
  PROJECT_MAX_FILE_BYTES,
  projectFileProblem,
  type ProjectFile,
} from "@/lib/leads/project-files";
import { isValidPhone } from "@/lib/phone";
import { safeFileName } from "@/lib/storage/paths";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

// "Order a project" (/order): the idea in the visitor's own words, how to reach
// them, and up to five attachments of 5 MB each. Files go straight from the
// browser to the private quote-uploads bucket (no session needed), then the
// lead is posted to /api/store-lead as source "project_request". A file that
// fails to upload never blocks the request: the lead is sent and the visitor is
// asked to send that file on WhatsApp.
const fieldClass =
  "w-full rounded-xl border border-white/60 bg-panel px-4 py-3 text-sm text-heading shadow-neu-inset transition placeholder:text-faint focus:outline-none focus:ring-2 focus:ring-cobalt/60";

const MAX_MB = PROJECT_MAX_FILE_BYTES / (1024 * 1024);

type Picked = { id: string; file: File };

export function ProjectRequestForm({ turnstileEnabled = false }: { turnstileEnabled?: boolean }) {
  const t = useTranslations("ProjectRequest");
  const tPhone = useTranslations("Phone");
  const tCheck = useTranslations("Turnstile");
  const locale = useLocale();
  const isRtl = locale === "ar";

  const [files, setFiles] = useState<Picked[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState<"idle" | "uploading" | "sending">("idle");
  const [done, setDone] = useState<{ name: string; failed: number } | null>(null);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);
  const busy = stage !== "idle";

  // English gets the monospace / uppercase Swiss treatment; Arabic stays clean.
  const mono = (extra = "") => cn(isRtl ? "font-sans" : "font-mono uppercase tracking-[0.18em]", extra);

  function addFiles(list: FileList | null) {
    if (!list?.length) return;
    const next = [...files];
    let problem: string | null = null;
    for (const file of Array.from(list)) {
      // Picking the same file twice adds it once.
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

  /** Upload every picked file; the ones that fail are counted, not fatal. */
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

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = e.currentTarget;
    const data = new FormData(form);
    const name = String(data.get("name") ?? "").trim();
    const phone = String(data.get("phone") ?? "").trim();
    const idea = String(data.get("idea") ?? "").trim();
    if (!name || !idea) {
      setError(t("errorIdea"));
      return;
    }
    if (!isValidPhone(phone)) {
      setError(tPhone("invalid"));
      return;
    }
    if (turnstileActive(turnstileEnabled) && !captcha) {
      setError(tCheck("required"));
      return;
    }

    try {
      setStage(files.length ? "uploading" : "sending");
      const { sent, failed } = await uploadAll();
      setStage("sending");
      const res = await fetch("/api/store-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "project_request",
          name,
          phone,
          email: String(data.get("email") ?? "").trim(),
          message: idea,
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
      track("phone_captured", { where: "order" });
      setDone({ name, failed });
      setFiles([]);
      form.reset();
    } catch {
      setError(t("errorSubmit"));
    } finally {
      setStage("idle");
      // The token is single-use: get a fresh one for any next attempt.
      if (captcha) setCaptchaReset((k) => k + 1);
    }
  }

  if (done) return <RequestSent name={done.name} failed={done.failed} onAnother={() => setDone(null)} />;

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="space-y-2">
        <label htmlFor="pr-idea" className={mono("block text-[10px] text-mutedtext")}>
          {t("ideaLabel")}
        </label>
        <textarea
          id="pr-idea"
          name="idea"
          required
          rows={6}
          maxLength={4000}
          placeholder={t("ideaPlaceholder")}
          className={cn(fieldClass, "resize-y")}
        />
      </div>

      <Attachments
        files={files}
        error={fileError}
        busy={busy}
        mono={mono}
        onAdd={addFiles}
        onRemove={(id) => {
          setFiles((cur) => cur.filter((p) => p.id !== id));
          setFileError(null);
        }}
      />

      <div className="space-y-2">
        <label htmlFor="pr-name" className={mono("block text-[10px] text-mutedtext")}>
          {t("nameLabel")}
        </label>
        <input
          id="pr-name"
          name="name"
          type="text"
          required
          maxLength={120}
          autoComplete="name"
          placeholder={t("namePlaceholder")}
          className={fieldClass}
        />
      </div>

      {/* WhatsApp is how we answer, so it is required. */}
      <div className="space-y-2">
        <label htmlFor="pr-phone" className={mono("block text-[10px] text-mutedtext")}>
          {t("whatsappLabel")}
        </label>
        <PhoneInput id="pr-phone" name="phone" placeholder={t("whatsappPlaceholder")} codeAriaLabel={t("countryCode")} />
        <p className="text-[11px] leading-snug text-faint">{t("whatsappNote")}</p>
      </div>

      <div className="space-y-2">
        <label htmlFor="pr-email" className={mono("block text-[10px] text-mutedtext")}>
          {t("emailOptional")}
        </label>
        <input
          id="pr-email"
          name="email"
          type="email"
          dir="ltr"
          autoComplete="email"
          placeholder={t("emailPlaceholder")}
          className={cn(fieldClass, isRtl && "text-right")}
        />
      </div>

      <Turnstile enabled={turnstileEnabled} onToken={setCaptcha} resetKey={captchaReset} action="project" />

      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}

      <Button type="submit" size="lg" disabled={busy} className="w-full rounded-full sm:w-auto sm:px-8">
        {busy && <Loader2 className="animate-spin" />}
        {stage === "uploading" ? t("uploading") : t("submit")}
      </Button>
    </form>
  );
}

/** Attachments: optional, any type, five files of 5 MB each. */
function Attachments({
  files,
  error,
  busy,
  mono,
  onAdd,
  onRemove,
}: {
  files: Picked[];
  error: string | null;
  busy: boolean;
  mono: (extra?: string) => string;
  onAdd: (list: FileList | null) => void;
  onRemove: (id: string) => void;
}) {
  const t = useTranslations("ProjectRequest");
  const fileInput = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-2">
      <span id="pr-files-label" className={mono("block text-[10px] text-mutedtext")}>
        {t("filesLabel")}
      </span>
      {files.length > 0 && (
        <ul className="space-y-2" aria-labelledby="pr-files-label">
          {files.map(({ id, file }) => (
            <li key={id} className="flex items-center gap-3 rounded-xl bg-panel px-3 py-2 shadow-neu-sm">
              <FileText className="h-4 w-4 shrink-0 text-cobalt" strokeWidth={1.5} />
              <span className="min-w-0 flex-1 truncate text-sm text-body" dir="ltr">
                {file.name}
              </span>
              <span className="shrink-0 text-[11px] text-mutedtext" dir="ltr">
                {formatFileSize(file.size)}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => onRemove(id)}
                aria-label={t("fileRemove", { name: file.name })}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-mutedtext transition-colors hover:text-destructive disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={fileInput}
        id="pr-files"
        type="file"
        multiple
        className="sr-only"
        aria-labelledby="pr-files-label"
        onChange={(e) => {
        onAdd(e.target.files);
        // Let the same file be picked again after it was removed.
        e.target.value = "";
      }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          className="rounded-full"
          disabled={busy || files.length >= PROJECT_MAX_FILES}
          onClick={() => fileInput.current?.click()}
        >
          <Paperclip className="h-4 w-4" />
          {t("filesAdd")}
        </Button>
        <span className="text-[11px] text-mutedtext" dir="ltr">
          {files.length} / {PROJECT_MAX_FILES}
        </span>
      </div>
      <p className="text-[11px] leading-snug text-faint">{t("filesHint", { count: PROJECT_MAX_FILES, size: MAX_MB })}</p>
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** The confirmation: what happens next, plus a WhatsApp button so the chat can go on there. */
function RequestSent({ name, failed, onAnother }: { name: string; failed: number; onAnother: () => void }) {
  const t = useTranslations("ProjectRequest");
  const contact = useContactPhone();
  return (
    <div className="space-y-5" role="status">
      <div className="neu-inset flex items-start gap-4 p-6">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-cobalt shadow-neu-sm">
          <CheckCircle2 className="h-6 w-6 text-white" strokeWidth={1.5} />
        </span>
        <div className="space-y-1.5">
          <p className="text-base font-bold text-heading">{t("successTitle")}</p>
          <p className="text-sm leading-relaxed text-body">{t("successBody")}</p>
          {failed > 0 && (
            <p className="text-sm font-medium leading-relaxed text-destructive">
              {t("successFilesFailed", { count: failed })}
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-3">
        <Button asChild size="lg" className="rounded-full">
          <a
            href={whatsappLink(contact, t("whatsappText", { name: name }))}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MessageCircle className="h-4 w-4" />
            {t("successWhatsapp")}
          </a>
        </Button>
        <Button type="button" variant="outline" size="lg" className="rounded-full" onClick={onAnother}>
          {t("another")}
        </Button>
      </div>
    </div>
  );
}
