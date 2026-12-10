// The engineering concept as the client sees it (approved Concept mockup), in
// the mockup's order: header, the problem, the 3D model (or a picture) beside
// "What you get" and the work plan, the wiring, the parts list beside "How it
// works" and the key dimensions, then the questions. Used by /concept/example
// and /concept/<token>; the questions block arrives as `questions` because the
// example and a real concept answer them differently. Server component.

import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { ArrowRight, Check } from "lucide-react";

import { CircuitDiagram, WiringLegend } from "@/components/concept/circuit-diagram";
import { ConceptModel } from "@/components/concept/concept-model";
import { RobotPoster } from "@/components/three/robot-stage";
import { layoutCircuit } from "@/lib/concept/circuit";
import type { ConceptView as ConceptData } from "@/lib/concept/schema";
import type { Locale } from "@/lib/locale";
import { cn } from "@/lib/utils";

const fmtCm = (n: number) => String(Math.round(n * 10) / 10);

export async function ConceptView({
  data,
  locale,
  example,
  questions,
}: {
  data: ConceptData;
  locale: Locale;
  example: boolean;
  questions: ReactNode;
}) {
  const t = await getTranslations({ locale, namespace: "R.concept" });
  const rtl = locale === "ar";
  const layout = layoutCircuit(data.blocks);
  const dims = (
    [
      ["length", data.dimensions.length_cm],
      ["width", data.dimensions.width_cm],
      ["height", data.dimensions.height_cm],
    ] as const
  ).filter((d): d is readonly ["length" | "width" | "height", number] => d[1] !== null);
  const hasModel = data.model === "robot" || !!data.imageUrl;
  const hasSide = data.deliverables.length > 0 || data.plan.length > 0;

  return (
    <div className="g-container flex flex-col gap-7 pb-16 pt-9" data-testid="concept-view">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-sm font-semibold text-signal">{t(example ? "kickerExample" : "kicker")}</span>
          <h1 className="g-h1 break-words">{data.title}</h1>
        </div>
        <span className="g-pill text-sm">{t("step")}</span>
      </div>

      <section className="g-card grid gap-[18px] px-6 py-5 sm:grid-cols-3" aria-label={t("problem")}>
        {(
          [
            ["problem", data.problem.problem],
            ["whoWhere", data.problem.who_where],
            ["success", data.problem.success],
          ] as const
        ).map(([k, v]) => (
          <div key={k}>
            <div className="text-[13px] font-semibold text-signal">{t(k)}</div>
            <p className="mt-1 text-[15px] text-navy">{v}</p>
          </div>
        ))}
      </section>

      {(hasModel || hasSide) && (
        <div className="flex flex-wrap gap-6">
          {hasModel && (
            <div className="g-card min-w-0 flex-[1_1_520px] p-3">
              {data.model === "robot" ? (
                <ConceptModel
                  lang={rtl ? "ar" : "en"}
                  poster={<RobotPoster sizes="(min-width: 1024px) 640px, calc(100vw - 72px)" />}
                  labels={{
                    label: t("modelLabel"),
                    hint: t("modelHint"),
                    view: t("view"),
                    assembled: t("assembled"),
                    exploded: t("exploded"),
                    openUp: t("openUp"),
                  }}
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- an engineer's https picture of any size; this project does not use next/image
                <img
                  src={data.imageUrl!}
                  alt={t("imageAlt")}
                  loading="lazy"
                  decoding="async"
                  className="block h-[320px] w-full rounded-[14px] bg-well object-contain sm:h-[480px]"
                />
              )}
            </div>
          )}
          {hasSide && (
            <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-5">
              {data.deliverables.length > 0 && (
                <section className="g-card flex flex-col gap-3 p-6">
                  <h2 className="g-h3 text-xl">{t("whatYouGet")}</h2>
                  <ul className="flex flex-col gap-2.5">
                    {data.deliverables.map((d, i) => (
                      <li key={i} className="flex items-start gap-2.5 text-navy">
                        <Check className="mt-0.5 h-[18px] w-[18px] shrink-0 text-signal" strokeWidth={2.5} aria-hidden />
                        <span>{d}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {data.plan.length > 0 && (
                <section className="g-card flex flex-col gap-3.5 p-6">
                  <h2 className="g-h3 text-xl">{t("workPlan")}</h2>
                  <ol className="flex flex-wrap gap-3">
                    {data.plan.map((r, i) => (
                      <li key={i} className={cn("flex-[1_1_140px] border-t-4 pt-2.5", i === 0 ? "border-signal" : "border-line")}>
                        <div className="font-semibold text-navy">{r.phase}</div>
                        {r.week && <div className="text-sm text-steel">{t("week", { week: r.week })}</div>}
                      </li>
                    ))}
                  </ol>
                </section>
              )}
            </div>
          )}
        </div>
      )}

      {layout && (
        <section className="g-card flex flex-col gap-3.5 p-6" aria-labelledby="wiring-heading">
          <div className="flex flex-wrap items-baseline justify-between gap-2.5">
            <h2 id="wiring-heading" className="g-h3 text-xl">
              {t("wiring")}
            </h2>
            <WiringLegend
              labels={{ title: t("wiring"), aria: t("wiringLabel"), power: t("wirePower"), ground: t("wireGround"), signal: t("wireSignal"), data: t("wireData") }}
            />
          </div>
          <CircuitDiagram
            layout={layout}
            rtl={rtl}
            labels={{ title: t("wiring"), aria: t("wiringLabel"), power: t("wirePower"), ground: t("wireGround"), signal: t("wireSignal"), data: t("wireData") }}
          />
        </section>
      )}

      {(data.parts.length > 0 || data.flow.length > 0 || dims.length > 0) && (
        <div className="flex flex-wrap items-start gap-6">
          {data.parts.length > 0 && (
            <section className="g-card flex min-w-0 flex-[1_1_460px] flex-col gap-4 p-6">
              <h2 className="g-h3 text-xl">{t("parts")}</h2>
              {data.parts.map((g) => (
                <div key={g.group} className="flex flex-col gap-1">
                  <h3 className="text-[15px] font-bold text-signal">{t(`group_${g.group}`)}</h3>
                  <ul>
                    {g.items.map((p, i) => (
                      <li key={i} className="flex justify-between gap-3 border-b border-line py-2 text-[15px] text-navy">
                        <span>{p.name}</span>
                        <span className="tabular-nums text-steel" dir="ltr">
                          ×{p.qty}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          )}
          {(data.flow.length > 0 || dims.length > 0) && (
            <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-6">
              {data.flow.length > 0 && (
                <section className="g-card flex flex-col gap-3.5 p-6">
                  <h2 className="g-h3 text-xl">{t("howItWorks")}</h2>
                  <ol className="flex flex-wrap items-center gap-2">
                    {data.flow.map((f, i) => (
                      <li key={i} className="flex items-center gap-2">
                        <span
                          className={cn(
                            "px-3.5 py-2.5 text-sm font-semibold text-navy",
                            f.decision ? "rounded-full border-[1.5px] border-signal bg-tint" : "rounded-[10px] border border-[#B8C4D4] bg-white",
                          )}
                        >
                          {f.label}
                          {f.decision && <span className="sr-only"> ({t("decision")})</span>}
                        </span>
                        {i < data.flow.length - 1 && <ArrowRight className="h-4 w-4 text-steel rtl:-scale-x-100" aria-hidden />}
                      </li>
                    ))}
                  </ol>
                </section>
              )}
              {dims.length > 0 && (
                <section className="g-card flex flex-col gap-3 p-6">
                  <h2 className="g-h3 text-xl">{t("dimensions")}</h2>
                  <dl className="grid grid-cols-3 gap-2.5 text-center">
                    {dims.map(([k, v]) => (
                      <div key={k} className="flex flex-col-reverse rounded-[10px] bg-canvas p-3.5">
                        <dt className="text-[13px] text-steel">{t(k)}</dt>
                        <dd className="text-[22px] font-bold text-navy">{t("cm", { n: fmtCm(v) })}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              )}
            </div>
          )}
        </div>
      )}

      {questions}
    </div>
  );
}
