"use client";

// The 3D card on a concept: the demo robot with Assembled / Exploded and an
// "Open it up" slider (approved Concept mockup). Every string arrives as a
// prop, so the page needs no client message scope for it.

import { useState, type ReactNode } from "react";

import { RobotStage } from "@/components/three/robot-stage";
import { cn } from "@/lib/utils";

export type ConceptModelLabels = {
  label: string;
  hint: string;
  view: string;
  assembled: string;
  exploded: string;
  openUp: string;
};

export function ConceptModel({ lang, labels, poster }: { lang: "en" | "ar"; labels: ConceptModelLabels; poster: ReactNode }) {
  const [ex, setEx] = useState(60);
  const seg = (on: boolean) =>
    cn(
      "min-h-11 px-[18px] text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-signal",
      on ? "bg-navy text-white" : "bg-white text-steel hover:text-navy",
    );

  return (
    <div className="flex flex-col gap-3.5">
      <RobotStage lang={lang} label={labels.label} hint={labels.hint} poster={poster} explode={ex / 100} className="sm:h-[480px]" />
      <div className="flex flex-wrap items-center gap-3.5">
        <div role="group" aria-label={labels.view} className="flex overflow-hidden rounded-[10px] border border-line">
          <button type="button" aria-pressed={ex < 50} onClick={() => setEx(0)} className={cn(seg(ex < 50), "border-e border-line")}>
            {labels.assembled}
          </button>
          <button type="button" aria-pressed={ex >= 50} onClick={() => setEx(100)} className={seg(ex >= 50)}>
            {labels.exploded}
          </button>
        </div>
        <label className="flex min-h-11 flex-[1_1_200px] items-center gap-2.5 text-sm text-steel">
          {labels.openUp}
          <input
            type="range"
            min={0}
            max={100}
            value={ex}
            onChange={(e) => setEx(Number(e.target.value))}
            className="flex-1 accent-signal"
          />
        </label>
      </div>
    </div>
  );
}
