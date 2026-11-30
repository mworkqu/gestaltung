"use client";

// Step 3 · Your wiring. "Draw my wiring" → POST /api/studio/wiring (our rules,
// no AI; every circuit costs 1 wiring credit exactly like the client
// workspace: "(1 credit)", "(free)" only when the DB says the step costs
// nothing; 401/402 → the same AccessNote). The result is the schematic SVG we
// generate ourselves (renderSchematicSVG escapes every text), shown in a
// zoomable, left-to-right frame, plus the summary line and the plain checks.

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { AlertCircle, CheckCircle2, Download, Loader2 } from "lucide-react";

import { AccessNote } from "@/components/credits/access-note";
import { track } from "@/lib/analytics";
import { creditsChanged, useCanUse } from "@/lib/credits/client/use-credits";
import { buildConnections } from "@/lib/studio/connections";
import { downloadBlob, exportSVG } from "@/lib/studio/download";
import { useStudioLibrary } from "../StudioLibraryProvider";
import { STEP_ACCENT } from "@/lib/studio/palette";
type Schematic = typeof import("@/lib/studio/schematic");
import type { StudioDoc } from "@/lib/studio/schema";
import { fileSlug } from "@/lib/studio/client/steps";
import type { StudioCtx } from "../studio-ctx";
import { Bar, linkCls, MainButton, Problem, StepFrame } from "../ui";
import { accessReason, problemKey } from "./problem";

const accent = STEP_ACCENT.wiring;

// The four views (and the wire list behind them) load on demand: the Studio's first load stays small.
const WiringViews = dynamic(() => import("./wiring/WiringViews").then((m) => m.WiringViews), {
  ssr: false,
  loading: () => <WiringViewsSkeleton />,
});

/** Same size as the tab bar + drawing frame, so nothing jumps when the views arrive. */
function WiringViewsSkeleton() {
  return (
    <div className="space-y-3" role="status" aria-busy="true" data-testid="studio-wiring-views-skeleton">
      <Bar className="h-[52px] w-full rounded-full" />
      <Bar className="h-[min(60dvh,560px)] w-full rounded-[20px]" />
    </div>
  );
}

export function WiringStep({
  ctx,
  doc,
  beforeServer,
  onWiring,
  onNext,
  focusId,
  onTicks,
  onShowInCode,
}: {
  ctx: StudioCtx;
  doc: StudioDoc;
  beforeServer: () => Promise<void>;
  onWiring: (
    w: { components: StudioDoc["components"]; netlist: StudioDoc["netlist"]; checks: StudioDoc["checks"] },
    serverVersion: number | null,
  ) => void;
  onNext: () => void;
  /** P5-17: a wire to open selected ("Show in wiring" from the Code step). */
  focusId?: string | null;
  /** P5-17: pin-list ticks (saved on the doc). */
  onTicks: (ticks: string[]) => void;
  /** P5-17: open the Code step at the lines that use this wire. */
  onShowInCode?: (id: string) => void;
}) {
  const { getPart } = useStudioLibrary();
  const t = useTranslations("Studio");
  const { locale } = ctx;
  const access = useCanUse("wiring", ctx.api.mode === "live" ? ctx.projectId : null);
  const free = access?.cost === "none";
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);

  const drawn = doc.checks.length > 0 && doc.netlist.nets.length > 0;

  // The schematic drawing code (and the wire list it colours from) loads once there is a circuit to draw.
  const [sch, setSch] = useState<Schematic | null>(null);
  useEffect(() => {
    if (!drawn || sch) return;
    let live = true;
    void import("@/lib/studio/schematic").then((m) => {
      if (live) setSch(m);
    });
    return () => {
      live = false;
    };
  }, [drawn, sch]);

  const svg = useMemo(() => {
    if (!drawn || !sch) return "";
    try {
      // The same wires the other three views draw (WiringViewsProvider builds them the same way).
      const connections = buildConnections(doc.components, doc.netlist.nets, getPart, doc.spec);
      return sch.renderSchematicSVG(doc.components, doc.netlist.nets, getPart, { locale, title: doc.spec.name, connections });
    } catch {
      return "";
    }
  }, [drawn, sch, doc.components, doc.netlist.nets, doc.spec, locale, getPart]);
  const summary = useMemo(() => {
    if (!sch) return "";
    try {
      return sch.summaryLine(doc.spec, doc.components, getPart, locale);
    } catch {
      return "";
    }
  }, [sch, doc.spec, doc.components, locale, getPart]);

  async function draw() {
    setProblem(null);
    setBlocked(null);
    if (access && !access.allowed && access.reason) {
      setBlocked(access.reason);
      track("circuit_generated", { cost: "blocked" });
      return;
    }
    setBusy(true);
    await beforeServer();
    const r = await ctx.api.wiring(doc.spec, doc.components, locale);
    setBusy(false);
    if (!r.ok) {
      const reason = accessReason(r);
      if (reason) {
        setBlocked(reason);
        track("circuit_generated", { cost: "blocked" });
      } else setProblem(t(problemKey(r)));
      return;
    }
    track("circuit_generated", { cost: "credit" });
    creditsChanged();
    onWiring(r.data, r.data.docVersion);
  }

  function download() {
    if (svg) downloadBlob(`${fileSlug(ctx.projectName)}-wiring.svg`, exportSVG(svg), "image/svg+xml");
  }

  const drawLabel = free ? t("wiringDrawFree") : t("wiringDrawCredit");

  return (
    <StepFrame
      step="wiring"
      n={ctx.n("wiring")}
      title={t("title_wiring")}
      headline={t("headline_wiring")}
      intro={t("intro_wiring")}
      footer={
        drawn ? (
          <MainButton onClick={onNext}>{t("next")}</MainButton>
        ) : (
          <MainButton onClick={() => void draw()} disabled={busy || doc.components.length === 0}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {busy ? t("wiringDrawing") : drawLabel}
          </MainButton>
        )
      }
      secondary={
        drawn && svg ? (
          <button type="button" className={linkCls} onClick={download}>
            <Download className="h-4 w-4" strokeWidth={1.75} aria-hidden />
            {t("downloadSvg")}
          </button>
        ) : null
      }
    >
      {doc.components.length === 0 && <p className="text-sm text-mutedtext">{t("wiringNeedParts")}</p>}

      {!drawn && doc.components.length > 0 && !busy && (
        <div
          aria-hidden
          className="relative h-48 overflow-hidden rounded-[24px] shadow-neu-inset sm:h-64"
          style={{ background: `radial-gradient(circle at 30% 20%, ${accent.soft}, #eef2f7 70%)` }}
        >
          <WirePreview />
        </div>
      )}

      {((!drawn && busy) || (drawn && !sch)) && <WiringSkeleton label={t("wiringDrawing")} />}

      {drawn && svg && (
        <div className="space-y-3 motion-safe:animate-rise">
          {summary && (
            <p className="text-sm font-semibold" style={{ color: accent.ink }} dir="auto">
              {summary}
            </p>
          )}
          <WiringViews
            doc={doc}
            schematicSvg={svg}
            engineer={!!ctx.isAdmin}
            locale={locale}
            focusId={focusId ?? null}
            onTicks={onTicks}
            onShowInCode={onShowInCode}
          />
          {doc.checks.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-sm font-bold text-heading">{t("checksHeading")}</h2>
              <ul className="space-y-1.5">
                {doc.checks.map((c) => (
                  <li key={c.id} className="flex items-start gap-2 text-sm text-heading">
                    {c.ok ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" strokeWidth={1.75} aria-hidden />
                    ) : (
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: accent.ink }} strokeWidth={1.75} aria-hidden />
                    )}
                    <span className="sr-only">{c.ok ? t("checkOkSr") : t("checkFixedSr")}</span>
                    <span>{c.plain}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {problem && <Problem>{problem}</Problem>}
      {blocked && (
        <AccessNote
          reason={blocked}
          step="wiring"
          projectName={ctx.projectName}
          reportHref={ctx.api.mode === "mock" ? "/e2e-fixtures/idea-summary?view=offer" : `/projects/${ctx.projectId}/report`}
        />
      )}
    </StepFrame>
  );
}

/** A quiet wiring sketch before the real one is drawn. */
function WirePreview() {
  const lines = ["#dc2626", "#1c2434", "#0e59c5", "#0ea5a4", "#f59e0b"];
  return (
    <svg viewBox="0 0 400 200" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
      <rect x="150" y="60" width="100" height="80" rx="12" fill="#fff" stroke="#c9d3df" />
      {lines.map((c, i) => (
        <g key={c} stroke={c} strokeWidth="3" fill="none" strokeLinecap="round" opacity="0.55">
          <path d={`M150 ${75 + i * 12} H${90 - i * 6} V${30 + i * 30} H40`} strokeDasharray="6 8" />
          <path d={`M250 ${75 + i * 12} H${310 + i * 6} V${170 - i * 30} H360`} strokeDasharray="6 8" />
        </g>
      ))}
      {[0, 1, 2, 3, 4].map((i) => (
        <circle key={i} cx="40" cy={30 + i * 30} r="6" fill={STEP_ACCENT.wiring.base} opacity="0.5" />
      ))}
    </svg>
  );
}

/** While the circuit is drawn: the summary line, the diagram frame and the check lines, as grey shapes. */
function WiringSkeleton({ label }: { label: string }) {
  return (
    <div className="space-y-3" role="status" aria-busy="true" data-testid="studio-wiring-skeleton">
      <span className="sr-only">{label}</span>
      <Bar className="h-4 w-3/4" />
      <div className="flex justify-end gap-1.5" aria-hidden>
        {[0, 1, 2].map((i) => (
          <Bar key={i} className="h-11 w-11" />
        ))}
      </div>
      <div aria-hidden className="relative h-56 overflow-hidden rounded-[20px] bg-white shadow-neu-inset sm:h-72" dir="ltr">
        <svg viewBox="0 0 400 200" className="h-full w-full motion-safe:animate-pulse" preserveAspectRatio="xMidYMid meet">
          <rect x="155" y="55" width="90" height="90" rx="10" fill="#e6ebf2" />
          {[0, 1, 2].map((i) => (
            <g key={i}>
              <rect x="30" y={35 + i * 50} width="64" height="34" rx="8" fill="#eef2f7" />
              <path d={`M94 ${52 + i * 50} H155`} stroke="#dfe5ee" strokeWidth="3" strokeLinecap="round" />
              <rect x="306" y={35 + i * 50} width="64" height="34" rx="8" fill="#eef2f7" />
              <path d={`M245 ${52 + i * 50} H306`} stroke="#dfe5ee" strokeWidth="3" strokeLinecap="round" />
            </g>
          ))}
        </svg>
      </div>
      <div className="space-y-2">
        <Bar className="h-3.5 w-28" />
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-2">
            <Bar className="h-4 w-4 shrink-0" />
            <Bar className={i === 1 ? "h-3.5 w-2/3" : "h-3.5 w-4/5"} />
          </div>
        ))}
      </div>
    </div>
  );
}
