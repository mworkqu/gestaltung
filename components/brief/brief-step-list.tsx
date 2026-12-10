"use client";

import { useTranslations } from "next-intl";
import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * The "Project brief" step list beside the question (desktop only; phones see
 * "Step 2 of 7" above the progress bar instead). The current step is
 * highlighted, done steps are ticked and can be clicked to go back to them.
 */
export function BriefStepList({
  steps,
  step,
  reached,
  done,
  disabled,
  onGo,
}: {
  steps: readonly string[];
  step: number;
  reached: number;
  done: boolean;
  disabled: boolean;
  onGo: (step: number) => void;
}) {
  const t = useTranslations("R.brief");
  return (
    <aside className="hidden flex-col gap-4 lg:flex">
      <p className="text-sm font-semibold text-steel">{t("asideTitle")}</p>
      <p className="text-sm text-steel">{t("asideIntro")}</p>
      <nav aria-label={t("stepsAria")}>
        <ol className="flex flex-col gap-1">
          {steps.map((key, i) => {
            const current = !done && i === step;
            const isDone = done || (i < reached && !current);
            const canGo = !done && !disabled && i <= reached && !current;
            const inner = (
              <>
                <span
                  className={cn(
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-[1.5px] border-current text-xs",
                    isDone && "border-signal bg-signal text-white",
                  )}
                  aria-hidden
                >
                  {isDone ? <Check className="h-3.5 w-3.5" /> : i + 1}
                </span>
                <span>{t(key)}</span>
                {isDone && <span className="sr-only">({t("stepDone")})</span>}
              </>
            );
            const cls = cn(
              "flex min-h-11 w-full items-center gap-2.5 rounded-[10px] px-2 text-start text-[0.9375rem]",
              current ? "bg-tint font-semibold text-navy" : isDone ? "font-medium text-signal" : "text-steel",
            );
            return (
              <li key={key}>
                {canGo ? (
                  <button type="button" onClick={() => onGo(i)} className={cn(cls, "hover:bg-canvas")}>
                    {inner}
                  </button>
                ) : (
                  <span className={cls} aria-current={current ? "step" : undefined}>
                    {inner}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
      <p className="g-card p-4 text-sm text-steel">{t("asideNote")}</p>
    </aside>
  );
}
