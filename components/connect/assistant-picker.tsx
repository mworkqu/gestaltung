"use client";

// The assistant picker on /connect: choose Claude, ChatGPT or Gemini and get
// the steps for that one. Client-side state on purpose — a public page stays
// static/ISR, so the choice must never reach the server as a query parameter.
//
// Each assistant carries a `status` that decides the banner above its steps:
//   ok      — every tool works, including sending a project
//   limited — the assistant connects but cannot run our write tools
//   no      — this plan cannot add a custom connector at all
// A visitor on a plan that cannot do it has to learn that before the steps,
// not after following them.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy, Info, TriangleAlert, XCircle } from "lucide-react";

import { cn } from "@/lib/utils";

type Status = "ok" | "limited" | "no";
type AssistantId = "claude" | "chatgpt" | "gemini";

const ASSISTANTS: { id: AssistantId; status: Status; steps: number; notes: number }[] = [
  { id: "claude", status: "ok", steps: 4, notes: 2 },
  { id: "chatgpt", status: "limited", steps: 4, notes: 2 },
  { id: "gemini", status: "no", steps: 4, notes: 2 },
];

const STATUS_STYLE: Record<Status, { tile: string; icon: typeof Info; iconClass: string }> = {
  ok: { tile: "border-s-4 border-s-cobalt", icon: Check, iconClass: "text-cobalt" },
  limited: { tile: "border-s-4 border-s-amber-500", icon: TriangleAlert, iconClass: "text-amber-500" },
  no: { tile: "border-s-4 border-s-rose-500", icon: XCircle, iconClass: "text-rose-500" },
};

export function AssistantPicker({ mcpUrl }: { mcpUrl: string }) {
  const t = useTranslations("Connect");
  const [active, setActive] = useState<AssistantId>("claude");
  const [copied, setCopied] = useState(false);

  const current = ASSISTANTS.find((a) => a.id === active) ?? ASSISTANTS[0];
  const StatusIcon = STATUS_STYLE[current.status].icon;

  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(mcpUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked (private window, no permission): the address is on
      // screen anyway, so there is nothing to recover from.
    }
  }

  return (
    <div className="space-y-6">
      {/* The address, once, where every set of steps can reach it. */}
      <div className="tile space-y-3">
        <p className="kicker text-mutedtext">{t("urlLabel")}</p>
        <div className="flex flex-wrap items-center gap-3">
          <code className="min-w-0 flex-1 break-all rounded-xl bg-surface px-4 py-3 font-mono text-sm text-heading shadow-neu-sm">
            {mcpUrl}
          </code>
          <button
            type="button"
            onClick={copyUrl}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-panel px-5 text-sm font-semibold text-heading shadow-neu-sm hover:text-cobalt"
          >
            {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
            {copied ? t("copied") : t("copy")}
          </button>
        </div>
      </div>

      {/* Picker */}
      <div>
        <p className="kicker mb-3 text-mutedtext">{t("pickLabel")}</p>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label={t("pickLabel")}>
          {ASSISTANTS.map((a) => (
            <button
              key={a.id}
              type="button"
              role="tab"
              id={`tab-${a.id}`}
              aria-selected={active === a.id}
              aria-controls={`panel-${a.id}`}
              onClick={() => setActive(a.id)}
              className={cn(
                "min-h-11 rounded-full px-5 text-sm font-semibold shadow-neu-sm",
                active === a.id ? "bg-cobalt text-white" : "bg-panel text-heading hover:text-cobalt",
              )}
            >
              {t(`${a.id}Name`)}
            </button>
          ))}
        </div>
      </div>

      {/* Steps for the chosen assistant */}
      <div
        role="tabpanel"
        id={`panel-${current.id}`}
        aria-labelledby={`tab-${current.id}`}
        className="space-y-5"
      >
        <div className={cn("tile flex items-start gap-3", STATUS_STYLE[current.status].tile)}>
          <StatusIcon
            className={cn("mt-0.5 h-5 w-5 shrink-0", STATUS_STYLE[current.status].iconClass)}
            strokeWidth={1.75}
            aria-hidden
          />
          <div className="min-w-0 space-y-1">
            <p className="title-card">{t(`${current.id}AvailTitle`)}</p>
            <p className="text-sm leading-relaxed text-body">{t(`${current.id}Avail`)}</p>
          </div>
        </div>

        <ol className="space-y-3">
          {Array.from({ length: current.steps }, (_, i) => (
            <li key={i} className="tile flex items-start gap-4">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-surface font-mono text-xs font-medium text-cobalt shadow-neu-sm">
                {String(i + 1).padStart(2, "0")}
              </span>
              <p className="min-w-0 pt-1 text-sm leading-relaxed text-body">{t(`${current.id}Step${i + 1}`)}</p>
            </li>
          ))}
        </ol>

        <ul className="space-y-2">
          {Array.from({ length: current.notes }, (_, i) => (
            <li key={i} className="flex items-start gap-2 text-sm leading-relaxed text-mutedtext">
              <Info className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden />
              <span className="min-w-0">{t(`${current.id}Note${i + 1}`)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
