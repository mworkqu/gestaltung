"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { Loader2, FileBox, X, CheckCircle2 } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { track } from "@/lib/analytics";
import { createClient } from "@/lib/supabase/client";
import { ensureSession, getCurrentUser } from "@/lib/supabase/guest";
import { Turnstile, turnstileActive } from "@/components/turnstile";
import { TURNSTILE_HEADER } from "@/lib/turnstile";
import { takePendingUpload } from "@/lib/design/pending-upload";
import {
  ACCEPT_ATTR,
  ACCEPT_EXTENSIONS,
  CAD_BUCKET,
  EXT_ALIASES,
  MAX_FILE_BYTES,
  QUOTE_BUCKET,
} from "@/lib/design/constants";
import { isValidPhone } from "@/lib/phone";


function extOf(name: string) {
  return name.split(".").pop()?.toLowerCase() ?? "";
}
function sanitize(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_");
}

type Done = "sent" | "sent_large" | "sent_nofile" | null;

// turnstileEnabled (P2-08): with the switch on and no session yet, the widget's
// token goes to ensureSession() (anonymous sign-in for the project). If that
// still fails the request falls back to the plain quote upload, as before — the
// lead is never lost. Switch off = no widget, exactly as before.
export function QuoteRequest({ turnstileEnabled = false }: { turnstileEnabled?: boolean }) {
  const t = useTranslations("R.part");
  const tPhone = useTranslations("Phone");
  const locale = useLocale();
  const inputRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Field-level errors, shown under the field they belong to. A failed check
  // never clears what was typed.
  const [fileError, setFileError] = useState<string | null>(null);
  const [contactError, setContactError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState<Done>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  // Guests (anonymous sessions) cannot come back to the project, so only a real account gets the link.
  const [canOpenProject, setCanOpenProject] = useState(false);
  const [reference, setReference] = useState<string | null>(null);
  const [sentFileName, setSentFileName] = useState("");
  const [needsCheck, setNeedsCheck] = useState(false);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);
  // Latest widget token, readable from inside handleSubmit after awaits.
  const captchaRef = useRef<string | null>(null);
  // The server demands a token from everyone but a signed-in, non-guest account.
  useEffect(() => {
    if (!turnstileActive(turnstileEnabled)) return;
    void getCurrentUser().then((u) => setNeedsCheck(!u || u.is_anonymous === true));
  }, [turnstileEnabled]);

  // A token is single-use and ensureSession() may already have spent ours on
  // the anonymous sign-in, so /api/design-quote gets the widget's next one.
  async function freshCaptchaToken(): Promise<string | null> {
    if (!needsCheck || !turnstileActive(turnstileEnabled)) return null;
    for (let i = 0; i < 50 && !captchaRef.current; i++) {
      await new Promise((r) => setTimeout(r, 200));
    }
    return captchaRef.current;
  }

  // Pick up the file the homepage dropzone handed off (client-only).
  useEffect(() => {
    const pending = takePendingUpload();
    if (pending) setFile(pending);
  }, []);

  function pickFile(f: File | undefined) {
    if (!f) return;
    if (!ACCEPT_EXTENSIONS.includes(extOf(f.name))) {
      setFileError(t("qErrorType"));
      return;
    }
    if (f.size > MAX_FILE_BYTES) {
      setFileError(t("qErrorTooLarge"));
      return;
    }
    setFileError(null);
    setError(null);
    setFile(f);
  }

  // Email or phone, at least one. Returns the message to show, or null.
  function contactProblem(nextEmail: string, nextPhone: string): string | null {
    if (!nextEmail.trim() && !nextPhone.trim()) return t("qErrorContact");
    if (nextPhone.trim() && !isValidPhone(nextPhone)) return tPhone("invalid");
    return null;
  }

  // Checked when a contact field loses focus, unless focus is only moving to
  // the other contact field (the visitor is still filling them in).
  function onContactBlur(e: React.FocusEvent<HTMLInputElement>) {
    const to = e.relatedTarget as Node | null;
    if (to && (to === emailRef.current || to === phoneRef.current)) return;
    setContactError(contactProblem(email, phone));
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    // The file is optional; only a way to reach you is required.
    const cErr = contactProblem(email, phone);
    setContactError(cErr);
    if (cErr) {
      (!email.trim() && phone.trim() ? phoneRef : emailRef).current?.focus();
      return;
    }

    setLoading(true);
    try {
      // Upload the file straight from the browser to Storage (up to 50 MB,
      // bypassing Vercel's request-body limit). Best-effort: if it fails, we
      // still capture the lead and ask the visitor to send the file separately.
      // Project spine (audit #11, owner decision 2a): the request becomes a
      // project with the file attached, so the customer can follow it up and
      // it sits beside everything else they make. If that fails we fall back
      // to the plain quote upload — the lead is never lost.
      let storagePath: string | null = null;
      let bucket: "cad" | "quote" = "quote";
      let newProject: string | null = null;
      let signedIn = false;
      try {
        let user: Awaited<ReturnType<typeof ensureSession>>;
        try {
          user = await ensureSession({ captchaToken: captcha });
        } finally {
          // Single-use token: a retry needs a fresh one.
          if (captcha) {
            captchaRef.current = null;
            setCaptchaReset((k) => k + 1);
          }
        }
        signedIn = user.is_anonymous !== true;
        const supabase = createClient();
        const title = (file?.name.replace(/\.[^.]+$/, "") || name.trim() || t("qProjectName")).slice(0, 120);
        const { data: proj, error: projErr } = await supabase
          .from("projects")
          .insert({ user_id: user.id, name: title, brief: message.trim() || null })
          .select("id")
          .single();
        if (projErr) throw projErr;
        newProject = proj.id as string;
        track("project_created", { method: "quote" });
        const ext = file ? EXT_ALIASES[extOf(file.name)] : undefined;
        if (file && ext) {
          const path = `${user.id}/${newProject}/${crypto.randomUUID()}-${sanitize(file.name)}`;
          const { error: upErr } = await supabase.storage.from(CAD_BUCKET).upload(path, file);
          if (!upErr) {
            await supabase.from("project_files").insert({
              project_id: newProject,
              storage_path: path,
              file_name: file.name,
              file_ext: ext,
              size_bytes: file.size,
            });
            storagePath = path;
            bucket = "cad";
          }
        }
      } catch {
        newProject = null;
      }
      if (file && !storagePath) {
        try {
          const supabase = createClient();
          const path = `${crypto.randomUUID()}/${sanitize(file.name)}`;
          const { error: upErr } = await supabase.storage
            .from(QUOTE_BUCKET)
            .upload(path, file, { upsert: false });
          if (!upErr) storagePath = path;
        } catch {
          storagePath = null;
        }
      }

      const apiToken = await freshCaptchaToken();
      const res = await fetch("/api/design-quote", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(apiToken ? { [TURNSTILE_HEADER]: apiToken } : {}) },
        body: JSON.stringify({
          locale,
          email: email.trim(),
          phone: phone.trim(),
          name: name.trim(),
          message: message.trim(),
          file_name: file?.name ?? "",
          file_size: file?.size ?? 0,
          storage_path: storagePath,
          bucket,
          project_id: newProject,
        }),
      });
      if (!res.ok) {
        setError(t("qErrorGeneric"));
        setLoading(false);
        return;
      }
      // "sent" = file safely stored; "sent_large" = had a file but upload
      // failed (ask them to send it another way); "sent_nofile" = no file.
      setProjectId(newProject);
      setCanOpenProject(signedIn && Boolean(newProject));
      try {
        const sent = (await res.json()) as { reference?: string; file_name?: string };
        setReference(typeof sent.reference === "string" ? sent.reference : null);
        setSentFileName(typeof sent.file_name === "string" && sent.file_name ? sent.file_name : file?.name ?? "");
      } catch {
        setReference(null);
        setSentFileName(file?.name ?? "");
      }
      if (phone.trim()) track("phone_captured", { where: "quote" });
      setDone(!file ? "sent_nofile" : storagePath ? "sent" : "sent_large");
    } catch {
      setError(t("qErrorGeneric"));
      setLoading(false);
    }
  }

  if (done) {
    return (
      <div className="g-card flex flex-col items-center gap-3 p-8 text-center">
        <CheckCircle2 className="h-11 w-11 text-signal" strokeWidth={1.6} aria-hidden />
        <h2 className="g-h2">{t("qSuccessTitle")}</h2>
        <p className="g-muted max-w-md">
          {done === "sent_large" ? t("qSuccessLarge", { file: file?.name ?? "" }) : t("qSuccessBody")}
        </p>
        <dl className="mt-2 w-full max-w-md space-y-2 rounded-[10px] bg-canvas p-4 text-start text-sm">
          {reference && (
            <div className="flex flex-wrap justify-between gap-x-4">
              <dt className="text-steel">{t("qReference")}</dt>
              <dd className="font-semibold text-navy" dir="ltr">{reference}</dd>
            </div>
          )}
          <div className="flex flex-wrap justify-between gap-x-4">
            <dt className="text-steel">{t("qFile")}</dt>
            <dd className="min-w-0 break-all font-semibold text-navy" dir="ltr">
              {sentFileName || t("qNoFileName")}
            </dd>
          </div>
        </dl>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
          {projectId && canOpenProject ? (
            <Link href={`/projects/${projectId}`} className="g-btn-primary">
              {t("qOpenProject")}
            </Link>
          ) : (
            <Link href="/" className="g-btn-primary">
              {t("qBackHome")}
            </Link>
          )}
          <button
            type="button"
            className="g-btn-secondary"
            onClick={() => {
              setFile(null);
              setEmail("");
              setPhone("");
              setName("");
              setMessage("");
              setReference(null);
              setSentFileName("");
              setDone(null);
            }}
          >
            {t("qNewRequest")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="g-card flex flex-col gap-6 p-6 sm:p-8">
      {/* File summary */}
      <div className="flex flex-col gap-2">
        <span className="g-label mb-0">{t("qFileLabel")}</span>
        {file ? (
          <div className="flex min-h-12 items-center gap-3 rounded-[10px] border border-line bg-canvas px-3.5 py-2">
            <FileBox className="h-5 w-5 shrink-0 text-signal" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-navy" dir="ltr">
              {file.name}
            </span>
            <span className="shrink-0 text-sm tabular-nums text-steel" dir="ltr">
              {(file.size / 1024 / 1024).toFixed(2)} MB
            </span>
            <button
              type="button"
              onClick={() => setFile(null)}
              aria-label={t("qFileChange")}
              className="-me-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-steel hover:text-navy"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => inputRef.current?.click()} className="g-btn-secondary self-start">
            {t("qFileChoose")}
          </button>
        )}
        <p className="g-muted text-sm">{t("qFileHint")}</p>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT_ATTR}
          aria-label={t("qFileChoose")}
          tabIndex={-1}
          onChange={(e) => {
            pickFile(e.target.files?.[0]);
            e.target.value = "";
          }}
          className="sr-only"
        />
        {fileError && (
          <p role="alert" className="text-sm font-medium text-red-600">
            {fileError}
          </p>
        )}
      </div>

      {/* Contact */}
      <div className="flex flex-col gap-2">
        <span className="g-label mb-0">{t("qContactLabel")}</span>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <input
            ref={emailRef}
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (contactError) setContactError(contactProblem(e.target.value, phone));
            }}
            onBlur={onContactBlur}
            placeholder={t("qEmailPlaceholder")}
            aria-label={t("qEmail")}
            aria-invalid={contactError ? true : undefined}
            aria-describedby="q-contact-msg"
            className="g-input"
            dir="ltr"
          />
          <input
            ref={phoneRef}
            type="tel"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              if (contactError) setContactError(contactProblem(email, e.target.value));
            }}
            onBlur={onContactBlur}
            placeholder={t("qPhonePlaceholder")}
            aria-label={t("qPhone")}
            aria-invalid={contactError ? true : undefined}
            aria-describedby="q-contact-msg"
            className="g-input"
            dir="ltr"
          />
        </div>
        {contactError ? (
          <p id="q-contact-msg" role="alert" className="text-sm font-medium text-red-600">
            {contactError}
          </p>
        ) : (
          <p id="q-contact-msg" className="g-muted text-sm">
            {t("qContactHint")}
          </p>
        )}
      </div>

      <div>
        <label htmlFor="q-name" className="g-label">
          {t("qName")}
        </label>
        <input
          id="q-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("qNamePlaceholder")}
          className="g-input"
        />
      </div>

      <div>
        <label htmlFor="q-message" className="g-label">
          {t("qMessage")}
        </label>
        <textarea
          id="q-message"
          rows={3}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={t("qMessagePlaceholder")}
          className="g-input resize-y"
        />
      </div>

      {needsCheck && (
        <Turnstile
          enabled={turnstileEnabled}
          onToken={(tok) => {
            captchaRef.current = tok;
            setCaptcha(tok);
          }}
          resetKey={captchaReset}
          action="quote"
        />
      )}

      {error && (
        <p role="alert" className="text-sm font-medium text-red-600">
          {error}
        </p>
      )}

      <button type="submit" disabled={loading} className="g-btn-primary self-start">
        {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
        {loading ? t("qSending") : t("qSubmit")}
      </button>
    </form>
  );
}
