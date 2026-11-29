import { getTranslations } from "next-intl/server";
import { ArrowUpRight, Check, MessageCircle, X } from "lucide-react";

import { TestBadge } from "@/components/admin/test-data-toggle";
import { ProjectExportButtons } from "@/components/admin/project-export-buttons";
import { Link } from "@/i18n/navigation";
import type { ProjectOverviewPage } from "@/lib/admin/project-overview-server";
import { asLocale, intlTag } from "@/lib/locale";
import { formatPhoneDisplay, toWhatsAppDigits } from "@/lib/phone";
import type { StepId } from "@/lib/studio/palette";
import { cn } from "@/lib/utils";

// The admin's one-page view of a client's project (/dashboard/projects/<id>):
// the client and how to reach them, then one card per Studio step with what
// the client did there. A step they never reached is greyed out. Server
// components only, no data access: the page loads the data and proves the role.

type T = (key: string, values?: Record<string, string | number>) => string;
/** What every card needs: the texts, the label style and the date format. */
type Ctx = {
  t: T;
  mono: (extra?: string) => string;
  when: (iso: string | null | undefined) => string;
};
type CardProps = { page: ProjectOverviewPage; ctx: Ctx };

function Label({ ctx, children }: { ctx: Ctx; children: React.ReactNode }) {
  return <p className={ctx.mono("text-[10px] text-mutedtext")}>{children}</p>;
}

function Fact({
  ctx,
  label,
  value,
}: {
  ctx: Ctx;
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <Label ctx={ctx}>{label}</Label>
      <p className="mt-1 break-words text-sm text-heading">{value}</p>
    </div>
  );
}

/** One Studio step: greyed out, with one line saying so, when the client never reached it. */
function Card({
  page,
  ctx,
  step,
  n,
  reached,
  children,
}: CardProps & {
  step: StepId;
  n: number;
  reached: boolean;
  children?: React.ReactNode;
}) {
  const { t } = ctx;
  return (
    <section
      className={cn(
        "neu flex min-w-0 flex-col gap-4 p-5 sm:p-6",
        !reached && "opacity-55 grayscale",
      )}
      aria-label={t(`step_${step}`)}
      data-step={step}
      data-reached={reached ? "yes" : "no"}
    >
      <header className="flex flex-wrap items-center gap-3">
        <span
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold shadow-neu-sm",
            reached ? "bg-cobalt text-white" : "bg-surface text-mutedtext",
          )}
          aria-hidden="true"
        >
          {reached ? <Check className="h-4 w-4" /> : n}
        </span>
        <h2 className="text-base font-extrabold text-heading">
          {t(`step_${step}`)}
        </h2>
        {page.overview.lastStep === step && (
          <span className="rounded-full bg-azure/15 px-2.5 py-1 text-[11px] font-semibold text-cobalt">
            {t("lastHere")}
          </span>
        )}
        <span className="ms-auto">
          {reached ? (
            <Link
              href={`/projects/${page.project.id}/studio?step=${step}`}
              target="_blank"
              className="inline-flex min-h-9 items-center gap-1 rounded-full px-3 text-xs font-semibold text-cobalt hover:underline"
            >
              {t("openStep")}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          ) : (
            <span className="text-xs font-semibold text-mutedtext">
              {t("notReached")}
            </span>
          )}
        </span>
      </header>
      {reached ? (
        children
      ) : (
        <p className="text-sm text-mutedtext">{t(`empty_${step}`)}</p>
      )}
    </section>
  );
}

function ClientCard({ page, ctx }: CardProps) {
  const { t, when } = ctx;
  const { project, owner } = page;
  const wa = owner.phone ? toWhatsAppDigits(owner.phone) : null;
  return (
    <>
      {/* The client: who they are and how to reach them. */}
      <section
        className="neu grid grid-cols-1 gap-5 p-5 sm:grid-cols-2 sm:p-6 lg:grid-cols-4"
        aria-label={t("client")}
      >
        <Fact
          ctx={ctx}
          label={t("client")}
          value={
            <>
              <span dir="auto">
                {owner.name ?? (owner.anonymous ? t("guest") : t("unknown"))}
              </span>
              {owner.otherProjects > 0 && (
                <Link
                  href={`/dashboard/projects?user=${owner.id}`}
                  className="ms-2 text-xs font-semibold text-cobalt hover:underline"
                >
                  {t("otherProjects", { count: owner.otherProjects })}
                </Link>
              )}
            </>
          }
        />
        <Fact
          ctx={ctx}
          label={t("contact")}
          value={
            <>
              {owner.phone ? (
                <span dir="ltr">{formatPhoneDisplay(owner.phone)}</span>
              ) : (
                <span className="text-mutedtext">{t("noPhone")}</span>
              )}
              {owner.email && (
                <a
                  href={`mailto:${owner.email}`}
                  dir="ltr"
                  className="block break-all text-cobalt hover:underline"
                >
                  {owner.email}
                </a>
              )}
            </>
          }
        />
        <Fact ctx={ctx} label={t("created")} value={when(project.createdAt)} />
        <Fact
          ctx={ctx}
          label={t("lastActivity")}
          value={when(project.lastActivity)}
        />
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-4">
          {wa ? (
            <a
              href={`https://wa.me/${wa}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-cobalt px-5 text-sm font-semibold text-white hover:bg-cobalt-hover"
            >
              <MessageCircle className="h-4 w-4" />
              {t("whatsapp")}
            </a>
          ) : (
            <span className="text-sm text-mutedtext">{t("noWhatsapp")}</span>
          )}
          <Link
            href={`/projects/${project.id}/studio`}
            target="_blank"
            className="inline-flex min-h-11 items-center gap-1 rounded-full px-4 text-sm font-semibold text-cobalt shadow-neu-sm hover:underline"
          >
            {t("openProject")}
            <ArrowUpRight className="h-4 w-4" />
          </Link>
          <span className="ms-auto">
            <ProjectExportButtons projectId={project.id} />
          </span>
        </div>
      </section>
    </>
  );
}

function IdeaCard({ page, ctx }: CardProps) {
  const { t } = ctx;
  const { overview: o } = page;
  return (
    <>
      <Card page={page} ctx={ctx} step="idea" n={1} reached={o.idea.reached}>
        {o.idea.written && (
          <div>
            <Label ctx={ctx}>{t("ideaWritten")}</Label>
            <p
              className="mt-1 whitespace-pre-wrap break-words rounded-xl bg-panel p-3 text-sm leading-relaxed text-heading shadow-neu-inset"
              dir="auto"
            >
              {o.idea.written}
            </p>
          </div>
        )}
        {(o.idea.oneLine || o.idea.goal || o.idea.howItWorks) && (
          <div>
            <Label ctx={ctx}>{t("ideaUnderstood")}</Label>
            <div
              className="mt-1 space-y-1 text-sm leading-relaxed text-body"
              dir="auto"
            >
              {o.idea.oneLine && (
                <p className="font-semibold text-heading">{o.idea.oneLine}</p>
              )}
              {o.idea.goal && <p>{o.idea.goal}</p>}
              {o.idea.howItWorks && <p>{o.idea.howItWorks}</p>}
            </div>
          </div>
        )}
        {o.idea.answers.length > 0 && (
          <div>
            <Label ctx={ctx}>
              {t("ideaAnswers", { turns: page.chatTurns })}
            </Label>
            <dl className="mt-1 space-y-1.5 text-sm">
              {o.idea.answers.map((a) => (
                <div key={a.key} className="flex flex-wrap gap-x-2">
                  <dt
                    className="font-mono text-[11px] text-mutedtext"
                    dir="ltr"
                  >
                    {a.key}
                  </dt>
                  <dd className="min-w-0 break-words text-heading" dir="auto">
                    {a.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {o.idea.features.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {o.idea.features.map((f) => (
              <li
                key={f}
                className="rounded-full bg-panel px-2.5 py-1 text-[11px] text-body shadow-neu-sm"
                dir="auto"
              >
                {f}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

function PartsCard({ page, ctx }: CardProps) {
  const { t } = ctx;
  const { overview: o } = page;
  return (
    <>
      <Card page={page} ctx={ctx} step="parts" n={2} reached={o.parts.reached}>
        {o.parts.items.length > 0 ? (
          <>
            <Label ctx={ctx}>
              {t("partsCount", { count: o.parts.items.length })}
            </Label>
            <ul className="space-y-1.5 text-sm">
              {o.parts.items.map((p, i) => (
                <li
                  key={`${p.label}-${i}`}
                  className="rounded-xl bg-panel px-3 py-2 shadow-neu-sm"
                >
                  <span className="font-semibold text-heading" dir="auto">
                    {p.label}
                  </span>
                  {p.auto && (
                    <span className="ms-2 text-[11px] text-mutedtext">
                      {t("partAuto")}
                    </span>
                  )}
                  {p.reason && (
                    <span
                      className="block text-[12px] leading-snug text-mutedtext"
                      dir="auto"
                    >
                      {p.reason}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-sm text-body">
            {t("partsLegacy", { count: o.parts.legacyLines })}
          </p>
        )}
      </Card>
    </>
  );
}

function WiringCard({ page, ctx }: CardProps) {
  const { t } = ctx;
  const { overview: o } = page;
  return (
    <>
      <Card
        page={page}
        ctx={ctx}
        step="wiring"
        n={3}
        reached={o.wiring.reached}
      >
        {o.wiring.legacy ? (
          <p className="text-sm text-body">{t("wiringLegacy")}</p>
        ) : (
          <div className="grid grid-cols-3 gap-3">
            <Fact ctx={ctx} label={t("wiringNets")} value={o.wiring.nets} />
            <Fact
              ctx={ctx}
              label={t("wiringConnections")}
              value={o.wiring.connections}
            />
            <Fact ctx={ctx} label={t("wiringTicked")} value={o.wiring.ticked} />
          </div>
        )}
        {o.wiring.checks.length > 0 && (
          <div>
            <Label ctx={ctx}>{t("checks")}</Label>
            <ul className="mt-1 space-y-1.5 text-sm">
              {o.wiring.checks.map((c) => (
                <li key={c.id} className="flex items-start gap-2">
                  {c.ok ? (
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <X className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                  )}
                  <span
                    className={cn(
                      "min-w-0 break-words",
                      c.ok ? "text-body" : "font-semibold text-destructive",
                    )}
                    dir="auto"
                  >
                    {c.text || c.id}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
    </>
  );
}

function EnclosureCard({ page, ctx }: CardProps) {
  const { t, when } = ctx;
  const { overview: o, pictures } = page;
  return (
    <>
      <Card
        page={page}
        ctx={ctx}
        step="enclosure"
        n={4}
        reached={o.enclosure.reached}
      >
        {o.enclosure.designs.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {o.enclosure.designs.map((d) => {
              const src = d.previewPath
                ? pictures.get(d.previewPath)
                : undefined;
              return (
                <li
                  key={d.id}
                  className={cn(
                    "overflow-hidden rounded-xl bg-panel shadow-neu-sm",
                    d.chosen && "ring-2 ring-cobalt",
                  )}
                >
                  {src ? (
                    // A one-hour signed URL from a private bucket: next/image cannot cache it.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={src}
                      alt={d.archetype}
                      className="aspect-square w-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <div className="flex aspect-square w-full items-center justify-center text-[11px] text-mutedtext">
                      {t("noPicture")}
                    </div>
                  )}
                  <div className="space-y-0.5 p-2">
                    <p className="text-[12px] font-semibold text-heading">
                      {d.archetype}
                      {d.chosen && (
                        <span className="ms-1.5 text-cobalt">
                          {t("designChosen")}
                        </span>
                      )}
                    </p>
                    {d.why && (
                      <p
                        className="text-[11px] leading-snug text-mutedtext"
                        dir="auto"
                      >
                        {d.why}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <div className="grid grid-cols-3 gap-3">
          <Fact
            ctx={ctx}
            label={t("caseTemplate")}
            value={o.enclosure.template ?? "—"}
          />
          <Fact
            ctx={ctx}
            label={t("caseVersions")}
            value={o.enclosure.versions}
          />
          <Fact
            ctx={ctx}
            label={t("mechParts")}
            value={o.enclosure.mechParts}
          />
        </div>
        {o.enclosure.cadRuns.length > 0 && (
          <div>
            <Label ctx={ctx}>
              {t("cadRuns", { count: o.enclosure.cadRuns.length })}
            </Label>
            <ul className="mt-1 space-y-1.5 text-sm">
              {o.enclosure.cadRuns.map((r, i) => (
                <li
                  key={i}
                  className="rounded-xl bg-panel px-3 py-2 shadow-neu-sm"
                >
                  <span className="text-[11px] text-mutedtext">
                    {when(r.created_at)} · {r.status ?? "—"}
                  </span>
                  {r.request && (
                    <span className="block break-words text-heading" dir="auto">
                      {r.request}
                    </span>
                  )}
                  {r.error && (
                    <span
                      className="block break-words text-[12px] text-destructive"
                      dir="ltr"
                    >
                      {r.error}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
    </>
  );
}

function PrintCard({ page, ctx }: CardProps) {
  const { t } = ctx;
  const { overview: o } = page;
  return (
    <>
      <Card page={page} ctx={ctx} step="print" n={5} reached={o.print.reached}>
        <Label ctx={ctx}>
          {t("printTotal", {
            grams: Math.round(o.print.grams),
            plates: o.print.plates ?? 0,
          })}
        </Label>
        <ul className="space-y-1.5 text-sm">
          {o.print.rows.map((r, i) => (
            <li
              key={`${r.name}-${i}`}
              className="flex flex-wrap items-center gap-x-3 rounded-xl bg-panel px-3 py-2 shadow-neu-sm"
            >
              <span className="font-semibold text-heading" dir="auto">
                {r.name}
              </span>
              <span className="text-[12px] text-mutedtext" dir="ltr">
                ×{r.count} · {r.material} · {Math.round(r.grams)} g
              </span>
              {!r.printable && (
                <span className="text-[12px] font-semibold text-destructive">
                  {t("notPrintable")}
                </span>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

function CodeCard({ page, ctx }: CardProps) {
  const { t } = ctx;
  const { overview: o } = page;
  return (
    <>
      <Card page={page} ctx={ctx} step="code" n={6} reached={o.code.reached}>
        <Fact ctx={ctx} label={t("codeBoard")} value={o.code.board ?? "—"} />
        <details>
          <summary className="cursor-pointer text-xs font-semibold text-cobalt">
            {t("codeShow", { lines: (o.code.code ?? "").split("\n").length })}
          </summary>
          <pre
            className="mt-2 max-h-80 overflow-auto rounded-xl bg-panel p-3 text-[11px] leading-relaxed text-heading shadow-neu-inset"
            dir="ltr"
          >
            {o.code.code}
          </pre>
        </details>
      </Card>
    </>
  );
}

function MakeCard({ page, ctx }: CardProps) {
  const { t, when } = ctx;
  const { overview: o } = page;
  return (
    <>
      <Card page={page} ctx={ctx} step="make" n={7} reached={o.make.reached}>
        {o.make.buildRoute && (
          <Fact ctx={ctx} label={t("buildRoute")} value={o.make.buildRoute} />
        )}
        {o.make.inquiries.length > 0 ? (
          <ul className="space-y-1.5 text-sm">
            {o.make.inquiries.map((q) => (
              <li
                key={q.id}
                className="flex flex-wrap items-center gap-x-3 rounded-xl bg-panel px-3 py-2 shadow-neu-sm"
              >
                <span className="text-[12px] text-mutedtext">
                  {when(q.created_at)}
                </span>
                <span className="font-semibold text-heading">
                  {q.status ?? "—"}
                </span>
                {q.final_quote_qar != null && (
                  <span dir="ltr" className="text-heading">
                    {q.final_quote_qar} QAR
                  </span>
                )}
                <Link
                  href={`/dashboard/leads/${q.id}`}
                  className="ms-auto text-xs font-semibold text-cobalt hover:underline"
                >
                  {t("openRequest")}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-mutedtext">{t("noRequest")}</p>
        )}
      </Card>
    </>
  );
}

function AttachmentsCard({ page, ctx }: CardProps) {
  const { t, when } = ctx;
  const empty = page.attachments.length === 0 && page.clientNotes.length === 0;
  return (
    <section
      className={cn("neu flex min-w-0 flex-col gap-4 p-5 sm:p-6", empty && "opacity-55 grayscale")}
      aria-label={t("attachments")}
    >
      <h2 className="text-base font-extrabold text-heading">
        {t("attachments")}
      </h2>
      {empty && <p className="text-sm text-mutedtext">{t("noAttachments")}</p>}
      {page.clientNotes.map((note, i) => (
        <p key={i} className="whitespace-pre-wrap break-words text-sm text-heading" dir="auto">
          {note}
        </p>
      ))}
      {page.attachments.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {page.attachments.map((a, i) => (
            <li key={i} className="min-w-0 text-[12px]">
              {a.url && a.kind === "image" && (
                <a href={a.url} target="_blank" rel="noopener noreferrer">
                  {/* A one-hour signed link from private storage: next/image cannot cache it. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={a.url} alt={a.name} className="aspect-square w-full rounded-lg object-cover" />
                </a>
              )}
              <p className="mt-1 break-all font-semibold text-heading" dir="ltr">
                {a.name}
              </p>
              <p className="text-mutedtext">{when(a.at)}</p>
              {a.url ? (
                <a href={a.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-cobalt hover:underline">
                  {t("openFile")}
                </a>
              ) : (
                <p className="text-destructive">{t("fileUnavailable")}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ActivityCard({ page, ctx }: CardProps) {
  const { t, when } = ctx;
  return (
    <>
      {/* What happened, newest first: the steps the client took and the AI calls behind them. */}
      <section
        className="neu flex min-w-0 flex-col gap-4 p-5 sm:p-6"
        aria-label={t("activity")}
      >
        <h2 className="text-base font-extrabold text-heading">
          {t("activity")}
        </h2>
        {page.aiRuns.some((r) => r.outcome !== "ok") && (
          <div>
            <Label ctx={ctx}>{t("aiProblems")}</Label>
            <ul className="mt-1 space-y-1 text-[12px]">
              {page.aiRuns
                .filter((r) => r.outcome !== "ok")
                .map((r, i) => (
                  <li
                    key={i}
                    className="break-words text-destructive"
                    dir="ltr"
                  >
                    {when(r.at)} · {r.feature} · {r.outcome}
                    {r.error ? ` · ${r.error.slice(0, 160)}` : ""}
                  </li>
                ))}
            </ul>
          </div>
        )}
        {page.events.length > 0 ? (
          <ul className="max-h-80 space-y-1 overflow-auto text-[12px]">
            {page.events.map((e, i) => (
              <li key={i} className="flex gap-3">
                <span className="shrink-0 text-mutedtext">{when(e.at)}</span>
                <span
                  className="min-w-0 break-words font-mono text-heading"
                  dir="ltr"
                >
                  {e.type}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-mutedtext">{t("noEvents")}</p>
        )}
      </section>
    </>
  );
}

/** The whole page body: the header, the client and one card per step. Server component; no data access. */
export async function ProjectView({
  page,
  locale,
}: {
  page: ProjectOverviewPage;
  locale: string;
}) {
  const t = await getTranslations({ locale, namespace: "AdminProjectView" });
  const { project, overview: o } = page;

  const isRtl = locale === "ar";
  const dateFmt = new Intl.DateTimeFormat(intlTag(asLocale(locale)), {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Qatar",
  });
  const ctx: Ctx = {
    t: t as unknown as T,
    mono: (extra = "") =>
      cn(isRtl ? "font-sans" : "font-mono uppercase tracking-[0.18em]", extra),
    when: (iso) => (iso ? dateFmt.format(new Date(iso)) : "—"),
  };

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/dashboard/projects"
          className="text-xs font-semibold text-cobalt hover:underline"
        >
          {t("back")}
        </Link>
        <h1 className="mt-2 text-2xl font-extrabold text-heading" dir="auto">
          {project.name || t("untitled")}
          {project.isTest && <TestBadge />}
        </h1>
        <p className="mt-1 text-sm text-mutedtext">
          {t("progress", { done: o.reachedCount, total: 7 })}
          {o.lastStep
            ? ` · ${t("lastStep", { step: t(`step_${o.lastStep}`) })}`
            : ""}
        </p>
      </div>
      <ClientCard page={page} ctx={ctx} />
      <AttachmentsCard page={page} ctx={ctx} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <IdeaCard page={page} ctx={ctx} />
        <PartsCard page={page} ctx={ctx} />
        <WiringCard page={page} ctx={ctx} />
        <EnclosureCard page={page} ctx={ctx} />
        <PrintCard page={page} ctx={ctx} />
        <CodeCard page={page} ctx={ctx} />
        <MakeCard page={page} ctx={ctx} />
        <ActivityCard page={page} ctx={ctx} />
      </div>
    </div>
  );
}
