"use client";

// The one thing asked before the free idea summary opens: a WhatsApp number
// (owner decision 2026-11-30). With `knownPhone` the visitor is not asked
// again — the summary unlocks by itself, which also sends the owner report for
// this project (once; /api/projects/summary-unlock is idempotent).
//
// `onUnlocked` exists for the e2e fixture, which has no database.

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { useRouter } from "@/i18n/navigation";
import { PhoneInput } from "@/components/phone-input";
import { track } from "@/lib/analytics";
import { isValidPhone } from "@/lib/phone";

const fieldClass =
  "w-full rounded-xl border border-white/60 bg-panel px-4 py-3 text-sm text-heading shadow-neu-inset transition placeholder:text-faint focus:outline-none focus:ring-2 focus:ring-cobalt/60";

export function SummaryGate({
  projectId,
  knownPhone = false,
  onUnlocked,
}: {
  projectId: string;
  knownPhone?: boolean;
  onUnlocked?: () => void;
}) {
  const t = useTranslations("IdeaSummary");
  const tPhone = useTranslations("Phone");
  const locale = useLocale();
  const router = useRouter();
  const [busy, setBusy] = useState(knownPhone);
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState(!knownPhone);
  const sent = useRef(false);

  async function unlock(fields: { name: string; phone: string; email: string }) {
    setBusy(true);
    setError(null);
    if (onUnlocked) return onUnlocked();
    try {
      const res = await fetch("/api/projects/summary-unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, locale, ...fields }),
      });
      if (res.status === 422) {
        setAsk(true);
        setError(tPhone("invalid"));
        return;
      }
      if (!res.ok) throw new Error("bad status");
      if (fields.phone) track("phone_captured", { where: "idea_summary" });
      router.refresh();
    } catch {
      setAsk(true);
      setError(t("gateError"));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!knownPhone || sent.current) return;
    sent.current = true;
    void unlock({ name: "", phone: "", email: "" });
    // Runs once for a visitor whose number is already on file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [knownPhone]);

  if (!ask) {
    return (
      <div className="container max-w-xl page-stack" data-testid="summary-opening">
        <p className="neu card-pad flex items-center gap-3 text-sm text-body" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {t("gateOpening")}
        </p>
      </div>
    );
  }

  return (
    <div className="container max-w-xl page-stack" data-testid="summary-gate">
      <form
        className="neu card-pad space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const phone = String(data.get("phone") ?? "").trim();
          if (!isValidPhone(phone)) return setError(tPhone("invalid"));
          void unlock({
            name: String(data.get("name") ?? "").trim(),
            phone,
            email: String(data.get("email") ?? "").trim(),
          });
        }}
      >
        <div className="space-y-2">
          <h1 className="title-section">{t("gateTitle")}</h1>
          <p className="text-base leading-relaxed text-body">{t("gateBody")}</p>
        </div>
        <div className="space-y-2">
          <label htmlFor="gate-phone" className="block text-xs font-semibold text-mutedtext">
            {t("gatePhone")}
          </label>
          <PhoneInput id="gate-phone" name="phone" />
        </div>
        <div className="space-y-2">
          <label htmlFor="gate-name" className="block text-xs font-semibold text-mutedtext">
            {t("gateName")}
          </label>
          <input id="gate-name" name="name" maxLength={120} autoComplete="name" className={fieldClass} />
        </div>
        <div className="space-y-2">
          <label htmlFor="gate-email" className="block text-xs font-semibold text-mutedtext">
            {t("gateEmail")}
          </label>
          <input id="gate-email" name="email" type="email" maxLength={160} autoComplete="email" dir="ltr" className={fieldClass} />
        </div>
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-cobalt px-6 py-3 text-sm font-semibold text-white transition hover:bg-cobalt-hover active:scale-[0.98] disabled:opacity-50"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {t("gateCta")}
        </button>
      </form>
    </div>
  );
}
