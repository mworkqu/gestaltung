"use client";

// "Your first chat" on /connect: what to actually DO once the connector is in.
//
// Adding the connector is the easy half. The owner watched people finish that
// step and then sit in front of an empty chat, because nothing on the page told
// them what to type. These cards are that missing half, written for someone who
// has never used a tool-calling assistant: five short steps, three first
// messages they can copy without composing anything, and one card for when the
// assistant ignores the tools.
//
// Client-side only for the clipboard. It lives under the page's `connect`
// scope, the same one the assistant picker uses, so it needs no scope entry.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy, MessageSquarePlus, PencilLine, HelpCircle, Eye, Send } from "lucide-react";

const STEP_ICONS = [MessageSquarePlus, PencilLine, HelpCircle, Eye, Send] as const;
const EXAMPLES = ["try1", "try2", "try3"] as const;

export function FirstChat() {
  const t = useTranslations("Connect");
  const [copied, setCopied] = useState<string | null>(null);

  async function copyExample(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      // Clipboard blocked (private window, no permission): the sentence is on
      // screen and can be typed, so there is nothing to recover from.
    }
  }

  return (
    <div className="space-y-6">
      {/* The five steps of the conversation itself. */}
      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {STEP_ICONS.map((Icon, i) => (
          <li key={i} className="tile flex items-start gap-3">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface text-cobalt shadow-neu-sm"
              aria-hidden
            >
              <Icon className="h-4 w-4" strokeWidth={1.75} />
            </span>
            <div className="min-w-0 space-y-1">
              <h3 className="title-card">
                <span className="font-mono text-xs text-cobalt">{String(i + 1).padStart(2, "0")}</span>{" "}
                {t(`firstStep${i + 1}Title`)}
              </h3>
              <p className="text-sm leading-relaxed text-mutedtext">{t(`firstStep${i + 1}Copy`)}</p>
            </div>
          </li>
        ))}
      </ol>

      {/* Ready-made first messages. Copying one is the whole point: a blank
          chat is where people stop, and nobody should have to word it. */}
      <div className="tile space-y-3">
        <p className="kicker text-mutedtext">{t("tryLabel")}</p>
        <ul className="space-y-2">
          {EXAMPLES.map((key) => {
            const text = t(key);
            return (
              <li key={key} className="flex flex-wrap items-center gap-3">
                <p className="min-w-0 flex-1 rounded-xl bg-surface px-4 py-3 text-sm leading-relaxed text-heading shadow-neu-sm">
                  {text}
                </p>
                <button
                  type="button"
                  onClick={() => copyExample(key, text)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full bg-panel px-5 text-sm font-semibold text-heading shadow-neu-sm hover:text-cobalt"
                >
                  {copied === key ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                  {copied === key ? t("copied") : t("copy")}
                </button>
              </li>
            );
          })}
        </ul>
        <p className="text-xs leading-relaxed text-faint">{t("tryHint")}</p>
      </div>

      {/* When the assistant answers from its own head instead of calling us. */}
      <div className="tile border-s-4 border-s-cobalt space-y-1">
        <h3 className="title-card">{t("stuckTitle")}</h3>
        <p className="text-sm leading-relaxed text-body">{t("stuckCopy")}</p>
      </div>
    </div>
  );
}
