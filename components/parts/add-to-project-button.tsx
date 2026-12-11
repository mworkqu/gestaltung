"use client";

// "Add to project" on a product page (audit #16). Lists the visitor's own
// projects (RLS: owns_project), adds the product to the chosen one — or bumps
// its quantity if it's already there — and links to that project. A visitor
// with no projects yet can start one here; the product is added to it.

import { useEffect, useId, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, FolderPlus, Loader2 } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { addProductToProject, createProjectNamed, listRecentProjects, type ProjectChoice } from "@/lib/projects/client/add-to-project";
import { ensureSession, getCurrentUser, isGuest } from "@/lib/supabase/guest";
import { isValidPhone } from "@/lib/phone";
import { Button } from "@/components/ui/button";
import { PhoneInput } from "@/components/phone-input";
import { captchaHeaders, guestCaptchaToken } from "@/components/prototyping/guest-captcha";

type Project = ProjectChoice;

export function AddToProjectButton({ partId, partName }: { partId: string; partName: string }) {
  const t = useTranslations("Parts");
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<Project | null>(null);
  const [error, setError] = useState(false);
  const [limit, setLimit] = useState(false);
  const [newName, setNewName] = useState("");
  // A visitor who is not signed in has just made a project: ask (optionally)
  // how to reach them, or nobody can follow it up (the 6 Dec LEGO project).
  const [askContact, setAskContact] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const hintId = useId();

  useEffect(() => {
    if (!open || projects) return;
    getCurrentUser().then(async (user) => {
      if (!user) return setProjects([]);
      setProjects(await listRecentProjects(user.id));
    });
  }, [open, projects]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  async function addTo(project: Project) {
    setBusy(true);
    setError(false);
    const err = await addProductToProject(project.id, partId);
    setBusy(false);
    if (err) return setError(true);
    setAdded(project);
    setOpen(false);
  }

  async function createAndAdd() {
    const name = newName.trim() || partName;
    setBusy(true);
    setError(false);
    try {
      // P2-08: a visitor without a session gets the page's Turnstile dialog
      // (store/[sku] page) when the switch is on; off = as before.
      const user = await ensureSession();
      const data = await createProjectNamed(user.id, name);
      setBusy(false);
      await addTo(data);
      setAskContact(isGuest(user));
    } catch (e) {
      setBusy(false);
      setError(true);
      // 0042: a 4th active project is refused — say why.
      setLimit(String((e as { message?: string })?.message ?? "").includes("project_limit"));
    }
  }

  if (added) {
    return (
      <div className="inline-flex flex-wrap items-center gap-2 text-sm font-medium text-emerald-700">
        <Check className="h-4 w-4" />
        {t("addedToProject")}{" "}
        <Link href={`/projects/${added.id}`} className="font-semibold text-cobalt hover:underline">
          {added.name}
        </Link>
        {askContact && <GuestContact projectId={added.id} projectName={added.name} />}
      </div>
    );
  }

  return (
    <div className="group sm:relative" ref={boxRef}>
      <Button
        type="button"
        variant="outline"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-describedby={hintId}
        className="rounded-full"
      >
        <FolderPlus className="h-4 w-4" />
        {t("addToProject")}
      </Button>
      {/* Tooltip: shown on hover and keyboard focus, read out as the button's description. */}
      <span
        id={hintId}
        role="tooltip"
        className={
          "pointer-events-none absolute start-0 bottom-full z-20 mb-2 hidden w-max max-w-[16rem] sm:block rounded-lg bg-ink px-3 py-1.5 text-xs font-medium text-white opacity-0 shadow-neu-sm transition-opacity group-focus-within:opacity-100 group-hover:opacity-100" +
          (open ? " !opacity-0" : "")
        }
      >
        {t("addToProjectHint")}
      </span>
      {/* Phones: a bottom panel pinned to the screen edges (an anchored 288 px panel could run off a 375 px screen). */}
      {open && (
        <div className="neu z-30 space-y-1 p-2 max-sm:fixed max-sm:inset-x-4 max-sm:bottom-[calc(1rem+env(safe-area-inset-bottom))] max-sm:max-h-[70dvh] max-sm:overflow-y-auto sm:absolute sm:start-0 sm:top-full sm:mt-2 sm:w-72">
          {projects === null ? (
            <p className="flex items-center gap-2 px-3 py-2 text-sm text-mutedtext">
              <Loader2 className="h-4 w-4 animate-spin" />
            </p>
          ) : (
            projects.map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={busy}
                onClick={() => addTo(p)}
                className="block w-full truncate rounded-lg px-3 py-2 text-start text-sm text-heading hover:bg-panel disabled:opacity-60"
              >
                {p.name}
              </button>
            ))
          )}
          <div className="space-y-2 border-t border-borderstrong/40 px-1 pt-2">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={t("newProjectFor", { name: partName.slice(0, 40) })}
              aria-label={t("newProjectName")}
              className="w-full rounded-lg border border-white/60 bg-panel px-3 py-2 text-sm text-heading shadow-neu-inset outline-none placeholder:text-faint"
            />
            <Button type="button" size="sm" disabled={busy} onClick={createAndAdd} className="w-full rounded-lg">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t("startProjectWithPart")}
            </Button>
          </div>
          {error && <p className="px-3 py-1 text-xs font-medium text-destructive">{limit ? t("projectLimit") : t("addToProjectFailed")}</p>}
        </div>
      )}
    </div>
  );
}

/** Optional first name + WhatsApp after a guest's new project; sent as a lead the owner sees. */
function GuestContact({ projectId, projectName }: { projectId: string; projectName: string }) {
  const t = useTranslations("Parts");
  const locale = useLocale();
  const id = useId();
  const [state, setState] = useState<"ask" | "sending" | "sent" | "failed" | "skipped">("ask");

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const phone = String(form.get("phone") ?? "").trim();
    if (!name || !isValidPhone(phone)) return setState("failed");
    setState("sending");
    try {
      const token = await guestCaptchaToken();
      const res = await fetch("/api/store-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...captchaHeaders(token) },
        body: JSON.stringify({
          source: "project_contact",
          name,
          phone,
          locale,
          projectId,
          message: `Started project "${projectName}" (${projectId}) from a product page, not signed in.`,
        }),
      });
      setState(res.ok ? "sent" : "failed");
    } catch {
      setState("failed");
    }
  }

  if (state === "skipped") return null;
  if (state === "sent") return <p className="basis-full text-sm text-emerald-700">{t("guestContactThanks")}</p>;

  return (
    <form onSubmit={onSubmit} className="neu mt-2 basis-full space-y-2 p-3 text-start text-sm font-normal text-body">
      <p className="font-semibold text-heading">{t("guestContactTitle")}</p>
      <p className="text-mutedtext">{t("guestContactBody")}</p>
      <label htmlFor={`${id}-name`} className="sr-only">{t("guestContactName")}</label>
      <input
        id={`${id}-name`}
        name="name"
        required
        maxLength={60}
        autoComplete="given-name"
        placeholder={t("guestContactName")}
        className="w-full rounded-xl border border-white/60 bg-panel px-4 py-3 shadow-neu-inset focus:outline-none focus:ring-2 focus:ring-cobalt/60"
      />
      <label htmlFor={`${id}-phone`} className="sr-only">{t("guestContactPhone")}</label>
      <PhoneInput id={`${id}-phone`} name="phone" placeholder={t("guestContactPhone")} />
      {state === "failed" && <p role="alert" className="text-red-700">{t("guestContactFailed")}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={state === "sending"} className="rounded-full">
          {state === "sending" && <Loader2 className="h-4 w-4 animate-spin" />}
          {t("guestContactSend")}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setState("skipped")} className="rounded-full">
          {t("guestContactSkip")}
        </Button>
      </div>
    </form>
  );
}
